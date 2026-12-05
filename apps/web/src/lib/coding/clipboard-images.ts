const RASTER_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|tiff?|avif|heic|heif)$/i;

function isRasterImageFile(file: File): boolean {
  const mime = file.type.toLowerCase().trim();
  if (mime === "image/svg+xml") return false;
  if (mime.startsWith("image/")) return true;
  return RASTER_IMAGE_EXT_RE.test(file.name);
}

function filenameStem(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function isPlainTextOnlyFilenames(plainText: string, files: File[]): boolean {
  const lines = plainText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return true;

  const candidates = new Set<string>();
  for (const file of files) {
    const trimmed = file.name.trim();
    if (!trimmed) continue;
    candidates.add(trimmed.toLowerCase());
    const stem = filenameStem(trimmed).trim();
    if (stem) candidates.add(stem.toLowerCase());
  }

  return candidates.size > 0 && lines.every((line) => candidates.has(line.toLowerCase()));
}

/**
 * 从粘贴事件的 clipboardData 中提取光栅图片文件。
 * 若 clipboardData 同时带有非文件名纯文本（如网页选区、电子表格单元格），则不劫持普通文本粘贴。
 */
export function extractPastedImageFiles(clipboardData: DataTransfer | null | undefined): File[] {
  if (!clipboardData) return [];

  const fromItems: File[] = [];
  if (clipboardData.items) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind !== "file") continue;
      const file = typeof item.getAsFile === "function" ? item.getAsFile() : null;
      if (file) fromItems.push(file);
    }
  }

  const rawFiles = fromItems.length > 0 ? fromItems : Array.from(clipboardData.files ?? []);
  const imageFiles = rawFiles.filter(isRasterImageFile);
  if (imageFiles.length === 0) return [];

  const plainText =
    typeof clipboardData.getData === "function" ? clipboardData.getData("text/plain").trim() : "";
  if (plainText && !isPlainTextOnlyFilenames(plainText, imageFiles)) {
    return [];
  }
  return imageFiles;
}

/** 判断粘贴事件的 clipboardData 是否完全为空，用于触发桌面端系统剪贴板兜底读取。 */
export function isClipboardDataEmpty(clipboardData: DataTransfer | null | undefined): boolean {
  if (!clipboardData) return false;
  const text =
    typeof clipboardData.getData === "function" ? clipboardData.getData("text/plain") : "";
  const html =
    typeof clipboardData.getData === "function" ? clipboardData.getData("text/html") : "";
  const hasFiles = (clipboardData.files?.length ?? 0) > 0;
  const hasItems = (clipboardData.items?.length ?? 0) > 0;
  return !text && !html && !hasFiles && !hasItems;
}
