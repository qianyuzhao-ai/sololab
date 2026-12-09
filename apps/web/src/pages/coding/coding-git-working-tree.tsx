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
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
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

const STATUS_LABEL_KEY: Record<GitChangedFileStatus, MessageKey> = {
  A: "git.status.A",
  U: "git.status.U",
  M: "git.status.M",
  R: "git.status.R",
  C: "git.status.C",
  T: "git.status.T",
  D: "git.status.D",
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
  const { t } = useT();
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
      setFormError(t("git.working.conflictsBeforeCommit"));
      return;
    }
    if (!commitMessage.trim()) {
      setFormError(t("git.working.enterMessage"));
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
          filesOpen && "border-b border-border/60",
        )}
      >
        {onFilesOpenChange ? (
          <button
            type="button"
            aria-expanded={filesOpen}
            aria-label={filesOpen ? t("git.working.collapseFiles") : t("git.working.expandFiles")}
            title={filesOpen ? t("git.working.collapseFiles") : t("git.working.expandFiles")}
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
              {conflictFiles.length > 0
                ? t("git.working.conflictPrefix", { count: conflictFiles.length })
                : ""}
              {t("git.working.countsSummary", {
                staged: stagedFiles.length,
                unstaged: unstagedFiles.length,
              })}
            </span>
          </button>
        ) : (
          <span className="min-w-0 truncate text-xs font-medium text-foreground tabular-nums">
            {conflictFiles.length > 0
              ? t("git.working.conflictPrefix", { count: conflictFiles.length })
              : ""}
            {t("git.working.countsSummary", {
              staged: stagedFiles.length,
              unstaged: unstagedFiles.length,
            })}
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
                aria-label={t("git.working.stageAll")}
                title={t("git.working.stageAll")}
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
                aria-label={t("git.working.unstageAll")}
                title={t("git.working.unstageAll")}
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
                aria-label={t("git.branches.stashChangesAria")}
                title={t("git.working.stashChangesTitle")}
              >
                <Archive aria-hidden="true" />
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

      {filesOpen && (
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain py-1">
          {loading && files.length === 0 ? (
            <p
              role="status"
              className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground"
            >
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              {t("git.working.loading")}
            </p>
          ) : error ? (
            <p role="alert" className="px-3 py-3 text-xs text-destructive">
              {error}
            </p>
          ) : files.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted-foreground">{t("git.working.clean")}</p>
          ) : (
            <div className="flex flex-col gap-1">
              {conflictFiles.length > 0 && (
                <WorkingSection
                  title={t("git.working.sectionConflicts")}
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
                  primaryActionLabel={t("git.working.markResolved")}
                  primaryIcon="resolve"
                  onDiscardFile={(file) => onDiscardFiles([file.path])}
                />
              )}

              {stagedFiles.length > 0 && (
                <WorkingSection
                  title={t("git.working.sectionStaged")}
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
                      aria-label={t("git.working.unstageAllAria")}
                      title={t("git.working.unstageAll")}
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
                  primaryActionLabel={t("git.working.unstage")}
                  primaryIcon="unstage"
                />
              )}

              {unstagedFiles.length > 0 && (
                <WorkingSection
                  title={t("git.working.sectionUnstaged")}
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
                        aria-label={t("git.working.stageAllUnstagedAria")}
                        title={t("git.working.stageAll")}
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
                        aria-label={t("git.working.discardAllAria")}
                        title={t("git.working.discardAllTitle")}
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
                  primaryActionLabel={t("git.working.stage")}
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
          aria-label={infoOpen ? t("git.working.collapseForm") : t("git.working.expandForm")}
          title={infoOpen ? t("git.working.collapseForm") : t("git.working.expandForm")}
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
            {t("git.working.commitMessageHeading")}
          </span>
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
            placeholder={t("git.working.commitMessagePlaceholder")}
            aria-label={t("git.working.commitMessageHeading")}
            rows={3}
            disabled={busy}
            className="min-h-16 flex-1 resize-none rounded-lg border-border/80 bg-surface-elevated/60 text-xs focus-visible:bg-background md:text-xs"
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
                title={t("git.working.amendTitle")}
              >
                {t("git.working.amendLabel")}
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
                  title={t("git.working.commitAndPushTitle")}
                  className="h-7 rounded-md border-border/75 bg-surface-elevated/55 text-xs hover:bg-surface-elevated"
                >
                  {t("git.working.commitAndPush")}
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                disabled={!canSubmit}
                className="h-7 rounded-md text-xs"
                title={
                  needsAutoStageAll
                    ? t("git.working.autoStageTitle")
                    : t("git.working.commitStagedTitle")
                }
              >
                {busyAction === "commit" ? (
                  <>
                    <LoaderCircle aria-hidden="true" className="animate-spin" />
                    <span>{t("git.working.committing")}</span>
                  </>
                ) : amend ? (
                  <span>{t("git.working.amendSubmit")}</span>
                ) : canCommitWithoutStageAll ? (
                  <span>{t("git.working.commitCount", { count: stagedFiles.length })}</span>
                ) : (
                  <span>{t("git.working.stageAllAndCommit")}</span>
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

        <ResizableHandle aria-label={t("git.working.resizeAria")} className="hover:bg-ring" />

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
  const { t } = useT();
  const { name, dir } = splitPath(file.path);
  const statusLabel = t(STATUS_LABEL_KEY[file.status]);
  const titleText = file.oldPath
    ? `${file.oldPath} → ${file.path} (${statusLabel})`
    : `${file.path} (${statusLabel})`;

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
            "group/wk-row mx-1 flex h-7 min-w-0 items-center gap-1 rounded-md pr-1.5 transition-colors hover:bg-accent/60",
            selected && "bg-muted/85 dark:bg-surface-elevated",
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
              <span className="shrink-0 text-[11px] text-muted-foreground">
                {t("git.status.binary")}
              </span>
            ) : (
              <DiffStat additions={file.additions} deletions={file.deletions} />
            )}
            <span
              className={cn(
                "w-3 shrink-0 text-right font-mono text-[11px]",
                file.conflicted ? "text-destructive font-semibold" : STATUS_TONE[file.status],
              )}
              title={file.conflicted ? t("git.status.conflict") : statusLabel}
            >
              {file.conflicted ? "!" : file.status}
              <span className="sr-only">
                {file.conflicted ? t("git.status.conflict") : statusLabel}
              </span>
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within/wk-row:opacity-100 group-hover/wk-row:opacity-100">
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
                aria-label={t("git.working.discardFileAria", { name })}
                title={t("git.working.discardEllipsis")}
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
          {t("git.working.viewDiff")}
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
            {t("git.working.discardEllipsis")}
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => copyText(file.path)}>
          <Copy aria-hidden="true" />
          {t("git.working.copyFilePath")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
