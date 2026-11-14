import type { AttachmentKind } from "@sololab/desktop/api";

const formats = [
  { type: "pdf", label: "PDF 文档", extensions: ["pdf"] },
  { type: "document", label: "文档", extensions: ["doc", "docx", "odt", "rtf", "pages"] },
  {
    type: "spreadsheet",
    label: "表格",
    extensions: ["xls", "xlsx", "csv", "tsv", "ods", "numbers"],
  },
  { type: "presentation", label: "演示文稿", extensions: ["ppt", "pptx", "odp", "key"] },
  { type: "markdown", label: "Markdown", extensions: ["md", "mdx", "markdown"] },
  { type: "text", label: "文本", extensions: ["txt", "log"] },
  {
    type: "code",
    label: "代码",
    extensions: [
      "js",
      "jsx",
      "ts",
      "tsx",
      "py",
      "go",
      "rs",
      "java",
      "c",
      "h",
      "cpp",
      "hpp",
      "cs",
      "swift",
      "kt",
      "rb",
      "php",
      "vue",
      "svelte",
      "html",
      "css",
      "scss",
      "sql",
      "sh",
      "zsh",
      "bash",
    ],
  },
  {
    type: "config",
    label: "配置 / 数据",
    extensions: ["json", "jsonl", "yaml", "yml", "toml", "xml", "ini", "env", "conf", "gitignore"],
  },
  {
    type: "archive",
    label: "压缩包",
    extensions: ["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tgz"],
  },
  { type: "audio", label: "音频", extensions: ["mp3", "wav", "m4a", "aac", "flac", "ogg", "aiff"] },
  { type: "video", label: "视频", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v"] },
  {
    type: "image",
    label: "图片",
    extensions: ["png", "jpg", "jpeg", "webp", "gif", "svg", "heic", "avif", "bmp", "tif", "tiff"],
  },
] as const;

export type AttachmentFormatType = (typeof formats)[number]["type"] | "folder" | "file";

export function attachmentFormat(
  name: string,
  kind: AttachmentKind,
): {
  type: AttachmentFormatType;
  label: string;
  extension: string;
} {
  if (kind === "folder") return { type: "folder", label: "文件夹", extension: "" };
  const lower = name.toLowerCase();
  const extension = lower.includes(".") ? (lower.split(".").at(-1) ?? "") : "";
  if (kind === "image") return { type: "image", label: "图片", extension };
  if (["dockerfile", "makefile"].includes(lower))
    return { type: "code", label: "代码", extension: "" };
  if (lower.startsWith(".env.")) return { type: "config", label: "配置 / 数据", extension: "env" };
  const format = formats.find(({ extensions }) => extensions.some((value) => value === extension));
  return { type: format?.type ?? "file", label: format?.label ?? "文件", extension };
}
