import { File, FileCode, FileText } from "lucide-react";
import { languageForPath } from "../lib/coding/diff.ts";
import { cn } from "../lib/utils.ts";

/** 文件名前的小图标：代码文件用代码图标，Markdown 用文档图标，其余用普通文件图标。 */
export function FileIcon({ path, className }: { path: string; className?: string }) {
  const language = languageForPath(path);
  const Icon = language === "markdown" ? FileText : language === "text" ? File : FileCode;
  return (
    <Icon aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground", className)} />
  );
}
