import { randomBytes } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join } from "node:path";
import type { AgentPastedImageInput, AttachmentKind } from "../shared/api.ts";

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

/** 选择器和拖放共用本机文件检查与附件分类。 */
export async function resolveAttachments(paths: unknown): Promise<[string, AttachmentKind][]> {
  if (
    !Array.isArray(paths) ||
    paths.some((path) => typeof path !== "string" || !isAbsolute(path))
  ) {
    throw new Error("无法识别拖入的本机文件，请使用附件选择器。");
  }
  return Promise.all(
    [...new Set<string>(paths)].map(async (path): Promise<[string, AttachmentKind]> => {
      const info = await stat(path);
      if (info.isDirectory()) return [path, "folder"];
      if (!info.isFile()) throw new Error("只能添加普通文件或文件夹。");
      return [path, /\.(png|jpe?g|webp|gif)$/i.test(path) ? "image" : "file"];
    }),
  );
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
    throw new Error("无法识别粘贴的图片数据。");
  }
  if (bytes.byteLength === 0) {
    throw new Error("粘贴的图片数据为空。");
  }
  if (bytes.byteLength > MAX_RAW_PASTED_IMAGE_BYTES) {
    throw new Error("粘贴的图片超过 30 MB 限制。");
  }

  const maxBytes = options?.maxBytes ?? MAX_PASTED_IMAGE_BYTES;
  const directExt = resolveDirectImageExt(bytes, mimeType, name);
  let finalBytes = bytes;
  let finalExt: DirectImageExt;

  if (!directExt || bytes.byteLength > maxBytes) {
    if (!options?.normalizeImage) {
      throw new Error(!directExt ? "不支持该粘贴图片格式。" : "图片体积超过 5 MB，无法直接发送。");
    }
    const normalized = options.normalizeImage(bytes, {
      maxBytes,
      requireConvert: !directExt,
    });
    if (!(normalized.bytes instanceof Uint8Array) || normalized.bytes.byteLength === 0) {
      throw new Error("粘贴的图片转换失败。");
    }
    if (normalized.bytes.byteLength > maxBytes) {
      throw new Error("图片体积超过 5 MB，自动压缩后仍超出限制。");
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
    throw new Error("无法识别粘贴的图片数据。");
  }
  if (items.length === 0) return [];

  const maxBytes = options.maxBytes ?? MAX_PASTED_IMAGE_BYTES;
  const resolved: [string, AttachmentKind][] = [];
  const seen = new Set<string>();

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object") {
      throw new Error("无法识别粘贴的图片数据。");
    }
    const item = rawItem as AgentPastedImageInput;
    let entry: [string, AttachmentKind];

    if (typeof item.path === "string" && item.path.length > 0) {
      if (!isAbsolute(item.path)) {
        throw new Error("无法识别粘贴的本机图片路径。");
      }
      const info = await stat(item.path);
      if (!info.isFile()) {
        throw new Error("只能粘贴图片文件。");
      }
      const supportedExt = FILE_EXT_TO_DIRECT_EXT[extname(item.path).toLowerCase()];
      if (supportedExt && info.size <= maxBytes) {
        entry = [item.path, "image"];
      } else {
        if (info.size > MAX_RAW_PASTED_IMAGE_BYTES) {
          throw new Error("粘贴的图片超过 30 MB 限制。");
        }
        const fileBytes = await readFile(item.path);
        entry = await savePastedImage(
          options.dir,
          { bytes: fileBytes, mimeType: item.mimeType, name: item.name ?? item.path },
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
      throw new Error("无法识别粘贴的图片数据。");
    }

    if (!seen.has(entry[0])) {
      seen.add(entry[0]);
      resolved.push(entry);
    }
  }

  return resolved;
}
