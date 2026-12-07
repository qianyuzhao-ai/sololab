import type { GitChangedFile, GitChangedFileStatus, GitRepoOverview } from "@sololab/desktop/api";
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronRight,
  Copy,
  Eye,
  Folder,
  FolderOpen,
  FolderTree,
  List,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { DiffStat } from "../../components/diff-view.tsx";
import { FileIcon } from "../../components/file-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { splitPath } from "../../lib/coding/diff.ts";
import { buildChangedFileTree, type ChangedFileTreeNode } from "../../lib/coding/git-tree.ts";
import { cn } from "../../lib/utils.ts";

const STATUS_TONE: Record<GitChangedFileStatus, string> = {
  A: "text-green-600 dark:text-green-400",
  U: "text-green-600 dark:text-green-400",
  M: "text-amber-600 dark:text-amber-400",
  R: "text-amber-600 dark:text-amber-400",
  C: "text-amber-600 dark:text-amber-400",
  T: "text-amber-600 dark:text-amber-400",
  D: "text-red-600 dark:text-red-400",
};

const STATUS_LABEL: Record<GitChangedFileStatus, string> = {
  A: "新增",
  U: "未跟踪",
  M: "修改",
  R: "重命名",
  C: "复制",
  T: "类型变更",
  D: "删除",
};

function copyText(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

type DiffScope = "staged" | "unstaged";

/** 把同一个文件按已暂存/未暂存的增删统计映射为展示用的 GitChangedFile。 */
function mapFileForSection(file: GitChangedFile, scope: DiffScope): GitChangedFile {
  if (scope === "staged") {
    const statusLetter = file.indexStatus;
    const status: GitChangedFileStatus =
      statusLetter === "A" ||
      statusLetter === "D" ||
      statusLetter === "R" ||
      statusLetter === "C" ||
      statusLetter === "T"
        ? statusLetter
        : file.status;
    return {
      ...file,
      status,
      additions: file.stagedAdditions ?? file.additions,
      deletions: file.stagedDeletions ?? file.deletions,
    };
  }
  const wtLetter = file.worktreeStatus;
  const status: GitChangedFileStatus =
    file.status === "U"
      ? "U"
      : wtLetter === "D" || wtLetter === "T" || wtLetter === "R" || wtLetter === "C"
        ? wtLetter
        : "M";
  return {
    ...file,
    status,
    additions: file.unstagedAdditions ?? file.additions,
    deletions: file.unstagedDeletions ?? file.deletions,
  };
}

/** 工作区未提交改动交互台：冲突/已暂存/未暂存分组管理、单文件操作及提交表单。 */
export function CodingGitWorkingTree({
  overview,
  files,
  loading,
  error,
  lastCommitMessage,
  treeMode,
  onTreeModeChange,
  activeFilePath,
  activeDiffScope,
  filesOpen = true,
  onFilesOpenChange,
  infoOpen = true,
  onInfoOpenChange,
  busyAction,
  onOpenFile,
  onStageFiles,
  onStageAll,
  onUnstageFiles,
  onUnstageAll,
  onDiscardFiles,
  onDiscardAll,
  onCommit,
  onSaveStash,
}: {
  overview?: GitRepoOverview;
  files: readonly GitChangedFile[];
  loading: boolean;
  error?: string;
  lastCommitMessage?: string;
  treeMode: boolean;
  onTreeModeChange: (tree: boolean) => void;
  activeFilePath?: string;
  activeDiffScope?: "all" | "staged" | "unstaged";
  filesOpen?: boolean;
  onFilesOpenChange?: (open: boolean) => void;
  infoOpen?: boolean;
  onInfoOpenChange?: (open: boolean) => void;
  busyAction: string | null;
  onOpenFile: (file: GitChangedFile, scope: "staged" | "unstaged" | "all") => void;
  onStageFiles: (paths: string[]) => void;
  onStageAll: () => void;
  onUnstageFiles: (paths: string[]) => void;
  onUnstageAll: () => void;
  onDiscardFiles: (paths: string[]) => void;
  onDiscardAll: (hasUntracked: boolean) => void;
  onCommit: (input: {
    message: string;
    amend: boolean;
    stageAll: boolean;
    push: boolean;
  }) => Promise<boolean>;
  onSaveStash: () => void;
}) {
  const [conflictsOpen, setConflictsOpen] = useState(true);
  const [stagedOpen, setStagedOpen] = useState(true);
  const [unstagedOpen, setUnstagedOpen] = useState(true);
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [formError, setFormError] = useState<string>();
  const amendCheckId = useId();

  const busy = Boolean(busyAction);
  const hasRemotes = (overview?.remotes?.length ?? 0) > 0;
  const canPush = hasRemotes && !overview?.detached;

  const { conflictFiles, stagedFiles, unstagedFiles } = useMemo(() => {
    const conflicts: GitChangedFile[] = [];
    const staged: GitChangedFile[] = [];
    const unstaged: GitChangedFile[] = [];

    for (const file of files) {
      if (file.conflicted) {
        conflicts.push(file);
        continue;
      }
      // 测试 mock 或旧数据未携带 staged/unstaged 字段时，默认归为未暂存文件。
      if (file.staged === undefined && file.unstaged === undefined) {
        unstaged.push(file);
        continue;
      }
      if (file.staged) staged.push(mapFileForSection(file, "staged"));
      if (file.unstaged) unstaged.push(mapFileForSection(file, "unstaged"));
    }
    return { conflictFiles: conflicts, stagedFiles: staged, unstagedFiles: unstaged };
  }, [files]);

  // 勾选 Amend 且输入框为空时，主动回填上一次提交信息。
  useEffect(() => {
    if (amend && !commitMessage.trim() && lastCommitMessage) {
      setCommitMessage(lastCommitMessage);
    }
  }, [amend, commitMessage, lastCommitMessage]);

  const hasUntracked = unstagedFiles.some((f) => f.status === "U");
  const canCommitWithoutStageAll = stagedFiles.length > 0 || amend;
  const needsAutoStageAll = stagedFiles.length === 0 && !amend && unstagedFiles.length > 0;
  const canSubmit =
    !busy &&
    commitMessage.trim().length > 0 &&
    conflictFiles.length === 0 &&
    (stagedFiles.length > 0 || unstagedFiles.length > 0 || (amend && !overview?.unborn));

  const submitCommit = async (push: boolean) => {
    if (busy) return;
    if (conflictFiles.length > 0) {
      setFormError("还有未解决的冲突文件，请先处理并暂存后再提交。");
      return;
    }
    if (!commitMessage.trim()) {
      setFormError("请输入提交说明。");
      return;
    }
    setFormError(undefined);
    const ok = await onCommit({
      message: commitMessage.trim(),
      amend,
      stageAll: needsAutoStageAll,
      push,
    });
    if (ok) {
      setCommitMessage("");
      setAmend(false);
    }
  };

  const filesSection = (
    <div className={cn("flex min-h-0 flex-col bg-background", filesOpen && "h-full")}>
      <div
        className={cn(
          "flex h-9 shrink-0 items-center gap-1.5 px-2.5",
          filesOpen && "border-b border-border",
        )}
      >
        {onFilesOpenChange ? (
          <button
            type="button"
            aria-expanded={filesOpen}
            aria-label={filesOpen ? "折叠未提交文件列表" : "展开未提交文件列表"}
            title={filesOpen ? "折叠未提交文件列表" : "展开未提交文件列表"}
            onClick={() => onFilesOpenChange(!filesOpen)}
            className="-ml-1 flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
          >
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform",
                filesOpen && "rotate-90",
              )}
            />
            <span className="min-w-0 truncate text-xs font-medium text-foreground tabular-nums">
              {conflictFiles.length > 0 ? `${conflictFiles.length} 冲突 · ` : ""}
              已暂存 {stagedFiles.length} / 未暂存 {unstagedFiles.length}
            </span>
          </button>
        ) : (
          <span className="min-w-0 truncate text-xs font-medium text-foreground tabular-nums">
            {conflictFiles.length > 0 ? `${conflictFiles.length} 冲突 · ` : ""}
            已暂存 {stagedFiles.length} / 未暂存 {unstagedFiles.length}
          </span>
        )}
        {filesOpen && (
          <div className="ml-auto flex items-center gap-0.5">
            {unstagedFiles.length > 0 && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={busy}
                onClick={onStageAll}
                aria-label="全部暂存"
                title="全部暂存"
              >
                <Plus aria-hidden="true" />
              </Button>
            )}
            {stagedFiles.length > 0 && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={busy}
                onClick={onUnstageAll}
                aria-label="全部取消暂存"
                title="全部取消暂存"
              >
                <Minus aria-hidden="true" />
              </Button>
            )}
            {files.length > 0 && !overview?.unborn && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={busy}
                onClick={onSaveStash}
                aria-label="储藏工作区改动"
                title="储藏改动"
              >
                <Archive aria-hidden="true" />
              </Button>
            )}
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={treeMode ? "切为平铺文件列表" : "切为目录树视图"}
              aria-pressed={treeMode}
              title={treeMode ? "切为平铺列表" : "切为目录树"}
              onClick={() => onTreeModeChange(!treeMode)}
            >
              {treeMode ? <List aria-hidden="true" /> : <FolderTree aria-hidden="true" />}
            </Button>
          </div>
        )}
      </div>

      {filesOpen && (
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain py-1">
          {loading && files.length === 0 ? (
            <p
              role="status"
              className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground"
            >
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              正在读取工作区改动…
            </p>
          ) : error ? (
            <p role="alert" className="px-3 py-3 text-xs text-destructive">
              {error}
            </p>
          ) : files.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted-foreground">当前工作区没有未提交的改动。</p>
          ) : (
            <div className="flex flex-col gap-1">
              {conflictFiles.length > 0 && (
                <WorkingSection
                  title="合并冲突"
                  count={conflictFiles.length}
                  open={conflictsOpen}
                  onOpenChange={setConflictsOpen}
                  tone="danger"
                  files={conflictFiles}
                  treeMode={treeMode}
                  scope="unstaged"
                  activeFilePath={activeFilePath}
                  activeDiffScope={activeDiffScope}
                  busy={busy}
                  onOpenFile={(file) => onOpenFile(file, "unstaged")}
                  onPrimaryAction={(file) => onStageFiles([file.path])}
                  primaryActionLabel="标记已解决（暂存）"
                  primaryIcon="resolve"
                  onDiscardFile={(file) => onDiscardFiles([file.path])}
                />
              )}

              {stagedFiles.length > 0 && (
                <WorkingSection
                  title="已暂存的改动"
                  count={stagedFiles.length}
                  open={stagedOpen}
                  onOpenChange={setStagedOpen}
                  headerAction={
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={onUnstageAll}
                      aria-label="取消暂存全部"
                      title="全部取消暂存"
                      className="size-5"
                    >
                      <Minus aria-hidden="true" />
                    </Button>
                  }
                  files={stagedFiles}
                  treeMode={treeMode}
                  scope="staged"
                  activeFilePath={activeFilePath}
                  activeDiffScope={activeDiffScope}
                  busy={busy}
                  onOpenFile={(file) => onOpenFile(file, "staged")}
                  onPrimaryAction={(file) => onUnstageFiles([file.path])}
                  primaryActionLabel="取消暂存"
                  primaryIcon="unstage"
                />
              )}

              {unstagedFiles.length > 0 && (
                <WorkingSection
                  title="未暂存的改动"
                  count={unstagedFiles.length}
                  open={unstagedOpen}
                  onOpenChange={setUnstagedOpen}
                  headerAction={
                    <div className="flex items-center gap-0.5">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={onStageAll}
                        aria-label="暂存全部未暂存文件"
                        title="全部暂存"
                        className="size-5"
                      >
                        <Plus aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onDiscardAll(hasUntracked)}
                        aria-label="丢弃全部未暂存改动"
                        title="丢弃全部未暂存改动…"
                        className="size-5 text-destructive hover:text-destructive"
                      >
                        <RotateCcw aria-hidden="true" />
                      </Button>
                    </div>
                  }
                  files={unstagedFiles}
                  treeMode={treeMode}
                  scope="unstaged"
                  activeFilePath={activeFilePath}
                  activeDiffScope={activeDiffScope}
                  busy={busy}
                  onOpenFile={(file) => onOpenFile(file, "unstaged")}
                  onPrimaryAction={(file) => onStageFiles([file.path])}
                  primaryActionLabel="暂存"
                  primaryIcon="stage"
                  onDiscardFile={(file) => onDiscardFiles([file.path])}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const commitSection = (
    <div className={cn("flex min-h-0 flex-col bg-background", infoOpen && "h-full")}>
      {onInfoOpenChange && (
        <button
          type="button"
          aria-expanded={infoOpen}
          aria-label={infoOpen ? "折叠提交表单" : "展开提交表单"}
          title={infoOpen ? "折叠提交表单" : "展开提交表单"}
          onClick={() => onInfoOpenChange(!infoOpen)}
          className={cn(
            "flex h-8 w-full shrink-0 items-center gap-1.5 px-2.5 text-left text-xs outline-none hover:bg-accent/60 focus-visible:bg-accent",
            (!filesOpen || !infoOpen) && "border-t border-border",
            infoOpen && "border-b border-border",
          )}
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              infoOpen && "rotate-90",
            )}
          />
          <span className="shrink-0 font-medium text-foreground">提交说明</span>
          {!infoOpen && commitMessage.trim() && (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {commitMessage.trim()}
            </span>
          )}
        </button>
      )}
      {infoOpen && (
        <form
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto overscroll-contain p-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitCommit(false);
          }}
        >
          <Textarea
            value={commitMessage}
            onChange={(e) => {
              setCommitMessage(e.target.value);
              if (formError) setFormError(undefined);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && canSubmit) {
                e.preventDefault();
                void submitCommit(false);
              }
            }}
            placeholder="输入提交说明（Cmd/Ctrl + Enter 提交）…"
            aria-label="提交说明"
            rows={3}
            disabled={busy}
            className="min-h-16 flex-1 resize-none text-xs md:text-xs"
          />

          {formError && (
            <p role="alert" className="text-[11px] leading-snug text-destructive">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Checkbox
                id={amendCheckId}
                checked={amend}
                onCheckedChange={(v) => setAmend(v === true)}
                disabled={busy || Boolean(overview?.unborn)}
              />
              <label
                htmlFor={amendCheckId}
                className="cursor-pointer select-none text-[11px] text-muted-foreground"
                title="将改动并入并修订最近一次提交"
              >
                修订上次（Amend）
              </label>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              {canPush && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canSubmit}
                  onClick={() => void submitCommit(true)}
                  title="提交并立即推送到远端"
                >
                  提交并推送
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                disabled={!canSubmit}
                title={
                  needsAutoStageAll
                    ? "当前暂存区为空，点击将自动暂存全部工作区改动后提交"
                    : "提交已暂存的改动"
                }
              >
                {busyAction === "commit" ? (
                  <>
                    <LoaderCircle aria-hidden="true" className="animate-spin" />
                    <span>提交中…</span>
                  </>
                ) : amend ? (
                  <span>修订上次提交</span>
                ) : canCommitWithoutStageAll ? (
                  <span>提交（{stagedFiles.length}）</span>
                ) : (
                  <span>全部暂存并提交</span>
                )}
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );

  if (filesOpen && infoOpen) {
    return (
      <ResizablePanelGroup orientation="vertical">
        <ResizablePanel defaultSize="62" minSize="28">
          {filesSection}
        </ResizablePanel>

        <ResizableHandle aria-label="调整工作区文件与提交表单比例" className="hover:bg-ring" />

        <ResizablePanel defaultSize="38" minSize="24">
          {commitSection}
        </ResizablePanel>
      </ResizablePanelGroup>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={filesOpen ? "min-h-0 flex-1" : "shrink-0"}>{filesSection}</div>
      <div className={infoOpen ? "min-h-0 flex-1" : "shrink-0"}>{commitSection}</div>
    </div>
  );
}

function WorkingSection({
  title,
  count,
  open,
  onOpenChange,
  tone,
  headerAction,
  files,
  treeMode,
  scope,
  activeFilePath,
  activeDiffScope,
  busy,
  onOpenFile,
  onPrimaryAction,
  primaryActionLabel,
  primaryIcon,
  onDiscardFile,
}: {
  title: string;
  count: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tone?: "danger";
  headerAction?: React.ReactNode;
  files: readonly GitChangedFile[];
  treeMode: boolean;
  scope: "staged" | "unstaged";
  activeFilePath?: string;
  activeDiffScope?: "all" | "staged" | "unstaged";
  busy: boolean;
  onOpenFile: (file: GitChangedFile) => void;
  onPrimaryAction: (file: GitChangedFile) => void;
  primaryActionLabel: string;
  primaryIcon: "stage" | "unstage" | "resolve";
  onDiscardFile?: (file: GitChangedFile) => void;
}) {
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set());
  const treeNodes = useMemo(() => buildChangedFileTree(files), [files]);

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const isRowSelected = (filePath: string) =>
    activeFilePath === filePath && (activeDiffScope === undefined || activeDiffScope === scope);

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="flex flex-col">
      <div className="flex h-7 items-center px-1.5">
        <CollapsibleTrigger className="group/wk-sec flex min-w-0 flex-1 items-center gap-1 rounded-sm px-1 py-0.5 text-left text-xs font-medium text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent">
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 transition-transform group-data-[state=open]/wk-sec:rotate-90"
          />
          {tone === "danger" && (
            <AlertTriangle aria-hidden="true" className="size-3 shrink-0 text-destructive" />
          )}
          <span className={cn("truncate", tone === "danger" && "text-destructive")}>{title}</span>
          <span className="ml-1 text-[11px] font-normal tabular-nums">{count}</span>
        </CollapsibleTrigger>
        {headerAction && <div className="ml-1 shrink-0">{headerAction}</div>}
      </div>

      <CollapsibleContent className="flex flex-col">
        {treeMode ? (
          <WorkingTreeNodes
            nodes={treeNodes}
            depth={0}
            collapsedDirs={collapsedDirs}
            onToggleDir={toggleDir}
            isRowSelected={isRowSelected}
            busy={busy}
            onOpenFile={onOpenFile}
            onPrimaryAction={onPrimaryAction}
            primaryActionLabel={primaryActionLabel}
            primaryIcon={primaryIcon}
            onDiscardFile={onDiscardFile}
          />
        ) : (
          <ul className="flex flex-col">
            {files.map((file) => (
              <li key={`${scope}:${file.path}`}>
                <WorkingFileRow
                  file={file}
                  depth={0}
                  treeMode={false}
                  selected={isRowSelected(file.path)}
                  busy={busy}
                  onOpenFile={onOpenFile}
                  onPrimaryAction={onPrimaryAction}
                  primaryActionLabel={primaryActionLabel}
                  primaryIcon={primaryIcon}
                  onDiscardFile={onDiscardFile}
                />
              </li>
            ))}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function WorkingTreeNodes({
  nodes,
  depth,
  collapsedDirs,
  onToggleDir,
  isRowSelected,
  busy,
  onOpenFile,
  onPrimaryAction,
  primaryActionLabel,
  primaryIcon,
  onDiscardFile,
}: {
  nodes: readonly ChangedFileTreeNode[];
  depth: number;
  collapsedDirs: ReadonlySet<string>;
  onToggleDir: (path: string) => void;
  isRowSelected: (path: string) => boolean;
  busy: boolean;
  onOpenFile: (file: GitChangedFile) => void;
  onPrimaryAction: (file: GitChangedFile) => void;
  primaryActionLabel: string;
  primaryIcon: "stage" | "unstage" | "resolve";
  onDiscardFile?: (file: GitChangedFile) => void;
}) {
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
                  {node.fileCount} 个文件
                </span>
              </button>
              {expanded && (
                <WorkingTreeNodes
                  nodes={node.children}
                  depth={depth + 1}
                  collapsedDirs={collapsedDirs}
                  onToggleDir={onToggleDir}
                  isRowSelected={isRowSelected}
                  busy={busy}
                  onOpenFile={onOpenFile}
                  onPrimaryAction={onPrimaryAction}
                  primaryActionLabel={primaryActionLabel}
                  primaryIcon={primaryIcon}
                  onDiscardFile={onDiscardFile}
                />
              )}
            </li>
          );
        }

        return (
          <li key={node.path}>
            <WorkingFileRow
              file={node.file}
              depth={depth}
              treeMode
              selected={isRowSelected(node.path)}
              busy={busy}
              onOpenFile={onOpenFile}
              onPrimaryAction={onPrimaryAction}
              primaryActionLabel={primaryActionLabel}
              primaryIcon={primaryIcon}
              onDiscardFile={onDiscardFile}
            />
          </li>
        );
      })}
    </ul>
  );
}

function WorkingFileRow({
  file,
  depth,
  treeMode,
  selected,
  busy,
  onOpenFile,
  onPrimaryAction,
  primaryActionLabel,
  primaryIcon,
  onDiscardFile,
}: {
  file: GitChangedFile;
  depth: number;
  treeMode: boolean;
  selected: boolean;
  busy: boolean;
  onOpenFile: (file: GitChangedFile) => void;
  onPrimaryAction: (file: GitChangedFile) => void;
  primaryActionLabel: string;
  primaryIcon: "stage" | "unstage" | "resolve";
  onDiscardFile?: (file: GitChangedFile) => void;
}) {
  const { name, dir } = splitPath(file.path);
  const titleText = file.oldPath
    ? `${file.oldPath} → ${file.path}（${STATUS_LABEL[file.status]}）`
    : `${file.path}（${STATUS_LABEL[file.status]}）`;

  const actionIconEl =
    primaryIcon === "unstage" ? (
      <Minus aria-hidden="true" />
    ) : primaryIcon === "resolve" ? (
      <Check aria-hidden="true" />
    ) : (
      <Plus aria-hidden="true" />
    );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn(
            "group/wk-row flex h-7 w-full min-w-0 items-center gap-1 rounded-sm pr-1.5 hover:bg-accent/70",
            selected && "bg-accent",
          )}
        >
          <button
            type="button"
            aria-current={selected ? "true" : undefined}
            title={titleText}
            onClick={() => onOpenFile(file)}
            style={{ paddingLeft: `calc(var(--spacing) * ${treeMode ? depth * 3 + 5 : 2.5})` }}
            className="flex h-7 min-w-0 flex-1 items-center gap-1.5 text-left text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <FileIcon path={file.path} />
            {treeMode ? (
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  file.conflicted ? "text-destructive font-medium" : STATUS_TONE[file.status],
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
                    file.conflicted ? "text-destructive font-medium" : STATUS_TONE[file.status],
                    file.status === "D" && "line-through",
                  )}
                >
                  {name}
                </span>
                {dir && (
                  <span className="min-w-0 truncate text-[11px] text-muted-foreground">{dir}</span>
                )}
              </span>
            )}
            {file.binary && file.additions === 0 && file.deletions === 0 ? (
              <span className="shrink-0 text-[11px] text-muted-foreground">二进制</span>
            ) : (
              <DiffStat additions={file.additions} deletions={file.deletions} />
            )}
            <span
              className={cn(
                "w-3 shrink-0 text-right font-mono text-[11px]",
                file.conflicted ? "text-destructive font-semibold" : STATUS_TONE[file.status],
              )}
              title={file.conflicted ? "合并冲突" : STATUS_LABEL[file.status]}
            >
              {file.conflicted ? "!" : file.status}
              <span className="sr-only">
                {file.conflicted ? "合并冲突" : STATUS_LABEL[file.status]}
              </span>
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover/wk-row:opacity-100">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              disabled={busy}
              onClick={() => onPrimaryAction(file)}
              aria-label={`${primaryActionLabel} ${name}`}
              title={primaryActionLabel}
              className="size-5"
            >
              {actionIconEl}
            </Button>
            {onDiscardFile && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={busy}
                onClick={() => onDiscardFile(file)}
                aria-label={`丢弃 ${name} 的改动`}
                title="丢弃改动…"
                className="size-5 text-destructive hover:text-destructive"
              >
                <RotateCcw aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => onOpenFile(file)}>
          <Eye aria-hidden="true" />
          查看 Diff
        </ContextMenuItem>
        <ContextMenuItem disabled={busy} onSelect={() => onPrimaryAction(file)}>
          {actionIconEl}
          {primaryActionLabel}
        </ContextMenuItem>
        {onDiscardFile && (
          <ContextMenuItem
            disabled={busy}
            onSelect={() => onDiscardFile(file)}
            className="text-destructive focus:text-destructive"
          >
            <RotateCcw aria-hidden="true" />
            丢弃改动…
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => copyText(file.path)}>
          <Copy aria-hidden="true" />
          复制文件路径
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
