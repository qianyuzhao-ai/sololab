import type { GitChangedFile } from "@sololab/desktop/api";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns2,
  List,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
  WrapText,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DiffBody, DiffStat, type DiffViewOptions } from "../../components/diff-view.tsx";
import { FileIcon } from "../../components/file-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { CodeBlockCopyButton } from "../../components/ui/code-block.tsx";
import {
  type DiffFile,
  parseFilePatch,
  splitPath,
  splitUnifiedDiff,
} from "../../lib/coding/diff.ts";
import { UNCOMMITTED_COMMIT_SHA } from "../../lib/coding/git-graph.ts";
import { gitFileDiff } from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { GitChangedFilesPane } from "./coding-git-detail.tsx";

/** 单文件 Diff 查看器：顶栏返回/切文件/并排/换行，左侧可选展开当次提交的全部改动文件列表。 */
export function CodingGitFileDiff({
  project,
  commitSha,
  shortSha,
  diffScope = "all",
  files,
  activeFile,
  onSelectFile,
  onBack,
  viewOptions,
  ignoreWhitespace,
  treeMode,
  onTreeModeChange,
  onToggleSideBySide,
  onToggleWrap,
  busyAction,
  onStageFile,
  onUnstageFile,
  onDiscardFile,
  defaultSidebarOpen = false,
}: {
  project: string;
  commitSha: string;
  shortSha?: string;
  diffScope?: "all" | "staged" | "unstaged";
  files: readonly GitChangedFile[];
  activeFile: GitChangedFile;
  onSelectFile: (file: GitChangedFile) => void;
  onBack: () => void;
  viewOptions: DiffViewOptions;
  ignoreWhitespace: boolean;
  treeMode: boolean;
  onTreeModeChange: (tree: boolean) => void;
  onToggleSideBySide: () => void;
  onToggleWrap: () => void;
  busyAction?: string | null;
  onStageFile?: (file: GitChangedFile) => void;
  onUnstageFile?: (file: GitChangedFile) => void;
  onDiscardFile?: (file: GitChangedFile) => void;
  defaultSidebarOpen?: boolean;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(defaultSidebarOpen);
  const isUncommitted = commitSha === UNCOMMITTED_COMMIT_SHA;
  const busy = Boolean(busyAction);

  const diffQuery = useQuery({
    queryKey: [
      "workspace",
      "git-file-diff",
      project,
      commitSha,
      activeFile.path,
      activeFile.oldPath ?? "",
      activeFile.status,
      diffScope,
      ignoreWhitespace,
    ],
    enabled: isDesktop && Boolean(project),
    retry: false,
    queryFn: () =>
      gitFileDiff(
        project,
        isUncommitted
          ? {
              kind: "uncommitted",
              path: activeFile.path,
              ...(activeFile.oldPath ? { oldPath: activeFile.oldPath } : {}),
              status: activeFile.status,
              ...(diffScope !== "all" ? { scope: diffScope } : {}),
              ...(ignoreWhitespace ? { ignoreWhitespace: true } : {}),
            }
          : {
              kind: "commit",
              sha: commitSha,
              path: activeFile.path,
              ...(activeFile.oldPath ? { oldPath: activeFile.oldPath } : {}),
              ...(ignoreWhitespace ? { ignoreWhitespace: true } : {}),
            },
      ),
  });

  // 按 Esc 快速回到提交记录树；焦点在输入框或弹窗拦截了事件时不要抢。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onBack]);

  const parsedView = useMemo(() => {
    const data = diffQuery.data;
    if (!data) return null;
    if (data.tooLarge || data.binary) {
      return {
        file: { path: data.path, patch: data.patch } satisfies DiffFile,
        diff: { hunks: [], additions: 0, deletions: 0, binary: data.binary },
        tooLarge: Boolean(data.tooLarge),
      };
    }
    if (data.rawKind) {
      const file: DiffFile = { path: data.path, patch: data.patch, kind: data.rawKind };
      return { file, diff: parseFilePatch(file), tooLarge: false };
    }
    const split = splitUnifiedDiff(data.patch);
    const file: DiffFile = split[0] ?? { path: data.path, patch: data.patch };
    const diff = parseFilePatch(file);
    return {
      file,
      diff: data.binary && !diff.binary ? { ...diff, binary: true } : diff,
      tooLarge: false,
    };
  }, [diffQuery.data]);

  const currentIndex = files.findIndex((item) => item.path === activeFile.path);
  const prevFile = currentIndex > 0 ? files[currentIndex - 1] : undefined;
  const nextFile =
    currentIndex >= 0 && currentIndex < files.length - 1 ? files[currentIndex + 1] : undefined;

  const { name, dir } = splitPath(activeFile.path);
  const fullPathTitle = activeFile.oldPath
    ? `${activeFile.oldPath} → ${activeFile.path}`
    : activeFile.path;

  return (
    <section aria-label="单文件 Diff 视图" className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-2">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={onBack}
          aria-label="返回提交列表"
          title="返回提交记录 (Esc)"
          className="h-7 shrink-0 gap-1 px-2 text-xs"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          <span>返回</span>
        </Button>

        <span className="shrink-0 rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
          {isUncommitted
            ? diffScope === "staged"
              ? "已暂存"
              : diffScope === "unstaged"
                ? "未暂存"
                : "未提交"
            : (shortSha ?? commitSha.slice(0, 7))}
        </span>

        <div className="flex min-w-0 flex-1 items-center gap-1.5" title={fullPathTitle}>
          <FileIcon path={activeFile.path} />
          <span className="truncate text-xs font-medium text-foreground">{name}</span>
          {activeFile.oldPath ? (
            <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground sm:inline">
              ← {activeFile.oldPath}
            </span>
          ) : (
            dir && (
              <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground sm:inline">
                {dir}
              </span>
            )
          )}
        </div>

        <DiffStat
          additions={parsedView?.diff.additions ?? activeFile.additions}
          deletions={parsedView?.diff.deletions ?? activeFile.deletions}
        />

        <div className="flex shrink-0 items-center gap-0.5">
          {isUncommitted && (diffScope === "unstaged" || activeFile.unstaged) && onStageFile && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => onStageFile(activeFile)}
              className="mr-0.5 h-6 px-1.5 text-xs"
              title="暂存此文件"
            >
              <Plus aria-hidden="true" />
              <span>暂存</span>
            </Button>
          )}
          {isUncommitted &&
            (diffScope === "staged" || (activeFile.staged && diffScope === "all")) &&
            onUnstageFile && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => onUnstageFile(activeFile)}
                className="mr-0.5 h-6 px-1.5 text-xs"
                title="取消暂存此文件"
              >
                <Minus aria-hidden="true" />
                <span>取消暂存</span>
              </Button>
            )}
          {isUncommitted && diffScope !== "staged" && onDiscardFile && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => onDiscardFile(activeFile)}
              className="mr-0.5 h-6 px-1.5 text-xs text-destructive hover:text-destructive"
              title="丢弃此文件未暂存改动…"
            >
              <RotateCcw aria-hidden="true" />
              <span>丢弃</span>
            </Button>
          )}
          {files.length > 1 && (
            <>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={!prevFile}
                onClick={() => prevFile && onSelectFile(prevFile)}
                aria-label="上一个文件"
                title="上一个文件"
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <span className="px-1 text-[11px] text-muted-foreground tabular-nums">
                {currentIndex >= 0 ? `${currentIndex + 1}/${files.length}` : files.length}
              </span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={!nextFile}
                onClick={() => nextFile && onSelectFile(nextFile)}
                aria-label="下一个文件"
                title="下一个文件"
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </>
          )}

          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="并排对比"
            aria-pressed={viewOptions.sideBySide}
            title="并排对比"
            className={cn(viewOptions.sideBySide && "bg-accent")}
            onClick={onToggleSideBySide}
          >
            <Columns2 aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="自动换行"
            aria-pressed={viewOptions.wrap}
            title="自动换行"
            className={cn(viewOptions.wrap && "bg-accent")}
            onClick={onToggleWrap}
          >
            <WrapText aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="提交文件列表"
            aria-pressed={sidebarOpen}
            title="显示或隐藏文件列表"
            className={cn(sidebarOpen && "bg-accent")}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <List aria-hidden="true" />
          </Button>
          {diffQuery.data?.patch && (
            <CodeBlockCopyButton
              value={diffQuery.data.patch}
              aria-label="复制文件差异"
              title="复制差异"
            />
          )}
        </div>
      </div>

      <div className="@container relative flex min-h-0 flex-1">
        {sidebarOpen && (
          <aside
            aria-label="当前提交改动文件"
            className="absolute inset-y-0 left-0 z-20 flex w-64 flex-col border-r border-border bg-background @2xl:static"
          >
            <GitChangedFilesPane
              files={files}
              treeMode={treeMode}
              onTreeModeChange={onTreeModeChange}
              activePath={activeFile.path}
              onSelectFile={onSelectFile}
            />
          </aside>
        )}

        <div className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
          {diffQuery.isFetching && !diffQuery.data ? (
            <p
              role="status"
              className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground"
            >
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              正在读取文件差异…
            </p>
          ) : diffQuery.isError ? (
            <p role="alert" className="px-4 py-4 text-xs text-destructive">
              {diffQuery.error instanceof Error ? diffQuery.error.message : "无法读取文件改动。"}
            </p>
          ) : parsedView?.tooLarge ? (
            <p className="px-4 py-4 text-xs text-muted-foreground">
              该文件改动内容过大，暂不在面板内直接渲染，以免卡顿。
            </p>
          ) : parsedView ? (
            <DiffBody file={parsedView.file} diff={parsedView.diff} options={viewOptions} />
          ) : (
            <p className="px-4 py-4 text-xs text-muted-foreground">没有可显示的改动内容。</p>
          )}
        </div>
      </div>
    </section>
  );
}
