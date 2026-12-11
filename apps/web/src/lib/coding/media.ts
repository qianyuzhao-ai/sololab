/**
 * Coding 时间线与 Markdown 渲染共用的图片识别、路径解析与工具调用图片提取逻辑。
 *
 * 为什么需要单独处理：
 * 1. ACP 的 ContentBlock 里图片可能以 image(data/uri)、resource(blob/uri)、resource_link 多种形态出现；
 * 2. 不少 Agent（如 agy acp 读本地图片文件）只会在 locations / rawInput 里给出路径，
 *    content 里只返回 "Showing binary file of type image/jpeg" 文本，没有内联 base64；
 * 3. Markdown 里的 ![alt](/tmp/a.jpg) 或 ![alt](file:///...) 在 Electron app:// 协议下无法直接加载，
 *    需要解析出本地绝对路径后再交给桌面端 IPC 读取。
 */
import type { ContentBlock, ToolCallContent } from "@sololab/desktop/api";
import { baseName, filePreviewInfo } from "./project-files.ts";
import type { AgentToolCallItem } from "./session-reducer.ts";

/** 允许直接传给 <img> 的安全 data:image base64 前缀（排除非图片与脚本型 data URL）。 */
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,/i;

/** 常见工具参数/输出中承载文件路径的字段名（不区分大小写统一按小写匹配）。 */
const PATH_FIELD_NAMES = new Set([
  "path",
  "filepath",
  "file_path",
  "absolutepath",
  "absolute_path",
  "targetfile",
  "target_file",
  "targetpath",
  "target_path",
  "imagepath",
  "image_path",
  "outputpath",
  "output_path",
  "savepath",
  "save_path",
  "savedpath",
  "saved_path",
  "screenshotpath",
  "screenshot_path",
  "file",
  "filename",
  "uri",
  "url",
  "image",
]);

/** 常见承载路径数组的字段名。 */
const PATH_ARRAY_FIELD_NAMES = new Set([
  "paths",
  "files",
  "filepaths",
  "file_paths",
  "images",
  "imagepaths",
  "image_paths",
  "outputs",
]);

/** 文本里提取 file:// 图片 URI 或独立本地图片绝对路径的正则。 */
const FILE_URI_IN_TEXT_RE = /file:\/\/[^\s"'`<>()[\]]+/gi;
const ABS_IMAGE_PATH_IN_TEXT_RE =
  /(?:^|[\s"'`([{:;,=])(\/(?:[^\s"'`<>()[\]:;,=]+\/)*[^\s"'`<>()[\]:;,=]+\.(?:png|jpe?g|webp|gif|avif|bmp|ico|svg))(?=$|[\s"'`)\]}:;,])/gi;

/** 单条工具调用自动补充提取的本地图片上限，防止命令列出大量文件时发过多读盘请求。 */
const MAX_SUPPLEMENTARY_TOOL_IMAGES = 12;
/** 从纯文本输出里启发式提取裸路径时的上限，超过说明更像文件列表输出（如 ls/find），跳过避免误报。 */
const MAX_TEXT_FALLBACK_PATHS = 6;
const MAX_RECURSION_DEPTH = 4;

export type ResolvedMediaImage =
  | {
      /** 可直接传给 <img> 的安全地址（data: / http(s): / blob:）。 */
      kind: "src";
      src: string;
      title: string;
      description?: string;
    }
  | {
      /** 需要桌面端通过 readWorkspaceFile 读取的本地绝对路径。 */
      kind: "local";
      path: string;
      mimeType: string;
      title: string;
      description?: string;
    };

/** 去掉 URL 末尾的 ?query 与 #hash，方便按扩展名判断图片格式。 */
function stripQueryAndHash(raw: string): string {
  const index = raw.search(/[?#]/);
  return index >= 0 ? raw.slice(0, index) : raw;
}

/** 规范化 POSIX 绝对路径（折叠多余斜杠、处理 . 与 ..）。 */
export function normalizePosixPath(path: string): string {
  const parts = path.split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return `/${stack.join("/")}`;
}

/** 根据文件路径或 URL 扩展名推导图片 MIME；不是常见图片格式时返回 undefined。 */
export function imageMimeFromPath(rawPath: string): string | undefined {
  const clean = stripQueryAndHash(rawPath.trim());
  if (!clean) return undefined;
  const info = filePreviewInfo(clean);
  return info?.kind === "image" ? info.mimeType : undefined;
}

/** 判断 URL 是否属于允许直接传给 <img> 渲染的安全图片地址。 */
export function isSafeImageSrc(url: string | undefined | null): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return false;
}

/** 判断字符串是否为安全的 data:image base64 地址。 */
export function isSafeDataImageUrl(url: string | undefined | null): url is string {
  if (!url) return false;
  return SAFE_DATA_IMAGE_RE.test(url.trim());
}

/**
 * 把本地图片引用（file://、绝对路径，或提供 baseDir 时的相对路径）解析成规范化绝对路径。
 * 遇到 http(s): / data: / blob: / 协议相对 // 等远程地址返回 undefined。
 */
export function resolveLocalFilePath(
  raw: string | undefined | null,
  baseDir?: string,
): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(?:https?|data|blob|mailto|javascript|vbscript):/i.test(trimmed)) return undefined;
  if (trimmed.startsWith("//")) return undefined;

  if (/^file:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname && parsed.hostname !== "localhost") return undefined;
      const decoded = decodeURIComponent(parsed.pathname);
      return decoded.startsWith("/") ? normalizePosixPath(decoded) : undefined;
    } catch {
      return undefined;
    }
  }

  const clean = stripQueryAndHash(trimmed);
  if (clean.startsWith("/")) {
    return normalizePosixPath(clean);
  }

  if (baseDir?.trim().startsWith("/")) {
    const decoded = safeDecodeURIComponent(clean);
    return normalizePosixPath(`${baseDir.replace(/\/+$/, "")}/${decoded}`);
  }

  return undefined;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function imageDataUrl(data: string, mimeType?: string | null): string | undefined {
  const trimmed = data.trim();
  if (!trimmed) return undefined;
  if (/^data:/i.test(trimmed)) {
    return isSafeDataImageUrl(trimmed) ? trimmed : undefined;
  }
  const normalizedMime = mimeType?.trim().toLowerCase().startsWith("image/")
    ? mimeType.trim()
    : "image/png";
  const candidate = `data:${normalizedMime};base64,${trimmed}`;
  return isSafeDataImageUrl(candidate) ? candidate : undefined;
}

function titleFromUriOrPath(uriOrPath: string | undefined | null, fallback: string): string {
  if (!uriOrPath) return fallback;
  const clean = stripQueryAndHash(uriOrPath.trim());
  const name = baseName(clean);
  return name ? safeDecodeURIComponent(name) : fallback;
}

/**
 * 从单条 ACP ContentBlock 中解析图片信息；如果不是图片块返回 undefined。
 * 支持：
 * - type: "image"（内联 base64 data、或无 data 但带本地/远程 uri）
 * - type: "resource"（BlobResourceContents 携带图片 blob，或图片型本地/远程 uri）
 * - type: "resource_link"（mimeType 为 image/* 或 uri 后缀为图片）
 */
export function resolveContentBlockImage(
  block: ContentBlock,
  options?: { baseDir?: string; fallbackTitle?: string },
): ResolvedMediaImage | undefined {
  const baseDir = options?.baseDir;
  const fallbackTitle = options?.fallbackTitle ?? "Image";

  if (block.type === "image") {
    const title = titleFromUriOrPath(block.uri, fallbackTitle);
    const description = block.uri?.trim() || undefined;
    const inlineSrc = block.data ? imageDataUrl(block.data, block.mimeType) : undefined;
    if (inlineSrc) {
      return { kind: "src", src: inlineSrc, title, description };
    }
    if (block.uri) {
      const trimmedUri = block.uri.trim();
      if (isSafeImageSrc(trimmedUri)) {
        return { kind: "src", src: trimmedUri, title, description };
      }
      const localPath = resolveLocalFilePath(trimmedUri, baseDir);
      if (localPath) {
        const mimeType =
          (block.mimeType?.startsWith("image/") ? block.mimeType : undefined) ??
          imageMimeFromPath(localPath) ??
          "image/png";
        return { kind: "local", path: localPath, mimeType, title, description: localPath };
      }
    }
    return undefined;
  }

  if (block.type === "resource") {
    const { resource } = block;
    const mimeType =
      (resource.mimeType?.startsWith("image/") ? resource.mimeType : undefined) ??
      imageMimeFromPath(resource.uri);
    if (!mimeType) return undefined;

    const title = titleFromUriOrPath(resource.uri, fallbackTitle);
    if ("blob" in resource && resource.blob) {
      const inlineSrc = imageDataUrl(resource.blob, mimeType);
      if (inlineSrc) {
        return { kind: "src", src: inlineSrc, title, description: resource.uri };
      }
    }
    if (isSafeImageSrc(resource.uri)) {
      return { kind: "src", src: resource.uri.trim(), title, description: resource.uri };
    }
    const localPath = resolveLocalFilePath(resource.uri, baseDir);
    if (localPath) {
      return { kind: "local", path: localPath, mimeType, title, description: localPath };
    }
    return undefined;
  }

  if (block.type === "resource_link") {
    const mimeType =
      (block.mimeType?.startsWith("image/") ? block.mimeType : undefined) ??
      imageMimeFromPath(block.uri);
    if (!mimeType) return undefined;

    const title = block.name?.trim() || titleFromUriOrPath(block.uri, fallbackTitle);
    if (isSafeImageSrc(block.uri)) {
      return { kind: "src", src: block.uri.trim(), title, description: block.uri };
    }
    const localPath = resolveLocalFilePath(block.uri, baseDir);
    if (localPath) {
      return { kind: "local", path: localPath, mimeType, title, description: localPath };
    }
    return undefined;
  }

  return undefined;
}

function dedupeKey(image: ResolvedMediaImage): string {
  if (image.kind === "local") return `local:${image.path}`;
  // 内联大图 base64 可能上百 KB，用头尾与长度做指纹去重，避免拼接超大字符串 key。
  const { src } = image;
  if (src.length <= 256) return `src:${src}`;
  return `src:${src.length}:${src.slice(0, 128)}:${src.slice(-64)}`;
}

function pushUniqueImage(
  target: ResolvedMediaImage[],
  seen: Set<string>,
  image: ResolvedMediaImage | undefined,
  limit = MAX_SUPPLEMENTARY_TOOL_IMAGES,
): void {
  if (!image || target.length >= limit) return;
  const key = dedupeKey(image);
  if (seen.has(key)) return;
  seen.add(key);
  target.push(image);
}

function imageFromPathString(
  raw: string,
  baseDir: string | undefined,
  fallbackTitle: string,
  allowRemote = false,
): ResolvedMediaImage | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (isSafeDataImageUrl(trimmed)) {
    return { kind: "src", src: trimmed, title: fallbackTitle };
  }
  if (allowRemote && /^https?:\/\//i.test(trimmed) && imageMimeFromPath(trimmed)) {
    return {
      kind: "src",
      src: trimmed,
      title: titleFromUriOrPath(trimmed, fallbackTitle),
      description: trimmed,
    };
  }
  const localPath = resolveLocalFilePath(trimmed, baseDir);
  if (!localPath) return undefined;
  const mimeType = imageMimeFromPath(localPath);
  if (!mimeType) return undefined;
  return {
    kind: "local",
    path: localPath,
    mimeType,
    title: titleFromUriOrPath(localPath, fallbackTitle),
    description: localPath,
  };
}

/** 从工具的参数或返回对象中有限深度地提取图片路径或内联图片块。 */
function collectImagesFromStructuredValue(
  value: unknown,
  target: ResolvedMediaImage[],
  seen: Set<string>,
  options: { baseDir?: string; fallbackTitle: string; includeInlineBlocks: boolean },
  depth = 0,
): void {
  if (
    value == null ||
    depth > MAX_RECURSION_DEPTH ||
    target.length >= MAX_SUPPLEMENTARY_TOOL_IMAGES
  ) {
    return;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (options.includeInlineBlocks && isSafeDataImageUrl(trimmed)) {
      pushUniqueImage(target, seen, {
        kind: "src",
        src: trimmed,
        title: options.fallbackTitle,
      });
      return;
    }
    // 有些 MCP 工具会把 JSON 序列化成字符串放进 rawOutput 或 text 块里。
    if (depth === 0 && (trimmed.startsWith("{") || trimmed.startsWith("["))) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        collectImagesFromStructuredValue(parsed, target, seen, options, depth + 1);
      } catch {
        // 非 JSON 字符串忽略
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      if (target.length >= MAX_SUPPLEMENTARY_TOOL_IMAGES) break;
      collectImagesFromStructuredValue(entry, target, seen, options, depth + 1);
    }
    return;
  }

  if (typeof value !== "object") return;
  const record = value as Record<string, unknown>;

  if (options.includeInlineBlocks) {
    // 兼容 MCP / ACP / OpenAI 风格的内联图片对象
    if (record.type === "image" && typeof record.data === "string") {
      const src = imageDataUrl(
        record.data,
        typeof record.mimeType === "string" ? record.mimeType : undefined,
      );
      const uri = typeof record.uri === "string" ? record.uri : undefined;
      if (src) {
        pushUniqueImage(target, seen, {
          kind: "src",
          src,
          title: titleFromUriOrPath(uri, options.fallbackTitle),
          description: uri,
        });
      }
    } else if (
      record.type === "image_url" &&
      record.image_url &&
      typeof record.image_url === "object" &&
      typeof (record.image_url as { url?: unknown }).url === "string"
    ) {
      const url = (record.image_url as { url: string }).url.trim();
      if (isSafeImageSrc(url)) {
        pushUniqueImage(target, seen, {
          kind: "src",
          src: url,
          title: titleFromUriOrPath(url, options.fallbackTitle),
          description: /^https?:\/\//i.test(url) ? url : undefined,
        });
      }
    }
  }

  for (const [key, entry] of Object.entries(record)) {
    if (target.length >= MAX_SUPPLEMENTARY_TOOL_IMAGES) break;
    const lowerKey = key.toLowerCase();
    if (typeof entry === "string") {
      if (PATH_FIELD_NAMES.has(lowerKey)) {
        pushUniqueImage(
          target,
          seen,
          imageFromPathString(entry, options.baseDir, options.fallbackTitle, false),
        );
      } else if (options.includeInlineBlocks && isSafeDataImageUrl(entry)) {
        pushUniqueImage(target, seen, {
          kind: "src",
          src: entry.trim(),
          title: options.fallbackTitle,
        });
      }
    } else if (Array.isArray(entry) && PATH_ARRAY_FIELD_NAMES.has(lowerKey)) {
      for (const item of entry) {
        if (typeof item === "string") {
          pushUniqueImage(
            target,
            seen,
            imageFromPathString(item, options.baseDir, options.fallbackTitle, false),
          );
        } else if (item && typeof item === "object") {
          collectImagesFromStructuredValue(item, target, seen, options, depth + 1);
        }
      }
    } else if (entry && typeof entry === "object") {
      collectImagesFromStructuredValue(entry, target, seen, options, depth + 1);
    }
  }
}

/** 从工具输出文本中谨慎提取图片路径（支持 JSON、file:// URI 以及少量独立图片绝对路径）。 */
function collectImagesFromToolText(
  text: string,
  target: ResolvedMediaImage[],
  seen: Set<string>,
  options: { baseDir?: string; fallbackTitle: string; allowBarePaths: boolean },
): void {
  const trimmed = text.trim();
  if (!trimmed) return;

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    collectImagesFromStructuredValue(trimmed, target, seen, {
      baseDir: options.baseDir,
      fallbackTitle: options.fallbackTitle,
      includeInlineBlocks: true,
    });
  }

  for (const match of trimmed.matchAll(FILE_URI_IN_TEXT_RE)) {
    const uri = match[0]?.replace(/[.,;:!?]+$/, "");
    if (!uri) continue;
    pushUniqueImage(target, seen, imageFromPathString(uri, options.baseDir, options.fallbackTitle));
  }

  if (!options.allowBarePaths) return;
  const bareMatches: string[] = [];
  for (const match of trimmed.matchAll(ABS_IMAGE_PATH_IN_TEXT_RE)) {
    const path = match[1];
    if (path) bareMatches.push(path);
    if (bareMatches.length > MAX_TEXT_FALLBACK_PATHS) return;
  }
  for (const path of bareMatches) {
    pushUniqueImage(
      target,
      seen,
      imageFromPathString(path, options.baseDir, options.fallbackTitle),
    );
  }
}

/** 收集工具调用 content 中已经显式存在的图片指纹，避免补充提取时重复展示同一张图。 */
function collectExplicitToolContentImageKeys(
  content: readonly ToolCallContent[],
  baseDir?: string,
): Set<string> {
  const keys = new Set<string>();
  for (const entry of content) {
    if (entry.type !== "content") continue;
    const resolved = resolveContentBlockImage(entry.content, { baseDir });
    if (resolved) keys.add(dedupeKey(resolved));
  }
  return keys;
}

/**
 * 判断一条工具调用是否包含任何可渲染的图片（显式 content 图片或补充提取的本地图片）。
 */
export function hasToolCallImages(item: AgentToolCallItem, baseDir?: string): boolean {
  for (const entry of item.content) {
    if (entry.type === "content" && resolveContentBlockImage(entry.content, { baseDir })) {
      return true;
    }
  }
  return extractToolCallSupplementaryImages(item, { baseDir }).length > 0;
}

/**
 * 提取工具调用中未在 content 里作为显式图片块下发的补充图片：
 * - 例如 read_file 查看 `/tmp/.../p_01_1.5s.jpg`，Agent 只返回了文本 `"Showing binary file of type image/jpeg"`，
 *   但 locations / rawInput 里已经明确给出本地图片路径；
 * - 或者截图/生图工具把路径或 base64 放在 rawOutput / JSON 文本输出里。
 *
 * 自动跳过 delete 操作与失败工具，避免对已删除或不存在的文件发无意义的读盘请求。
 */
export function extractToolCallSupplementaryImages(
  item: AgentToolCallItem,
  options?: { baseDir?: string; fallbackTitle?: string },
): ResolvedMediaImage[] {
  if (item.kind === "delete" || item.status === "failed") return [];

  const baseDir = options?.baseDir;
  const fallbackTitle = options?.fallbackTitle ?? "Image";
  const seen = collectExplicitToolContentImageKeys(item.content, baseDir);
  const results: ResolvedMediaImage[] = [];

  // 1. locations（如 read_file / write_file 指向的图片文件）
  for (const loc of item.locations) {
    pushUniqueImage(results, seen, imageFromPathString(loc.path, baseDir, fallbackTitle));
  }

  // 2. rawInput 中的明确文件路径字段（覆盖 Agent 未填 locations 仅填 rawInput.Path 的情况）
  if (item.rawInput !== undefined) {
    collectImagesFromStructuredValue(item.rawInput, results, seen, {
      baseDir,
      fallbackTitle,
      includeInlineBlocks: false,
    });
  }

  // 3. rawOutput 中的内联图片块、data URL 或路径字段
  if (item.rawOutput !== undefined) {
    collectImagesFromStructuredValue(item.rawOutput, results, seen, {
      baseDir,
      fallbackTitle,
      includeInlineBlocks: true,
    });
    if (typeof item.rawOutput === "string") {
      collectImagesFromToolText(item.rawOutput, results, seen, {
        baseDir,
        fallbackTitle,
        allowBarePaths: item.kind !== "search",
      });
    }
  }

  // 4. content 里的 text 块（如 MCP 工具返回 JSON 或打印保存路径）
  const allowBarePaths = item.kind !== "search";
  for (const entry of item.content) {
    if (entry.type === "content" && entry.content.type === "text" && entry.content.text) {
      collectImagesFromToolText(entry.content.text, results, seen, {
        baseDir,
        fallbackTitle,
        allowBarePaths,
      });
    }
  }

  return results;
}
