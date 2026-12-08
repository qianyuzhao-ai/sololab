import { randomBytes } from "node:crypto";
import type { BigIntStats, Dirent } from "node:fs";
import { lstat, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import type { AgentPastedImageInput, AttachmentKind } from "../shared/api.ts";
import { mt } from "./i18n/index.ts";

/** 与 agent-center.ts 的单张图片上限对齐，避免 base64 编码超过 stdio 行长限制。 */
export const MAX_PASTED_IMAGE_BYTES = 5 * 1024 * 1024;
/** 粘贴原始图片数据的安全接收上限，超过则直接拒绝，防止内存暴涨。 */
export const MAX_RAW_PASTED_IMAGE_BYTES = 30 * 1024 * 1024;

type DirectImageExt = ".png" | ".jpg" | ".webp" | ".gif";

/** 粘贴图片的格式转换/压缩回调，注入实现以便主进程走 nativeImage 且单测无 Electron 依赖。 */
export type NormalizePastedImage = (
  bytes: Uint8Array,
  options: { maxBytes: number; requireConvert: boolean },
) => { bytes: Uint8Array; ext: ".png" | ".jpg" };

export type ResolvePastedAttachmentsOptions = {
  dir: string;
  maxBytes?: number;
  normalizeImage?: NormalizePastedImage;
};

const MIME_TO_DIRECT_EXT: Record<string, DirectImageExt> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const FILE_EXT_TO_DIRECT_EXT: Record<string, DirectImageExt> = {
  ".png": ".png",
  ".jpg": ".jpg",
  ".jpeg": ".jpg",
  ".webp": ".webp",
  ".gif": ".gif",
};

const SYNC_TEMP_DIR_NAMES = new Set([".tmp.driveupload", ".tmp.drivedownload", ".dropbox.cache"]);
const SKIP_SCAN_DIR_NAMES = new Set(["node_modules"]);
const SKIP_SCAN_BUNDLE_RE = /\.(?:app|framework|xcodeproj|xcworkspace|photoslibrary|pkg)$/i;
const MAX_HARDLINK_SCAN_DEPTH = 10;
const MAX_HARDLINK_SCAN_ENTRIES = 10_000;
const MAX_HARDLINK_SCAN_MS = 1_500;

/**
 * 若路径落在 Google Drive / Dropbox 同步客户端的临时硬链接目录（如 `.tmp.driveupload/560`）内，
 * 返回同步根目录用于按同一 `(dev, ino)` 反查真实文件路径。
 */
function findSyncTempSearchRoot(filePath: string): string | null {
  let cursor = dirname(filePath);
  while (true) {
    const dirName = basename(cursor);
    const parent = dirname(cursor);
    if (parent === cursor) return null;
    if (SYNC_TEMP_DIR_NAMES.has(dirName)) {
      return parent;
    }
    cursor = parent;
  }
}

/**
 * macOS 访达拖拽正在被 Google Drive 同步上传的文件时，系统偶尔会把 APFS file-id URL 解析成
 * `.tmp.driveupload/<数字>` 硬链接路径（无扩展名，上传完还会被删掉）。
 * 这里通过 `(dev, ino)` 在同步根目录内反查真实文件路径，找不到时安全回退为原路径。
 */
export async function resolveRealAttachmentPath(filePath: string): Promise<string> {
  const searchRoot = findSyncTempSearchRoot(filePath);
  if (!searchRoot) return filePath;

  let targetStat: BigIntStats;
  try {
    targetStat = await stat(filePath, { bigint: true });
  } catch {
    return filePath;
  }
  if (!targetStat.isFile() || targetStat.nlink <= 1n) {
    return filePath;
  }

  const deadline = Date.now() + MAX_HARDLINK_SCAN_MS;
  const queue: Array<{ dir: string; depth: number }> = [{ dir: searchRoot, depth: 0 }];
  let scanned = 0;

  while (queue.length > 0 && scanned < MAX_HARDLINK_SCAN_ENTRIES && Date.now() < deadline) {
    const current = queue.shift();
    if (!current || current.depth > MAX_HARDLINK_SCAN_DEPTH) continue;
    let entries: Dirent[];
    try {
      entries = await readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const candidateFiles: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".") || SKIP_SCAN_DIR_NAMES.has(entry.name)) continue;
      const fullPath = join(current.dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_SCAN_BUNDLE_RE.test(entry.name) && current.depth < MAX_HARDLINK_SCAN_DEPTH) {
          queue.push({ dir: fullPath, depth: current.depth + 1 });
        }
      } else if (entry.isFile()) {
        candidateFiles.push(fullPath);
      }
    }
    scanned += candidateFiles.length;
    const matches = await Promise.all(
      candidateFiles.map(async (candidate) => {
        try {
          const info = await lstat(candidate, { bigint: true });
          return info.dev === targetStat.dev && info.ino === targetStat.ino ? candidate : null;
        } catch {
          return null;
        }
      }),
    );
    const matched = matches.find((candidate): candidate is string => candidate !== null);
    if (matched) return matched;
  }

  return filePath;
}

/** 选择器和拖放共用本机文件检查与附件分类。 */
export async function resolveAttachments(paths: unknown): Promise<[string, AttachmentKind][]> {
  if (
    !Array.isArray(paths) ||
    paths.some((path) => typeof path !== "string" || !isAbsolute(path))
  ) {
    throw new Error(mt("attachments.unrecognizedDropped"));
  }
  const resolved = await Promise.all(
    [...new Set<string>(paths)].map(async (rawPath): Promise<[string, AttachmentKind]> => {
      const path = await resolveRealAttachmentPath(rawPath);
      const info = await stat(path);
      if (info.isDirectory()) return [path, "folder"];
      if (!info.isFile()) throw new Error(mt("attachments.regularFileOnly"));
      return [path, /\.(png|jpe?g|webp|gif)$/i.test(path) ? "image" : "file"];
    }),
  );
  const seen = new Set<string>();
  return resolved.filter(([path]) => {
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  });
}

function detectMagicImageExt(bytes: Uint8Array): DirectImageExt | null {
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return ".png";
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return ".jpg";
  }
  if (
    bytes.byteLength >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return ".gif";
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return ".webp";
  }
  return null;
}

function resolveDirectImageExt(
  bytes: Uint8Array,
  mimeType?: string,
  name?: string,
): DirectImageExt | null {
  const normalizedMime = mimeType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalizedMime) {
    const byMime = MIME_TO_DIRECT_EXT[normalizedMime];
    if (byMime) return byMime;
    // 明确携带了其他图片 MIME（如 image/tiff、image/bmp）时，先尝试魔数，不再盲信文件名后缀。
    return detectMagicImageExt(bytes);
  }
  const byMagic = detectMagicImageExt(bytes);
  if (byMagic) return byMagic;
  if (name) {
    return FILE_EXT_TO_DIRECT_EXT[extname(name).toLowerCase()] ?? null;
  }
  return null;
}

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** 把剪贴板图片字节落盘到指定目录，超限或非直出格式时按需转换压缩。 */
export async function savePastedImage(
  dir: string,
  input: { bytes: Uint8Array; mimeType?: string; name?: string },
  options?: { maxBytes?: number; normalizeImage?: NormalizePastedImage },
): Promise<[string, AttachmentKind]> {
  const { bytes, mimeType, name } = input;
  if (!(bytes instanceof Uint8Array)) {
    throw new Error(mt("attachments.unrecognizedPasted"));
  }
  if (bytes.byteLength === 0) {
    throw new Error(mt("attachments.emptyPasted"));
  }
  if (bytes.byteLength > MAX_RAW_PASTED_IMAGE_BYTES) {
    throw new Error(mt("attachments.rawTooLarge"));
  }

  const maxBytes = options?.maxBytes ?? MAX_PASTED_IMAGE_BYTES;
  const directExt = resolveDirectImageExt(bytes, mimeType, name);
  let finalBytes = bytes;
  let finalExt: DirectImageExt;

  if (!directExt || bytes.byteLength > maxBytes) {
    if (!options?.normalizeImage) {
      throw new Error(
        !directExt ? mt("attachments.unsupportedFormat") : mt("attachments.exceeds5MB"),
      );
    }
    const normalized = options.normalizeImage(bytes, {
      maxBytes,
      requireConvert: !directExt,
    });
    if (!(normalized.bytes instanceof Uint8Array) || normalized.bytes.byteLength === 0) {
      throw new Error(mt("attachments.convertFailed"));
    }
    if (normalized.bytes.byteLength > maxBytes) {
      throw new Error(mt("attachments.compressedTooLarge"));
    }
    finalBytes = normalized.bytes;
    finalExt = normalized.ext;
  } else {
    finalExt = directExt;
  }

  await mkdir(dir, { recursive: true });
  const fileName = `pasted-${formatTimestamp(new Date())}-${randomBytes(4).toString("hex")}${finalExt}`;
  const targetPath = join(dir, fileName);
  await writeFile(targetPath, finalBytes, { mode: 0o600 });
  return [targetPath, "image"];
}

/** 解析来自剪贴板的图片条目（本机文件路径或内存字节），返回可直接挂载为附件的路径列表。 */
export async function resolvePastedAttachments(
  items: unknown,
  options: ResolvePastedAttachmentsOptions,
): Promise<[string, AttachmentKind][]> {
  if (!Array.isArray(items)) {
    throw new Error(mt("attachments.unrecognizedPasted"));
  }
  if (items.length === 0) return [];

  const maxBytes = options.maxBytes ?? MAX_PASTED_IMAGE_BYTES;
  const resolved: [string, AttachmentKind][] = [];
  const seen = new Set<string>();

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object") {
      throw new Error(mt("attachments.unrecognizedPasted"));
    }
    const item = rawItem as AgentPastedImageInput;
    let entry: [string, AttachmentKind];

    if (typeof item.path === "string" && item.path.length > 0) {
      if (!isAbsolute(item.path)) {
        throw new Error(mt("attachments.invalidPastedPath"));
      }
      const realPath = await resolveRealAttachmentPath(item.path);
      const info = await stat(realPath);
      if (!info.isFile()) {
        throw new Error(mt("attachments.imageFileOnly"));
      }
      const supportedExt = FILE_EXT_TO_DIRECT_EXT[extname(realPath).toLowerCase()];
      if (supportedExt && info.size <= maxBytes) {
        entry = [realPath, "image"];
      } else {
        if (info.size > MAX_RAW_PASTED_IMAGE_BYTES) {
          throw new Error(mt("attachments.rawTooLarge"));
        }
        const fileBytes = await readFile(realPath);
        entry = await savePastedImage(
          options.dir,
          { bytes: fileBytes, mimeType: item.mimeType, name: item.name ?? realPath },
          { maxBytes, normalizeImage: options.normalizeImage },
        );
      }
    } else if (item.bytes instanceof Uint8Array) {
      entry = await savePastedImage(
        options.dir,
        { bytes: item.bytes, mimeType: item.mimeType, name: item.name },
        { maxBytes, normalizeImage: options.normalizeImage },
      );
    } else {
      throw new Error(mt("attachments.unrecognizedPasted"));
    }

    if (!seen.has(entry[0])) {
      seen.add(entry[0]);
      resolved.push(entry);
    }
  }

  return resolved;
}
