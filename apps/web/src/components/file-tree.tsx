import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import type { ComponentProps } from "react";
import type { GitMark } from "../lib/coding/project-files.ts";
import { type MessageKey, useT } from "../lib/i18n/index.ts";
import { cn } from "../lib/utils.ts";
import { FileIcon } from "./file-icon.tsx";

const markTone: Record<GitMark, string> = {
  M: "text-amber-600 dark:text-amber-400",
  R: "text-amber-600 dark:text-amber-400",
  A: "text-green-600 dark:text-green-400",
  U: "text-green-600 dark:text-green-400",
  D: "text-red-600 dark:text-red-400",
  C: "text-destructive",
};

const markLabelKey: Record<GitMark, MessageKey> = {
  M: "fileTree.mark.M",
  R: "fileTree.mark.R",
  A: "fileTree.mark.A",
  U: "fileTree.mark.U",
  D: "fileTree.mark.D",
  C: "fileTree.mark.C",
};

/**
 * 文件树的一行。只管长什么样，展开、加载子目录由外面处理。
 * depth 是缩进层级；文件夹前面是展开箭头和文件夹图标，文件前面是类型图标。
 */
export function FileTreeRow({
  name,
  path,
  depth,
  isDirectory,
  expanded = false,
  selected = false,
  mark,
  changed = false,
  ignored = false,
  className,
  style,
  ...props
}: {
  name: string;
  path: string;
  depth: number;
  isDirectory: boolean;
  expanded?: boolean;
  selected?: boolean;
  /** 文件的 git 标记，显示在最右边。 */
  mark?: GitMark;
  /** 文件夹里有改动过的文件，右边画个小圆点。 */
  changed?: boolean;
  /** 被 git 忽略的，显示成灰色。 */
  ignored?: boolean;
} & Omit<ComponentProps<"button">, "children">) {
  const { t } = useT();
  const tone = mark ? markTone[mark] : changed ? "text-amber-600 dark:text-amber-400" : undefined;
  return (
    <button
      type="button"
      title={path}
      aria-expanded={isDirectory ? expanded : undefined}
      aria-current={selected || undefined}
      className={cn(
        "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md pr-2.5 text-left text-[13px] transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent",
        selected && "bg-muted/85 font-medium text-foreground dark:bg-surface-elevated",
        className,
      )}
      {...props}
      style={{ ...style, paddingLeft: `calc(var(--spacing) * ${depth * 3 + 2})` }}
    >
      {isDirectory ? (
        <>
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              expanded && "rotate-90",
            )}
          />
          {expanded ? (
            <FolderOpen aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Folder aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          )}
        </>
      ) : (
        <>
          <span aria-hidden="true" className="size-3.5 shrink-0" />
          <FileIcon path={name} />
        </>
      )}
      <span className={cn("min-w-0 flex-1 truncate", tone, ignored && "text-muted-foreground")}>
        {name}
      </span>
      {mark ? (
        <span
          className={cn("shrink-0 font-mono text-xs", markTone[mark])}
          title={t(markLabelKey[mark])}
        >
          {mark}
          <span className="sr-only">{t(markLabelKey[mark])}</span>
        </span>
      ) : (
        changed && (
          <span className="size-1.5 shrink-0 rounded-full bg-amber-500">
            <span className="sr-only">{t("fileTree.changed")}</span>
          </span>
        )
      )}
    </button>
  );
}
