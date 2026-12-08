import type {
  GitActionMessageResult,
  GitBranchesInfo,
  GitRefEntry,
  GitRepoOverview,
} from "@sololab/desktop/api";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  ChevronRight,
  ChevronsUpDown,
  Copy,
  Folder,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  GitMerge,
  Globe,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { branchDisplayLabel, quickCreateBranchName } from "../../lib/coding/git-branch.ts";
import {
  type BranchTreeNode,
  buildBranchTree,
  collectBranchFolderIds,
} from "../../lib/coding/git-tree.ts";
import {
  gitCreateBranch,
  gitCreateWorktree,
  gitDeleteBranch,
  gitFetch,
  gitListBranches,
  gitMerge,
  gitOverview,
  gitPull,
  gitPush,
  gitRebase,
  gitRenameBranch,
  gitSwitchBranch,
  gitUpdateBranch,
  pickFolder,
} from "../../lib/desktop.ts";
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { CodingGitDialogs, type GitDialogState } from "./coding-git-dialogs.tsx";

function copyText(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

function errorMessageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** 从浅分支摘要降级构造 GitRepoOverview，确保仅 mock 了基础分支 API 的测试和旧环境仍可工作。 */
function buildFallbackOverview(info: GitBranchesInfo): GitRepoOverview {
  return {
    isGitRepo: info.isGitRepo,
    unborn: info.unborn,
    detached: info.detached,
    currentBranch: info.current,
    headSha: null,
    ...(info.detachedCommit ? { headShort: info.detachedCommit } : {}),
    localBranches: info.branches.map((branch) => ({
      fullRef: `refs/heads/${branch.name}`,
      name: branch.name,
      kind: "local",
      sha: "",
      ...(branch.current ? { current: true } : {}),
      ...(branch.upstream ? { upstream: branch.upstream } : {}),
      ...(branch.checkedOutElsewhere ? { checkedOutElsewhere: true } : {}),
      ...(branch.committerDate !== undefined ? { date: branch.committerDate } : {}),
    })),
    remoteBranches: info.remoteBranches.map((remote) => {
      const slash = remote.ref.indexOf("/");
      const remotePrefix = slash > 0 ? remote.ref.slice(0, slash) : undefined;
      return {
        fullRef: `refs/remotes/${remote.ref}`,
        name: remote.ref,
        kind: "remote",
        ...(remotePrefix ? { remote: remotePrefix } : {}),
        shortName: remote.name,
        sha: "",
        ...(remote.committerDate !== undefined ? { date: remote.committerDate } : {}),
      };
    }),
    tags: [],
    uncommittedCount: 0,
    remotes:
      info.remoteBranches.length > 0 || info.branches.some((b) => b.upstream) ? ["origin"] : [],
  };
}

/** 切分支或执行 Git 操作后，把跟工作区分支、改动、文件树及项目元信息有关的查询缓存一起失效刷新。 */
export async function invalidateProjectGitQueries(queryClient: QueryClient, project: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-branches", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-overview", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-log", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-commit-detail", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-uncommitted", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-file-diff", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "fs-git-status", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "fs-dir", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "fs-file", project] }),
    queryClient.invalidateQueries({ queryKey: ["agent", "project-git-meta"] }),
  ]);
}

/**
 * Git 分支操作面板，支持新聊天输入框上方（composer）与会话面板（panel）两种触发按钮样式。
 * 提供更新项目、提交、推送、新建分支/工作树，以及按本地与远程分组的可折叠分支树和分支操作子菜单。
 */
export function CodingBranchPicker({
  project,
  variant = "composer",
  open,
  onOpenChange,
  disabled,
  activeTurnRunning,
  onError,
  onOpenGitCommit,
  onOpenWorktreeProject,
}: {
  project: string;
  variant?: "composer" | "panel";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  activeTurnRunning?: boolean;
  onError?: (message: string | undefined) => void;
  onOpenGitCommit?: () => void;
  onOpenWorktreeProject?: (path: string) => void;
}) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dialogState, setDialogState] = useState<GitDialogState | null>(null);
  const [localOpen, setLocalOpen] = useState(true);
  const [remoteOpen, setRemoteOpen] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());

  // 从 Popover 打开弹窗时拦掉关闭回焦，免得把焦点抢离弹窗输入框。
  const openingDialogRef = useRef(false);
  const autoExpandedRef = useRef(new Set<string>());

  const branchesQuery = useQuery({
    queryKey: ["workspace", "git-branches", project],
    enabled: isDesktop && Boolean(project),
    retry: false,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    queryFn: () => gitListBranches(project),
  });

  const canQueryOverview =
    isDesktop &&
    Boolean(project) &&
    open &&
    Boolean(branchesQuery.data?.isGitRepo) &&
    typeof desktop().files?.gitOverview === "function";

  const overviewQuery = useQuery({
    queryKey: ["workspace", "git-overview", project],
    enabled: canQueryOverview,
    retry: false,
    queryFn: () => gitOverview(project),
  });

  const info: GitBranchesInfo | undefined = branchesQuery.data;
  const overview: GitRepoOverview | undefined = useMemo(() => {
    if (overviewQuery.data?.isGitRepo) return overviewQuery.data;
    if (info?.isGitRepo) return buildFallbackOverview(info);
    return undefined;
  }, [info, overviewQuery.data]);

  const displayBranch = info?.isGitRepo ? branchDisplayLabel(info) : null;
  const isPanel = variant === "panel";

  // 每次打开面板清空搜索词并刷新最新分支与仓库概览。
  useEffect(() => {
    if (!open) return;
    setQuery("");
    void branchesQuery.refetch();
    if (canQueryOverview) {
      void overviewQuery.refetch();
    }
  }, [open, canQueryOverview, branchesQuery.refetch, overviewQuery.refetch]);

  // Agent 执行完一轮后可能动过分支，同步刷新一次。
  const wasRunningRef = useRef(false);
  useEffect(() => {
    if (wasRunningRef.current && !activeTurnRunning) {
      void queryClient.invalidateQueries({ queryKey: ["workspace", "git-branches", project] });
      void queryClient.invalidateQueries({ queryKey: ["workspace", "git-overview", project] });
    }
    wasRunningRef.current = Boolean(activeTurnRunning);
  }, [activeTurnRunning, project, queryClient]);

  const searchLower = query.trim().toLowerCase();

  const filteredLocal = useMemo(() => {
    const list = overview?.localBranches ?? [];
    if (!searchLower) return list;
    return list.filter((entry) => entry.name.toLowerCase().includes(searchLower));
  }, [overview?.localBranches, searchLower]);

  const filteredRemote = useMemo(() => {
    const list = overview?.remoteBranches ?? [];
    if (!searchLower) return list;
    return list.filter(
      (entry) =>
        entry.name.toLowerCase().includes(searchLower) ||
        (entry.shortName?.toLowerCase().includes(searchLower) ?? false),
    );
  }, [overview?.remoteBranches, searchLower]);

  const localTree = useMemo(() => buildBranchTree(filteredLocal, "local"), [filteredLocal]);
  const remoteTree = useMemo(() => buildBranchTree(filteredRemote, "remote"), [filteredRemote]);

  // 初次加载自动展开 origin 文件夹以及当前带 `/` 分组的上级文件夹。
  useEffect(() => {
    if (!overview) return;
    const candidates: string[] = [];
    for (const node of remoteTree) {
      if (node.type === "folder") candidates.push(node.id);
    }
    if (overview.currentBranch) {
      const segments = overview.currentBranch.split("/").filter(Boolean);
      let acc = "local";
      for (let i = 0; i < segments.length - 1; i += 1) {
        acc = `${acc}/${segments[i]}`;
        candidates.push(acc);
      }
    }
    const toOpen = candidates.filter((id) => !autoExpandedRef.current.has(id));
    if (toOpen.length === 0) return;
    for (const id of toOpen) autoExpandedRef.current.add(id);
    setExpandedFolders((previous) => {
      const next = new Set(previous);
      for (const id of toOpen) next.add(id);
      return next;
    });
  }, [overview, remoteTree]);

  const searchExpanded = useMemo(() => {
    if (!searchLower) return null;
    return new Set([...collectBranchFolderIds(localTree), ...collectBranchFolderIds(remoteTree)]);
  }, [localTree, remoteTree, searchLower]);

  const isFolderExpanded = useCallback(
    (id: string) => (searchExpanded ? searchExpanded.has(id) : expandedFolders.has(id)),
    [expandedFolders, searchExpanded],
  );

  const toggleFolder = useCallback((id: string) => {
    setExpandedFolders((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const quickCreateName = useMemo(
    () => (info?.isGitRepo ? quickCreateBranchName(query, info) : undefined),
    [info, query],
  );

  const openDialogFromPopover = useCallback(
    (nextDialog: GitDialogState) => {
      openingDialogRef.current = true;
      setDialogState(nextDialog);
      onOpenChange(false);
    },
    [onOpenChange],
  );

  const runAction = useCallback(
    async <T extends GitActionMessageResult>(
      key: string,
      fn: () => Promise<T>,
      options?: {
        rethrow?: boolean;
        closePopover?: boolean;
        afterSuccess?: (res: T) => void;
      },
    ): Promise<T | undefined> => {
      if (!project || busyAction) return undefined;
      setBusyAction(key);
      onError?.(undefined);
      try {
        const res = await fn();
        await invalidateProjectGitQueries(queryClient, project);
        if (options?.closePopover) {
          onOpenChange(false);
        }
        options?.afterSuccess?.(res);
        if (res.conflicts) {
          toast.warning(res.message);
          onOpenGitCommit?.();
        } else if (res.message) {
          toast.success(res.message);
        }
        return res;
      } catch (err) {
        const message = errorMessageOf(err, t("git.error.actionFailed"));
        if (options?.rethrow) {
          throw err;
        }
        onError?.(message);
        toast.error(message);
        return undefined;
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, onError, onOpenChange, onOpenGitCommit, project, queryClient, t],
  );

  const handleSwitchBranch = useCallback(
    async (refEntry: GitRefEntry) => {
      if (!project || busyAction) return;
      if (refEntry.kind === "local" && refEntry.current) {
        onOpenChange(false);
        return;
      }
      setBusyAction("switch");
      onError?.(undefined);
      try {
        const result = await gitSwitchBranch(
          project,
          refEntry.kind === "remote"
            ? { kind: "remote", ref: refEntry.name }
            : { kind: "local", name: refEntry.name },
        );
        onOpenChange(false);
        await invalidateProjectGitQueries(queryClient, project);
        toast.success(t("git.switchedToBranch", { branch: result.branch }));
      } catch (err) {
        const msg = errorMessageOf(err, t("git.error.switchFailed"));
        onOpenChange(false);
        onError?.(msg);
        toast.error(msg);
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, onError, onOpenChange, project, queryClient, t],
  );

  if (!info?.isGitRepo || !displayBranch) return null;

  const busy = Boolean(busyAction);
  const currentEntry = overview?.localBranches.find((b) => b.current);
  const hasRemotes = (overview?.remotes?.length ?? 0) > 0;
  const hasUpstream = Boolean(currentEntry?.upstream);
  const ahead = currentEntry?.ahead ?? 0;
  const behind = currentEntry?.behind ?? 0;
  const uncommittedCount = overview?.uncommittedCount ?? 0;
  const hasMatches = filteredLocal.length > 0 || filteredRemote.length > 0;
  const canUpdateProject = hasRemotes && !busy;
  const canPushProject = hasRemotes && !info.detached && !info.unborn && !busy;
  const canOpenWorktree = Boolean(onOpenWorktreeProject);

  const handleUpdateProject = () => {
    if (!canUpdateProject) return;
    if (hasUpstream && !info.detached && !info.unborn) {
      void runAction("update-project", () => gitPull(project, {}), { closePopover: true });
    } else {
      void runAction("fetch", () => gitFetch(project, { prune: true }), { closePopover: true });
    }
  };

  const handleCommitOpen = () => {
    onOpenChange(false);
    onOpenGitCommit?.();
  };

  const handlePushProject = () => {
    if (!canPushProject) return;
    void runAction("push", () => gitPush(project, {}), { closePopover: true });
  };

  const buttonTitle = activeTurnRunning
    ? t("git.picker.runningDisabledTitle")
    : info.detached
      ? t("git.picker.detachedTitle", { branch: displayBranch })
      : t("git.picker.branchTitle", { branch: displayBranch });

  return (
    <>
      <Popover
        modal={false}
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen && (disabled || busy)) return;
          onOpenChange(nextOpen);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size={isPanel ? "default" : "sm"}
            className={
              isPanel
                ? "-mx-2 w-[calc(100%+1rem)] min-w-0 justify-start gap-3 px-2 font-normal"
                : "min-w-0 max-w-56"
            }
            disabled={disabled || busy}
            title={buttonTitle}
            aria-label={t("git.picker.triggerAria", { branch: displayBranch })}
          >
            {busy ? (
              <Loader2
                className={isPanel ? "animate-spin text-muted-foreground" : "animate-spin"}
                aria-hidden="true"
              />
            ) : (
              <GitBranch
                aria-hidden="true"
                className={isPanel ? "text-muted-foreground" : undefined}
              />
            )}
            {isPanel ? (
              <>
                <span className="min-w-0 flex-1 truncate text-left">{displayBranch}</span>
                <ChevronsUpDown
                  aria-hidden="true"
                  className="ml-auto size-3.5 shrink-0 text-muted-foreground/70"
                />
              </>
            ) : (
              <span className="truncate">{displayBranch}</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side={isPanel ? "bottom" : "top"}
          align="start"
          sideOffset={isPanel ? 4 : 6}
          aria-label={t("git.picker.popoverAria")}
          className="w-72 gap-0 overflow-hidden p-0"
          onPointerDownOutside={(event) => {
            const target = event.target;
            if (target instanceof Element && target.closest("[data-git-branch-submenu]")) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            const target = event.target;
            if (target instanceof Element && target.closest("[data-git-branch-submenu]")) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={(event) => {
            if (openingDialogRef.current) {
              openingDialogRef.current = false;
              event.preventDefault();
            }
          }}
        >
          {/* 顶部快捷操作区 */}
          <div className="flex flex-col p-1">
            <ActionMenuButton
              icon={<ArrowDownLeft aria-hidden="true" className="size-3.5 shrink-0" />}
              label={t("git.picker.updateProject")}
              disabled={!canUpdateProject}
              badge={
                behind > 0 ? (
                  <span className="text-[11px] font-medium text-amber-600 tabular-nums dark:text-amber-400">
                    ↓{behind}
                  </span>
                ) : undefined
              }
              title={
                hasRemotes
                  ? hasUpstream
                    ? t("git.picker.updateProjectPullTitle")
                    : t("git.picker.updateProjectFetchTitle")
                  : t("git.picker.noRemote")
              }
              onClick={handleUpdateProject}
            />
            <ActionMenuButton
              icon={<GitCommitHorizontal aria-hidden="true" className="size-3.5 shrink-0" />}
              label={t("git.picker.commit")}
              disabled={busy || !onOpenGitCommit}
              badge={
                uncommittedCount > 0 ? (
                  <span className="rounded-sm bg-amber-500/15 px-1 py-0.5 text-[10px] leading-none font-medium text-amber-700 tabular-nums dark:text-amber-300">
                    {uncommittedCount}
                  </span>
                ) : undefined
              }
              title={t("git.picker.commitTitle")}
              onClick={handleCommitOpen}
            />
            <ActionMenuButton
              icon={<ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />}
              label={t("git.picker.push")}
              disabled={!canPushProject}
              badge={
                ahead > 0 ? (
                  <span className="text-[11px] font-medium text-sky-600 tabular-nums dark:text-sky-400">
                    ↑{ahead}
                  </span>
                ) : undefined
              }
              title={
                !hasRemotes
                  ? t("git.picker.noRemote")
                  : info.detached
                    ? t("git.picker.pushDetachedTitle")
                    : info.unborn
                      ? t("git.picker.pushUnbornTitle")
                      : t("git.picker.pushTitle")
              }
              onClick={handlePushProject}
            />
          </div>

          <div className="border-t border-border p-1">
            <ActionMenuButton
              icon={<Plus aria-hidden="true" className="size-3.5 shrink-0" />}
              label={t("git.picker.newBranchEllipsis")}
              disabled={busy}
              onClick={() =>
                openDialogFromPopover({
                  kind: "create-branch",
                  ...(quickCreateName ? { prefillName: quickCreateName } : {}),
                })
              }
            />
            <ActionMenuButton
              icon={<GitFork aria-hidden="true" className="size-3.5 shrink-0" />}
              label={t("git.picker.newWorktreeEllipsis")}
              disabled={busy || info.unborn}
              title={
                info.unborn ? t("git.picker.worktreeUnbornTitle") : t("git.picker.worktreeTitle")
              }
              onClick={() => openDialogFromPopover({ kind: "create-worktree" })}
            />
          </div>

          <div className="border-t border-border px-1.5 py-1.5">
            <InputGroup className="h-7">
              <InputGroupAddon>
                <Search aria-hidden="true" className="size-3.5" />
              </InputGroupAddon>
              <InputGroupInput
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    if (query) {
                      event.stopPropagation();
                      setQuery("");
                    }
                  } else if (event.key === "Enter" && !hasMatches && quickCreateName) {
                    event.preventDefault();
                    openDialogFromPopover({
                      kind: "create-branch",
                      prefillName: quickCreateName,
                    });
                  }
                }}
                placeholder={t("git.picker.searchPlaceholder")}
                aria-label={t("git.picker.searchAria")}
                disabled={busy}
                className="text-xs"
              />
              {query && (
                <InputGroupAddon align="inline-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("git.picker.clearSearch")}
                    onClick={() => setQuery("")}
                    className="size-5"
                  >
                    <X aria-hidden="true" className="size-3" />
                  </Button>
                </InputGroupAddon>
              )}
            </InputGroup>
          </div>

          {/* 本地与远程分支树 */}
          <div className="max-h-72 overflow-auto overscroll-contain border-t border-border px-1 py-1">
            {info.detached && (
              <div className="px-2 py-1 text-[11px] text-muted-foreground">
                {t("git.picker.detachedBanner", { sha: info.detachedCommit ?? "HEAD" })}
              </div>
            )}

            {!hasMatches ? (
              <div className="px-2 py-3 text-center text-xs text-muted-foreground">
                {t("git.picker.noMatches")}
              </div>
            ) : (
              <>
                {filteredLocal.length > 0 && (
                  <BranchGroupSection
                    label={t("git.branches.local")}
                    open={searchLower ? true : localOpen}
                    onOpenChange={setLocalOpen}
                  >
                    <PickerBranchTreeNodes
                      nodes={localTree}
                      depth={0}
                      isFolderExpanded={isFolderExpanded}
                      onToggleFolder={toggleFolder}
                      busy={busy}
                      hasRemotes={hasRemotes}
                      isUnborn={info.unborn}
                      isDetached={info.detached}
                      onSwitchBranch={(entry) => void handleSwitchBranch(entry)}
                      onUpdateBranch={(entry) =>
                        void runAction(
                          "update-branch",
                          () => gitUpdateBranch(project, { name: entry.name }),
                          { closePopover: true },
                        )
                      }
                      onPushBranch={(entry) =>
                        void runAction("push", () => gitPush(project, { branch: entry.name }), {
                          closePopover: true,
                        })
                      }
                      onCreateBranchFrom={(entry) =>
                        openDialogFromPopover({
                          kind: "create-branch",
                          defaultStartPoint: entry.fullRef,
                          startPointLabel: entry.name,
                        })
                      }
                      onMergeBranch={(entry) =>
                        openDialogFromPopover({
                          kind: "merge-branch",
                          refName: entry.kind === "remote" ? entry.fullRef : entry.name,
                          displayName: entry.name,
                        })
                      }
                      onRebaseBranch={(entry) => {
                        const onto = entry.kind === "remote" ? entry.fullRef : entry.name;
                        openDialogFromPopover({
                          kind: "confirm-action",
                          title: t("git.dialog.rebase.title"),
                          description: t("git.dialog.rebase.description", {
                            current: overview?.currentBranch ?? "HEAD",
                            target: entry.name,
                          }),
                          confirmLabel: t("git.dialog.rebase.confirm"),
                          onConfirm: async () => {
                            await runAction("rebase", () => gitRebase(project, { onto }), {
                              rethrow: true,
                            });
                          },
                        });
                      }}
                      onRenameBranch={(entry) =>
                        openDialogFromPopover({
                          kind: "rename-branch",
                          branchName: entry.name,
                        })
                      }
                      onDeleteBranch={(entry) =>
                        openDialogFromPopover({
                          kind: "delete-branch",
                          branchKind: entry.kind === "remote" ? "remote" : "local",
                          branchName: entry.name,
                          upstream: entry.upstream,
                          upstreamGone: entry.upstreamGone,
                        })
                      }
                    />
                  </BranchGroupSection>
                )}

                {filteredRemote.length > 0 && (
                  <BranchGroupSection
                    label={t("git.branches.remote")}
                    open={searchLower ? true : remoteOpen}
                    onOpenChange={setRemoteOpen}
                  >
                    <PickerBranchTreeNodes
                      nodes={remoteTree}
                      depth={0}
                      isFolderExpanded={isFolderExpanded}
                      onToggleFolder={toggleFolder}
                      busy={busy}
                      hasRemotes={hasRemotes}
                      isUnborn={info.unborn}
                      isDetached={info.detached}
                      onSwitchBranch={(entry) => void handleSwitchBranch(entry)}
                      onCreateBranchFrom={(entry) =>
                        openDialogFromPopover({
                          kind: "create-branch",
                          defaultStartPoint: entry.fullRef,
                          startPointLabel: entry.name,
                        })
                      }
                      onMergeBranch={(entry) =>
                        openDialogFromPopover({
                          kind: "merge-branch",
                          refName: entry.fullRef,
                          displayName: entry.name,
                        })
                      }
                      onRebaseBranch={(entry) =>
                        openDialogFromPopover({
                          kind: "confirm-action",
                          title: t("git.dialog.rebase.title"),
                          description: t("git.dialog.rebase.description", {
                            current: overview?.currentBranch ?? "HEAD",
                            target: entry.name,
                          }),
                          confirmLabel: t("git.dialog.rebase.confirm"),
                          onConfirm: async () => {
                            await runAction(
                              "rebase",
                              () => gitRebase(project, { onto: entry.fullRef }),
                              { rethrow: true },
                            );
                          },
                        })
                      }
                      onDeleteBranch={(entry) =>
                        openDialogFromPopover({
                          kind: "delete-branch",
                          branchKind: "remote",
                          branchName: entry.name,
                        })
                      }
                    />
                  </BranchGroupSection>
                )}
              </>
            )}
          </div>
        </PopoverContent>
      </Popover>

      <CodingGitDialogs
        state={dialogState}
        overview={overview}
        projectPath={project}
        canOpenWorktree={canOpenWorktree}
        onPickWorktreeParentDir={() => pickFolder(t("git.pickWorktreeParentTitle"))}
        onClose={() => setDialogState(null)}
        onCreateBranch={async (input) => {
          await runAction(
            "create-branch",
            async () => {
              const created = await gitCreateBranch(project, input);
              return {
                message: input.checkout
                  ? t("git.createdAndSwitched", { branch: created.branch })
                  : t("git.createdBranch", { branch: created.branch }),
                branch: created.branch,
              };
            },
            { rethrow: true },
          );
        }}
        onCreateWorktree={async (input) => {
          await runAction(
            "create-worktree",
            () =>
              gitCreateWorktree(project, {
                path: input.path,
                branch: input.branch,
                createBranch: input.createBranch,
                ...(input.startPoint ? { startPoint: input.startPoint } : {}),
              }),
            {
              rethrow: true,
              afterSuccess: (res) => {
                if (input.openAfterCreate && res.path) {
                  onOpenWorktreeProject?.(res.path);
                }
              },
            },
          );
        }}
        onRenameBranch={async (input) => {
          await runAction("rename-branch", () => gitRenameBranch(project, input), {
            rethrow: true,
          });
        }}
        onDeleteBranch={async (input) => {
          await runAction("delete-branch", () => gitDeleteBranch(project, input), {
            rethrow: true,
          });
        }}
        onCreateTag={async () => {}}
        onDeleteTag={async () => {}}
        onSaveStash={async () => {}}
        onBranchFromStash={async () => {}}
        onResetCommit={async () => {}}
        onMergeBranch={async (input) => {
          await runAction("merge", () => gitMerge(project, input), { rethrow: true });
        }}
      />
    </>
  );
}

function ActionMenuButton({
  icon,
  label,
  badge,
  disabled,
  title,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  badge?: React.ReactNode;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className="flex h-7 w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-xs text-foreground outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-45"
    >
      <span className="text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge}
    </button>
  );
}

function BranchGroupSection({
  label,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="mt-0.5 flex flex-col">
      <CollapsibleTrigger className="group/picker-sec flex h-7 w-full items-center gap-1 rounded-sm px-1.5 text-xs font-medium text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent">
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 shrink-0 transition-transform group-data-[state=open]/picker-sec:rotate-90"
        />
        <span className="truncate">{label}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function PickerBranchTreeNodes({
  nodes,
  depth,
  isFolderExpanded,
  onToggleFolder,
  busy,
  hasRemotes,
  isUnborn,
  isDetached,
  onSwitchBranch,
  onUpdateBranch,
  onPushBranch,
  onCreateBranchFrom,
  onMergeBranch,
  onRebaseBranch,
  onRenameBranch,
  onDeleteBranch,
}: {
  nodes: readonly BranchTreeNode[];
  depth: number;
  isFolderExpanded: (id: string) => boolean;
  onToggleFolder: (id: string) => void;
  busy: boolean;
  hasRemotes: boolean;
  isUnborn: boolean;
  isDetached: boolean;
  onSwitchBranch: (entry: GitRefEntry) => void;
  onUpdateBranch?: (entry: GitRefEntry) => void;
  onPushBranch?: (entry: GitRefEntry) => void;
  onCreateBranchFrom: (entry: GitRefEntry) => void;
  onMergeBranch: (entry: GitRefEntry) => void;
  onRebaseBranch: (entry: GitRefEntry) => void;
  onRenameBranch?: (entry: GitRefEntry) => void;
  onDeleteBranch: (entry: GitRefEntry) => void;
}) {
  const { t } = useT();
  return (
    <ul className={cn("flex flex-col", depth > 0 && "ml-3 border-l border-border/60 pl-1")}>
      {nodes.map((node) => {
        if (node.type === "folder") {
          const expanded = isFolderExpanded(node.id);
          return (
            <li key={node.id}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => onToggleFolder(node.id)}
                className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent"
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
                <span className="min-w-0 flex-1 truncate">{node.name}</span>
              </button>
              {expanded && (
                <PickerBranchTreeNodes
                  nodes={node.children}
                  depth={depth + 1}
                  isFolderExpanded={isFolderExpanded}
                  onToggleFolder={onToggleFolder}
                  busy={busy}
                  hasRemotes={hasRemotes}
                  isUnborn={isUnborn}
                  isDetached={isDetached}
                  onSwitchBranch={onSwitchBranch}
                  onUpdateBranch={onUpdateBranch}
                  onPushBranch={onPushBranch}
                  onCreateBranchFrom={onCreateBranchFrom}
                  onMergeBranch={onMergeBranch}
                  onRebaseBranch={onRebaseBranch}
                  onRenameBranch={onRenameBranch}
                  onDeleteBranch={onDeleteBranch}
                />
              )}
            </li>
          );
        }

        const { refEntry } = node;
        const isCurrent = Boolean(refEntry.current);
        const isLocal = refEntry.kind === "local";
        const isRemote = refEntry.kind === "remote";
        const ahead = refEntry.ahead ?? 0;
        const behind = refEntry.behind ?? 0;

        return (
          <li key={node.id}>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={busy}
                  title={
                    refEntry.checkedOutElsewhere
                      ? t("git.picker.checkedOutElsewhereTitle", { name: refEntry.name })
                      : refEntry.upstream
                        ? `${refEntry.name} → ${refEntry.upstream}`
                        : refEntry.name
                  }
                  className={cn(
                    "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-1 pl-2 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent data-[state=open]:bg-accent",
                    isCurrent && "font-medium text-foreground",
                  )}
                >
                  {isRemote ? (
                    <Globe aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <GitBranch
                      aria-hidden="true"
                      className={cn(
                        "size-3.5 shrink-0",
                        isCurrent ? "text-green-600 dark:text-green-400" : "text-muted-foreground",
                      )}
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate">{node.name}</span>
                  {isLocal && refEntry.upstream && (
                    <span className="max-w-20 shrink-0 truncate text-[11px] font-normal text-muted-foreground">
                      {refEntry.upstream}
                    </span>
                  )}
                  {isLocal && ahead > 0 && (
                    <span className="shrink-0 text-[10px] font-normal text-sky-600 tabular-nums dark:text-sky-400">
                      ↑{ahead}
                    </span>
                  )}
                  {isLocal && behind > 0 && (
                    <span className="shrink-0 text-[10px] font-normal text-amber-600 tabular-nums dark:text-amber-400">
                      ↓{behind}
                    </span>
                  )}
                  {refEntry.checkedOutElsewhere && (
                    <span className="shrink-0 text-[10px] font-normal text-muted-foreground">
                      {t("git.picker.worktreeBadge")}
                    </span>
                  )}
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3 shrink-0 text-muted-foreground/70"
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="right"
                align="start"
                sideOffset={6}
                collisionPadding={8}
                data-git-branch-submenu=""
                className="w-52"
              >
                {!isCurrent && (
                  <DropdownMenuItem
                    disabled={busy || Boolean(refEntry.checkedOutElsewhere)}
                    onSelect={() => onSwitchBranch(refEntry)}
                  >
                    <GitBranch aria-hidden="true" />
                    {isRemote
                      ? t("git.branches.checkoutTrackRemote")
                      : t("git.branches.switchToBranch")}
                  </DropdownMenuItem>
                )}

                {isLocal && onUpdateBranch && hasRemotes && !isUnborn && (
                  <DropdownMenuItem disabled={busy} onSelect={() => onUpdateBranch(refEntry)}>
                    <ArrowDownToLine aria-hidden="true" />
                    {t("git.branches.updateBranch")}
                  </DropdownMenuItem>
                )}

                {isLocal && onPushBranch && hasRemotes && !isUnborn && (
                  <DropdownMenuItem disabled={busy} onSelect={() => onPushBranch(refEntry)}>
                    <ArrowUpFromLine aria-hidden="true" />
                    {t("git.branches.pushToRemote")}
                  </DropdownMenuItem>
                )}

                {!isUnborn && (
                  <>
                    {(!isCurrent || (isLocal && hasRemotes)) && <DropdownMenuSeparator />}
                    <DropdownMenuItem disabled={busy} onSelect={() => onCreateBranchFrom(refEntry)}>
                      <Plus aria-hidden="true" />
                      {isRemote
                        ? t("git.picker.newLocalFromBranch")
                        : t("git.branches.newBranchFromBranch")}
                    </DropdownMenuItem>
                  </>
                )}

                {!isCurrent && !isUnborn && (
                  <DropdownMenuItem disabled={busy} onSelect={() => onMergeBranch(refEntry)}>
                    <GitMerge aria-hidden="true" />
                    {t("git.branches.mergeIntoCurrent")}
                  </DropdownMenuItem>
                )}

                {!isCurrent && !isUnborn && !isDetached && (
                  <DropdownMenuItem disabled={busy} onSelect={() => onRebaseBranch(refEntry)}>
                    <GitBranch aria-hidden="true" />
                    {t("git.branches.rebaseCurrentOnto")}
                  </DropdownMenuItem>
                )}

                {isLocal && (onRenameBranch || !isCurrent) && <DropdownMenuSeparator />}

                {isLocal && onRenameBranch && (
                  <DropdownMenuItem
                    disabled={busy || isUnborn}
                    onSelect={() => onRenameBranch(refEntry)}
                  >
                    <Pencil aria-hidden="true" />
                    {t("git.branches.renameBranch")}
                  </DropdownMenuItem>
                )}

                {isLocal && (
                  <DropdownMenuItem
                    disabled={busy || isCurrent || Boolean(refEntry.checkedOutElsewhere)}
                    variant="destructive"
                    onSelect={() => onDeleteBranch(refEntry)}
                  >
                    <Trash2 aria-hidden="true" />
                    {t("git.branches.deleteBranch")}
                  </DropdownMenuItem>
                )}

                {isRemote && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={busy}
                      variant="destructive"
                      onSelect={() => onDeleteBranch(refEntry)}
                    >
                      <Trash2 aria-hidden="true" />
                      {t("git.branches.deleteRemoteBranch")}
                    </DropdownMenuItem>
                  </>
                )}

                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => copyText(refEntry.name)}>
                  <Copy aria-hidden="true" />
                  {t("git.branches.copyBranchName")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        );
      })}
    </ul>
  );
}
