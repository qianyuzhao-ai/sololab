import { File, FileAudio, FileCode, FileImage, FileText, FileVideo } from "lucide-react";
import { languageForPath } from "../lib/coding/diff.ts";
import { filePreviewInfo } from "../lib/coding/project-files.ts";
import { cn } from "../lib/utils.ts";

/** 文件名前的小图标：区分图片、音视频、PDF/Markdown、代码与普通文件。 */
export function FileIcon({ path, className }: { path: string; className?: string }) {
  const preview = filePreviewInfo(path);
  let Icon = File;
  if (preview?.kind === "image") {
    Icon = FileImage;
  } else if (preview?.kind === "video") {
    Icon = FileVideo;
  } else if (preview?.kind === "audio") {
    Icon = FileAudio;
  } else if (preview?.kind === "pdf") {
    Icon = FileText;
  } else {
    const language = languageForPath(path);
    Icon = language === "markdown" ? FileText : language === "text" ? File : FileCode;
  }
  return (
    <Icon aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground", className)} />
  );
}
