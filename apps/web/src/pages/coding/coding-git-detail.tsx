import type {
  GitChangedFile,
  GitChangedFileStatus,
  GitCommitDetail,
  GitRepoOverview,
} from "@sololab/desktop/api";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Folder,
  FolderOpen,
  FolderTree,
  GitBranch,
  GitCommitHorizontal,
  History,
  List,
  LoaderCircle,
  Tag,
  Undo2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DiffStat } from "../../components/diff-view.tsx";
import { FileIcon } from "../../components/file-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { CodeBlockCopyButton } from "../../components/ui/code-block.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { splitPath } from "../../lib/coding/diff.ts";
import { formatCommitDateTime, UNCOMMITTED_COMMIT_SHA } from "../../lib/coding/git-graph.ts";
import {
  buildChangedFileTree,
  type ChangedFileTreeNode,
  collectDirectoryPaths,
} from "../../lib/coding/git-tree.ts";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";
import { CodingGitWorkingTree } from "./coding-git-working-tree.tsx";

const STATUS_TONE: Record<GitChangedFileStatus, string> = {
  A: "text-green-600 dark:text-green-400",
  U: "text-green-600 dark:text-green-400",
  M: "text-amber-600 dark:text-amber-400",
  R: "text-amber-600 dark:text-amber-400",
  C: "text-amber-600 dark:text-amber-400",
  T: "text-amber-600 dark:text-amber-400",
  D: "text-red-600 dark:text-red-400",
};

const STATUS_LABEL_KEY: Record<GitChangedFileStatus, MessageKey> = {
  A: "git.status.A",
  U: "git.status.U",
  M: "git.status.M",
  R: "git.status.R",
  C: "git.status.C",
  T: "git.status.T",
  D: "git.status.D",
};

/** 改动文件清单：同时被详情面板和单文件 Diff 的左侧文件列表复用。 */
export function GitChangedFilesPane({
  files,
  loading = false,
  error,
  emptyText,
  treeMode,
  onTreeModeChange,
  activePath,
  onSelectFile,
  collapsible = false,
  collapsed = false,
  onToggleCollapsed,
  className,
}: {
  files: readonly GitChangedFile[];
  loading?: boolean;
  error?: string;
  emptyText?: string;
  treeMode: boolean;
  onTreeModeChange: (tree: boolean) => void;
  activePath?: string;
  onSelectFile: (file: GitChangedFile) => void;
  collapsible?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  className?: string;
}) {
  const { t } = useT();
  const resolvedEmptyText = emptyText ?? t("git.detail.emptyFiles");
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set());

  const treeNodes = useMemo(() => buildChangedFileTree(files), [files]);
  const allDirPaths = useMemo(() => collectDirectoryPaths(treeNodes), [treeNodes]);

  const { totalAdditions, totalDeletions } = useMemo(() => {
    let additions = 0;
    let deletions = 0;
    for (const file of files) {
      additions += file.additions;
      deletions += file.deletions;
    }
    return { totalAdditions: additions, totalDeletions: deletions };
  }, [files]);

  const allCollapsed =
    allDirPaths.length > 0 && allDirPaths.every((dirPath) => collapsedDirs.has(dirPath));

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((previous) => {
      const next = new Set(previous);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const toggleAllDirs = () => {
    if (allCollapsed) {
      setCollapsedDirs(new Set());
    } else {
      setCollapsedDirs(new Set(allDirPaths));
    }
  };

  return (
    <div className={cn("flex min-h-0 flex-col bg-background", !collapsed && "h-full", className)}>
      <div
        className={cn(
          "flex h-9 shrink-0 items-center gap-2 px-2.5",
          !collapsed && "border-b border-border/60",
        )}
      >
        {collapsible ? (
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-label={collapsed ? t("git.detail.expandFiles") : t("git.detail.collapseFiles")}
            title={collapsed ? t("git.detail.expandFiles") : t("git.detail.collapseFiles")}
            onClick={onToggleCollapsed}
            className="-ml-1 flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
          >
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform",
                !collapsed && "rotate-90",
              )}
            />
            <span className="text-xs font-medium text-foreground tabular-nums">
              {t("git.fileCount", { count: files.length })}
            </span>
            {(totalAdditions > 0 || totalDeletions > 0) && (
              <DiffStat additions={totalAdditions} deletions={totalDeletions} />
            )}
          </button>
        ) : (
          <>
            <span className="text-xs font-medium text-foreground tabular-nums">
              {t("git.fileCount", { count: files.length })}
            </span>
            {(totalAdditions > 0 || totalDeletions > 0) && (
              <DiffStat additions={totalAdditions} deletions={totalDeletions} />
            )}
          </>
        )}
        {!collapsed && (
          <div className="ml-auto flex items-center gap-0.5">
            {treeMode && allDirPaths.length > 0 && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={
                  allCollapsed ? t("git.detail.expandAllDirs") : t("git.detail.collapseAllDirs")
                }
                title={
                  allCollapsed ? t("git.detail.expandAllDirs") : t("git.detail.collapseAllDirs")
                }
                onClick={toggleAllDirs}
              >
                {allCollapsed ? (
                  <ChevronsUpDown aria-hidden="true" />
                ) : (
                  <ChevronsDownUp aria-hidden="true" />
                )}
              </Button>
            )}
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={
                treeMode ? t("git.detail.switchToFlatAria") : t("git.detail.switchToTreeAria")
              }
              aria-pressed={treeMode}
              title={
                treeMode ? t("git.detail.switchToFlatTitle") : t("git.detail.switchToTreeTitle")
              }
              onClick={() => onTreeModeChange(!treeMode)}
            >
              {treeMode ? <List aria-hidden="true" /> : <FolderTree aria-hidden="true" />}
            </Button>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain py-1">
          {loading && files.length === 0 ? (
            <p
              role="status"
              className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground"
            >
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              {t("git.detail.loadingFiles")}
            </p>
          ) : error ? (
            <p role="alert" className="px-3 py-3 text-xs text-destructive">
              {error}
            </p>
          ) : files.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted-foreground">{resolvedEmptyText}</p>
          ) : treeMode ? (
            <ChangedFileTreeNodes
              nodes={treeNodes}
              depth={0}
              collapsedDirs={collapsedDirs}
              activePath={activePath}
              onToggleDir={toggleDir}
              onSelectFile={onSelectFile}
            />
          ) : (
            <ul aria-label={t("git.detail.filesListAria")} className="flex flex-col">
              {files.map((file) => (
                <li key={file.path}>
                  <ChangedFileRow
                    file={file}
                    depth={0}
                    treeMode={false}
                    selected={activePath === file.path}
                    onSelect={() => onSelectFile(file)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ChangedFileTreeNodes({
  nodes,
  depth,
  collapsedDirs,
  activePath,
  onToggleDir,
  onSelectFile,
}: {
  nodes: readonly ChangedFileTreeNode[];
  depth: number;
  collapsedDirs: ReadonlySet<string>;
  activePath?: string;
  onToggleDir: (path: string) => void;
  onSelectFile: (file: GitChangedFile) => void;
}) {
  const { t } = useT();
  return (
    <ul className="flex flex-col">
      {nodes.map((node) => {
        if (node.type === "dir") {
          const expanded = !collapsedDirs.has(node.path);
          return (
            <li key={node.path}>
              <button
                type="button"
                aria-expanded={expanded}
                title={node.path}
                onClick={() => onToggleDir(node.path)}
                style={{ paddingLeft: `calc(var(--spacing) * ${depth * 3 + 2})` }}
                className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-2.5 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent"
              >
                <ChevronRight
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0 text-muted-foreground transition-transform",
                    expanded && "rotate-90",
                  )}
                />
                {expanded ? (
                  <FolderOpen
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                ) : (
                  <Folder aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 truncate text-foreground">{node.name}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                  {t("git.fileCount", { count: node.fileCount })}
                </span>
              </button>
              {expanded && (
                <ChangedFileTreeNodes
                  nodes={node.children}
                  depth={depth + 1}
                  collapsedDirs={collapsedDirs}
                  activePath={activePath}
                  onToggleDir={onToggleDir}
                  onSelectFile={onSelectFile}
                />
              )}
            </li>
          );
        }

        return (
          <li key={node.path}>
            <ChangedFileRow
              file={node.file}
              depth={depth}
              treeMode
              selected={activePath === node.path}
              onSelect={() => onSelectFile(node.file)}
            />
          </li>
        );
      })}
    </ul>
  );
}

function ChangedFileRow({
  file,
  depth,
  treeMode,
  selected,
  onSelect,
}: {
  file: GitChangedFile;
  depth: number;
  treeMode: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useT();
  const { name, dir } = splitPath(file.path);
  const statusLabel = t(STATUS_LABEL_KEY[file.status]);
  const titleText = file.oldPath
    ? `${file.oldPath} → ${file.path} (${statusLabel})`
    : `${file.path} (${statusLabel})`;

  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      title={titleText}
      onClick={onSelect}
      style={{ paddingLeft: `calc(var(--spacing) * ${treeMode ? depth * 3 + 5 : 2.5})` }}
      className={cn(
        "mx-1 flex h-7 w-[calc(100%-0.5rem)] min-w-0 items-center gap-1.5 rounded-md pr-2.5 text-left text-xs transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent",
        selected && "bg-muted/85 dark:bg-surface-elevated",
      )}
    >
      <FileIcon path={file.path} />
      {treeMode ? (
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            STATUS_TONE[file.status],
            file.status === "D" && "line-through",
          )}
        >
          {name}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span
            className={cn(
              "shrink-0 truncate",
              STATUS_TONE[file.status],
              file.status === "D" && "line-through",
            )}
          >
            {name}
          </span>
          {dir && <span className="min-w-0 truncate text-[11px] text-muted-foreground">{dir}</span>}
        </span>
      )}
      {file.binary && file.additions === 0 && file.deletions === 0 ? (
        <span className="shrink-0 text-[11px] text-muted-foreground">{t("git.status.binary")}</span>
      ) : (
        <DiffStat additions={file.additions} deletions={file.deletions} />
      )}
      <span
        className={cn("w-3 shrink-0 text-right font-mono text-[11px]", STATUS_TONE[file.status])}
        title={statusLabel}
      >
        {file.status}
        <span className="sr-only">{statusLabel}</span>
      </span>
    </button>
  );
}

export type GitDetailActions = {
  busyAction?: string | null;
  lastCommitMessage?: string;
  onStageFiles?: (paths: string[]) => void;
  onStageAll?: () => void;
  onUnstageFiles?: (paths: string[]) => void;
  onUnstageAll?: () => void;
  onDiscardFiles?: (paths: string[]) => void;
  onDiscardAll?: (hasUntracked: boolean) => void;
  onCommit?: (input: {
    message: string;
    amend: boolean;
    stageAll: boolean;
    push: boolean;
  }) => Promise<boolean>;
  onSaveStash?: () => void;
  onCreateBranchFromCommit?: (detail: GitCommitDetail) => void;
  onCreateTagFromCommit?: (detail: GitCommitDetail) => void;
  onCheckoutCommit?: (detail: GitCommitDetail) => void;
  onCherryPickCommit?: (detail: GitCommitDetail) => void;
  onRevertCommit?: (detail: GitCommitDetail) => void;
  onResetCommit?: (detail: GitCommitDetail) => void;
};

/** 右侧（宽屏）或下方（窄屏）详情栏：未提交时展示工作区暂存与提交台，提交记录展示文件清单、详情与提交操作。 */
export function CodingGitDetail({
  selectedSha,
  overview,
  commitDetail,
  detailLoading,
  detailError,
  uncommittedFiles = [],
  uncommittedLoading = false,
  uncommittedError,
  treeMode,
  onTreeModeChange,
  activeFilePath,
  activeDiffScope,
  onOpenFile,
  onSelectCommit,
  filesOpen = true,
  onFilesOpenChange,
  infoOpen = true,
  onInfoOpenChange,
  actions = {},
  className,
}: {
  selectedSha: string | null;
  overview?: GitRepoOverview;
  commitDetail?: GitCommitDetail;
  detailLoading: boolean;
  detailError?: string;
  uncommittedFiles?: readonly GitChangedFile[];
  uncommittedLoading?: boolean;
  uncommittedError?: string;
  treeMode: boolean;
  onTreeModeChange: (tree: boolean) => void;
  activeFilePath?: string;
  activeDiffScope?: "all" | "staged" | "unstaged";
  onOpenFile: (file: GitChangedFile, scope?: "all" | "staged" | "unstaged") => void;
  onSelectCommit: (sha: string) => void;
  filesOpen?: boolean;
  onFilesOpenChange?: (open: boolean) => void;
  infoOpen?: boolean;
  onInfoOpenChange?: (open: boolean) => void;
  actions?: GitDetailActions;
  className?: string;
}) {
  const { t } = useT();
  if (!selectedSha) {
    return (
      <section
        aria-label={t("git.detail.sectionAria")}
        className={cn(
          "flex h-full min-h-0 flex-col items-center justify-center gap-2 bg-background p-6 text-center",
          className,
        )}
      >
        <GitCommitHorizontal aria-hidden="true" className="size-6 text-muted-foreground" />
        <p className="text-xs font-medium text-foreground">{t("git.detail.emptyTitle")}</p>
        <p className="text-xs text-muted-foreground">{t("git.detail.emptyDescription")}</p>
      </section>
    );
  }

  const isUncommitted = selectedSha === UNCOMMITTED_COMMIT_SHA;
  if (isUncommitted) {
    return (
      <section
        aria-label={t("git.detail.workingTreeAria")}
        className={cn("flex h-full min-h-0 flex-col bg-background", className)}
      >
        <CodingGitWorkingTree
          overview={overview}
          files={uncommittedFiles}
          loading={uncommittedLoading}
          error={uncommittedError}
          lastCommitMessage={actions.lastCommitMessage}
          treeMode={treeMode}
          onTreeModeChange={onTreeModeChange}
          activeFilePath={activeFilePath}
          activeDiffScope={activeDiffScope}
          filesOpen={filesOpen}
          onFilesOpenChange={onFilesOpenChange}
          infoOpen={infoOpen}
          onInfoOpenChange={onInfoOpenChange}
          busyAction={actions.busyAction ?? null}
          onOpenFile={(file, scope) => onOpenFile(file, scope)}
          onStageFiles={(paths) => actions.onStageFiles?.(paths)}
          onStageAll={() => actions.onStageAll?.()}
          onUnstageFiles={(paths) => actions.onUnstageFiles?.(paths)}
          onUnstageAll={() => actions.onUnstageAll?.()}
          onDiscardFiles={(paths) => actions.onDiscardFiles?.(paths)}
          onDiscardAll={(hasUntracked) => actions.onDiscardAll?.(hasUntracked)}
          onCommit={(input) =>
            actions.onCommit ? actions.onCommit(input) : Promise.resolve(false)
          }
          onSaveStash={() => actions.onSaveStash?.()}
        />
      </section>
    );
  }

  const files = commitDetail?.files ?? [];
  const busy = Boolean(actions.busyAction);
  const hasCommitActions =
    actions.onCreateBranchFromCommit ||
    actions.onCreateTagFromCommit ||
    actions.onCheckoutCommit ||
    actions.onCherryPickCommit ||
    actions.onRevertCommit ||
    actions.onResetCommit;

  const filesPaneNode = (
    <GitChangedFilesPane
      files={files}
      loading={detailLoading}
      error={detailError}
      emptyText={t("git.detail.emptyCommitFiles")}
      treeMode={treeMode}
      onTreeModeChange={onTreeModeChange}
      activePath={activeFilePath}
      onSelectFile={(file) => onOpenFile(file, "all")}
      collapsible={Boolean(onFilesOpenChange)}
      collapsed={!filesOpen}
      onToggleCollapsed={() => onFilesOpenChange?.(!filesOpen)}
    />
  );

  const infoPaneNode = (
    <div className={cn("flex min-h-0 flex-col bg-background", infoOpen && "h-full")}>
      {onInfoOpenChange && (
        <button
          type="button"
          aria-expanded={infoOpen}
          aria-label={infoOpen ? t("git.detail.collapseInfo") : t("git.detail.expandInfo")}
          title={infoOpen ? t("git.detail.collapseInfo") : t("git.detail.expandInfo")}
          onClick={() => onInfoOpenChange(!infoOpen)}
          className={cn(
            "flex h-8 w-full shrink-0 items-center gap-1.5 px-2.5 text-left text-xs outline-none hover:bg-accent/60 focus-visible:bg-accent",
            (!filesOpen || !infoOpen) && "border-t border-border/60",
            infoOpen && "border-b border-border/60",
          )}
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              infoOpen && "rotate-90",
            )}
          />
          <span className="shrink-0 font-medium text-foreground">
            {t("git.detail.infoHeading")}
          </span>
          {!infoOpen && commitDetail && (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {commitDetail.shortSha} · {commitDetail.subject}
            </span>
          )}
        </button>
      )}
      {infoOpen && (
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-3">
          {detailLoading && !commitDetail ? (
            <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              {t("git.detail.loadingDetail")}
            </p>
          ) : detailError ? (
            <p role="alert" className="text-xs text-destructive">
              {detailError}
            </p>
          ) : commitDetail ? (
            <div data-selectable className="flex flex-col gap-2 text-xs">
              <p className="font-medium leading-relaxed text-foreground">{commitDetail.subject}</p>
              {commitDetail.body && (
                <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
                  {commitDetail.body}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-mono text-foreground">
                  {commitDetail.shortSha}
                  <CodeBlockCopyButton
                    value={commitDetail.sha}
                    aria-label={t("git.detail.copyFullHash")}
                    title={t("git.detail.copyFullHash")}
                    className="size-5"
                  />
                </span>
                <span>
                  {t("git.detail.author", { name: commitDetail.authorName })}
                  {commitDetail.authorEmail ? ` <${commitDetail.authorEmail}>` : ""}
                </span>
                <span className="tabular-nums">{formatCommitDateTime(commitDetail.timestamp)}</span>
              </div>
              {commitDetail.parents.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                  <span>{t("git.detail.parentsLabel")}</span>
                  {commitDetail.parents.map((parentSha) => (
                    <Button
                      key={parentSha}
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => onSelectCommit(parentSha)}
                      title={t("git.detail.jumpToParent", { sha: parentSha })}
                      className="h-5 px-1.5 font-mono text-[11px]"
                    >
                      {parentSha.slice(0, 7)}
                    </Button>
                  ))}
                </div>
              )}
              {commitDetail.branches.length > 0 && (
                <p className="leading-relaxed text-muted-foreground">
                  {t("git.detail.inBranches", {
                    count: commitDetail.branches.length,
                    branches: commitDetail.branches.join(t("git.detail.branchListSep")),
                  })}
                </p>
              )}
              {hasCommitActions && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {actions.onCreateBranchFromCommit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => actions.onCreateBranchFromCommit?.(commitDetail)}
                    >
                      <GitBranch aria-hidden="true" />
                      {t("git.detail.btnBranch")}
                    </Button>
                  )}
                  {actions.onCreateTagFromCommit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => actions.onCreateTagFromCommit?.(commitDetail)}
                    >
                      <Tag aria-hidden="true" />
                      {t("git.detail.btnTag")}
                    </Button>
                  )}
                  {actions.onCheckoutCommit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => actions.onCheckoutCommit?.(commitDetail)}
                    >
                      <GitCommitHorizontal aria-hidden="true" />
                      {t("git.detail.btnCheckout")}
                    </Button>
                  )}
                  {actions.onCherryPickCommit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => actions.onCherryPickCommit?.(commitDetail)}
                    >
                      {t("git.detail.btnCherryPick")}
                    </Button>
                  )}
                  {actions.onRevertCommit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => actions.onRevertCommit?.(commitDetail)}
                    >
                      <Undo2 aria-hidden="true" />
                      {t("git.detail.btnRevert")}
                    </Button>
                  )}
                  {actions.onResetCommit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => actions.onResetCommit?.(commitDetail)}
                      className="text-destructive hover:text-destructive"
                    >
                      <History aria-hidden="true" />
                      {t("git.detail.btnReset")}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-label={t("git.detail.panelAria")}
      className={cn("flex h-full min-h-0 flex-col bg-background", className)}
    >
      {filesOpen && infoOpen ? (
        <ResizablePanelGroup orientation="vertical">
          <ResizablePanel defaultSize="64" minSize="25">
            {filesPaneNode}
          </ResizablePanel>
          <ResizableHandle aria-label={t("git.detail.resizeRatioAria")} className="hover:bg-ring" />
          <ResizablePanel defaultSize="36" minSize="18">
            {infoPaneNode}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <div className={filesOpen ? "min-h-0 flex-1" : "shrink-0"}>{filesPaneNode}</div>
          <div className={infoOpen ? "min-h-0 flex-1" : "shrink-0"}>{infoPaneNode}</div>
        </div>
      )}
    </section>
  );
}
