import type { AttachmentKind } from "@sololab/desktop/api";
import { type MessageKey, t } from "../i18n/index.ts";

const formats = [
  { type: "pdf", labelKey: "coding.attachment.format.pdf", extensions: ["pdf"] },
  {
    type: "document",
    labelKey: "coding.attachment.format.document",
    extensions: ["doc", "docx", "odt", "rtf", "pages"],
  },
  {
    type: "spreadsheet",
    labelKey: "coding.attachment.format.spreadsheet",
    extensions: ["xls", "xlsx", "csv", "tsv", "ods", "numbers"],
  },
  {
    type: "presentation",
    labelKey: "coding.attachment.format.presentation",
    extensions: ["ppt", "pptx", "odp", "key"],
  },
  {
    type: "markdown",
    labelKey: "coding.attachment.format.markdown",
    extensions: ["md", "mdx", "markdown"],
  },
  { type: "text", labelKey: "coding.attachment.format.text", extensions: ["txt", "log"] },
  {
    type: "code",
    labelKey: "coding.attachment.format.code",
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
    labelKey: "coding.attachment.format.config",
    extensions: ["json", "jsonl", "yaml", "yml", "toml", "xml", "ini", "env", "conf", "gitignore"],
  },
  {
    type: "archive",
    labelKey: "coding.attachment.format.archive",
    extensions: ["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tgz"],
  },
  {
    type: "audio",
    labelKey: "coding.attachment.format.audio",
    extensions: ["mp3", "wav", "m4a", "aac", "flac", "ogg", "aiff"],
  },
  {
    type: "video",
    labelKey: "coding.attachment.format.video",
    extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v"],
  },
  {
    type: "image",
    labelKey: "coding.attachment.format.image",
    extensions: ["png", "jpg", "jpeg", "webp", "gif", "svg", "heic", "avif", "bmp", "tif", "tiff"],
  },
] as const satisfies readonly {
  type: string;
  labelKey: MessageKey;
  extensions: readonly string[];
}[];

export type AttachmentFormatType = (typeof formats)[number]["type"] | "folder" | "file";

export function attachmentFormat(
  name: string,
  kind: AttachmentKind,
): {
  type: AttachmentFormatType;
  label: string;
  extension: string;
} {
  if (kind === "folder")
    return { type: "folder", label: t("coding.attachment.format.folder"), extension: "" };
  const lower = name.toLowerCase();
  const extension = lower.includes(".") ? (lower.split(".").at(-1) ?? "") : "";
  if (kind === "image")
    return { type: "image", label: t("coding.attachment.format.image"), extension };
  if (["dockerfile", "makefile"].includes(lower))
    return { type: "code", label: t("coding.attachment.format.code"), extension: "" };
  if (lower.startsWith(".env."))
    return { type: "config", label: t("coding.attachment.format.config"), extension: "env" };
  const format = formats.find(({ extensions }) => extensions.some((value) => value === extension));
  return {
    type: format?.type ?? "file",
    label: format ? t(format.labelKey) : t("coding.attachment.format.file"),
    extension,
  };
}
