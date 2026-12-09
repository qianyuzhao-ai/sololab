import type {
  GitActionMessageResult,
  GitChangedFile,
  GitCommitDetail,
  GitLogCommit,
  GitRefEntry,
  GitRepoOverview,
  GitStashEntry,
} from "@sololab/desktop/api";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  GitBranch,
  LoaderCircle,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RefreshCw,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DEFAULT_DIFF_VIEW, type DiffViewOptions } from "../../components/diff-view.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "../../components/ui/dropdown-menu.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { UNCOMMITTED_COMMIT_SHA } from "../../lib/coding/git-graph.ts";
import {
  gitCommit,
  gitCommitAction,
  gitCommitDetail,
  gitCreateBranch,
  gitDeleteBranch,
  gitDiscard,
  gitFetch,
  gitLog,
  gitMerge,
  gitOperation,
  gitOverview,
  gitPull,
  gitPush,
  gitRebase,
  gitRenameBranch,
  gitStage,
  gitStashAction,
  gitSwitchBranch,
  gitTagAction,
  gitUncommittedFiles,
  gitUnstage,
  gitUpdateBranch,
  onWorkspaceFilesChanged,
  unwatchWorkspaceFiles,
  watchWorkspaceFiles,
} from "../../lib/desktop.ts";
import { useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { invalidateProjectGitQueries } from "./coding-branch-picker.tsx";
import { CodingGitBranches, type GitBranchNavigationActions } from "./coding-git-branches.tsx";
import { CodingGitDetail, type GitDetailActions } from "./coding-git-detail.tsx";
import { CodingGitDialogs, type GitDialogState } from "./coding-git-dialogs.tsx";
import { CodingGitFileDiff } from "./coding-git-file-diff.tsx";
import { CodingGitGraph, type GitGraphActions } from "./coding-git-graph.tsx";
import { CodingGitToolbar } from "./coding-git-toolbar.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const LOG_PAGE_SIZE = 150;
const SEARCH_DEBOUNCE_MS = 220;
const WATCH_REFRESH_DELAY_MS = 400;
const PREFS_KEY = "sololab.coding.git-panel";

type GitPanelPrefs = DiffViewOptions & {
  branchesOpen: boolean;
  detailOpen: boolean;
  detailFilesOpen: boolean;
  detailInfoOpen: boolean;
  fileTreeMode: boolean;
  ignoreWhitespace: boolean;
};

const DEFAULT_PREFS: GitPanelPrefs = {
  ...DEFAULT_DIFF_VIEW,
  branchesOpen: true,
  detailOpen: true,
  detailFilesOpen: true,
  detailInfoOpen: true,
  fileTreeMode: true,
  ignoreWhitespace: false,
};

function readPrefs(): GitPanelPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return DEFAULT_PREFS;
    const prefs = { ...DEFAULT_PREFS };
    for (const key of Object.keys(DEFAULT_PREFS) as (keyof GitPanelPrefs)[]) {
      if (typeof saved[key] === typeof DEFAULT_PREFS[key]) {
        Object.assign(prefs, { [key]: saved[key] });
      }
    }
    return prefs;
  } catch {
    return DEFAULT_PREFS;
  }
}

type LayoutMode = "wide" | "medium" | "narrow";

function resolveLayoutMode(width: number): LayoutMode {
  if (width === 0 || width >= 820) return "wide";
  if (width >= 540) return "medium";
  return "narrow";
}

type ActiveDiffState = {
  file: GitChangedFile;
  scope: "all" | "staged" | "unstaged";
};

function errorMessageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Coding 右侧完整可视化 Git 操作台：远端同步、分支/标签/储藏管理、DAG 提交图、暂存提交与单文件 Diff。 */
export function CodingGitPanel({
  project,
  refreshNonce = 0,
  initialView = "history",
  showHeader = true,
  headerTabs,
  ...controls
}: {
  project?: string;
  refreshNonce?: number;
  initialView?: "uncommitted" | "history";
  showHeader?: boolean;
  headerTabs?: ReactNode;
} & CodingPanelControls) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [prefs, setPrefs] = useState(readPrefs);
  const setPref = useCallback(<K extends keyof GitPanelPrefs>(key: K, value: GitPanelPrefs[K]) => {
    setPrefs((previous) => ({ ...previous, [key]: value }));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // 存储不可用时只在本次会话生效。
    }
  }, [prefs]);

  const [selectedRef, setSelectedRef] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedSha, setSelectedSha] = useState<string | null>(null);
  const [activeDiff, setActiveDiff] = useState<ActiveDiffState | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>();
  const [dialogState, setDialogState] = useState<GitDialogState | null>(null);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("wide");
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // 根据面板自身宽度切换三栏 / 两栏+抽屉 / 上下+抽屉布局。
  useEffect(() => {
    const element = bodyRef.current;
    if (!element || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      if (width > 0) {
        setLayoutMode(resolveLayoutMode(width));
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const gitEnabled = isDesktop && Boolean(project);

  const overviewQuery = useQuery({
    queryKey: ["workspace", "git-overview", project],
    enabled: gitEnabled,
    retry: false,
    queryFn: () => gitOverview(project as string),
  });

  const overview = overviewQuery.data;
  const isGitRepo = Boolean(overview?.isGitRepo);

  const logQuery = useInfiniteQuery({
    queryKey: ["workspace", "git-log", project, selectedRef, debouncedSearch],
    enabled: gitEnabled && isGitRepo,
    retry: false,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      gitLog(project as string, {
        ref: selectedRef,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        limit: LOG_PAGE_SIZE,
        skip: pageParam,
      }),
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage.hasMore) return undefined;
      return allPages.reduce((sum, page) => sum + page.commits.length, 0);
    },
  });

  const commits = useMemo(() => {
    const pages = logQuery.data?.pages ?? [];
    const seen = new Set<string>();
    const list: GitLogCommit[] = [];
    for (const page of pages) {
      for (const commit of page.commits) {
        if (seen.has(commit.sha)) continue;
        seen.add(commit.sha);
        list.push(commit);
      }
    }
    return list;
  }, [logQuery.data?.pages]);

  const hasMoreCommits = Boolean(logQuery.hasNextPage);

  // 切换项目时清空上次选中状态；通过命令重新聚焦时按需定位未提交改动或刷新。
  const prevProjectRef = useRef(project);
  useEffect(() => {
    if (prevProjectRef.current === project) return;
    prevProjectRef.current = project;
    setSelectedRef("all");
    setSearch("");
    setDebouncedSearch("");
    setSelectedSha(null);
    setActiveDiff(null);
    setDrawerOpen(false);
    setActionError(undefined);
    setDialogState(null);
  }, [project]);

  const prevRefreshRef = useRef(refreshNonce);
  useEffect(() => {
    if (prevRefreshRef.current === refreshNonce) return;
    prevRefreshRef.current = refreshNonce;
    if (!gitEnabled) return;
    void invalidateProjectGitQueries(queryClient, project as string);
    if (initialView === "uncommitted") {
      setSelectedRef("all");
      setSearch("");
      setActiveDiff(null);
      setSelectedSha(null);
    }
  }, [gitEnabled, initialView, project, queryClient, refreshNonce]);

  // 初次加载或筛选变更且当前没选中任何行时，自动选中最合理的第一条（未提交节点或最新提交）。
  useEffect(() => {
    if (!isGitRepo || selectedSha !== null) return;
    if (
      initialView === "uncommitted" &&
      (overview?.uncommittedCount ?? 0) > 0 &&
      !debouncedSearch
    ) {
      setSelectedSha(UNCOMMITTED_COMMIT_SHA);
      return;
    }
    if (commits[0]) {
      setSelectedSha(commits[0].sha);
      return;
    }
    if ((overview?.uncommittedCount ?? 0) > 0 && !debouncedSearch) {
      setSelectedSha(UNCOMMITTED_COMMIT_SHA);
    }
  }, [commits, debouncedSearch, initialView, isGitRepo, overview?.uncommittedCount, selectedSha]);

  const commitDetailQuery = useQuery({
    queryKey: ["workspace", "git-commit-detail", project, selectedSha],
    enabled:
      gitEnabled && isGitRepo && Boolean(selectedSha) && selectedSha !== UNCOMMITTED_COMMIT_SHA,
    retry: false,
    queryFn: () => gitCommitDetail(project as string, selectedSha as string),
  });

  const uncommittedFilesQuery = useQuery({
    queryKey: ["workspace", "git-uncommitted", project],
    enabled:
      gitEnabled &&
      isGitRepo &&
      (selectedSha === UNCOMMITTED_COMMIT_SHA || Boolean(overview?.uncommittedCount)),
    retry: false,
    queryFn: () => gitUncommittedFiles(project as string),
  });

  // 监听项目目录改动：工作区文件修改、分支/引用/合并状态/储藏变动后自动刷新 Git 状态。
  useEffect(() => {
    if (!isDesktop || !project) return;
    const watchId = `git-panel-${crypto.randomUUID()}`;
    let refChanged = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const flush = () => {
      timer = undefined;
      void queryClient.invalidateQueries({ queryKey: ["workspace", "git-overview", project] });
      void queryClient.invalidateQueries({ queryKey: ["workspace", "git-uncommitted", project] });
      void queryClient.invalidateQueries({ queryKey: ["workspace", "git-file-diff", project] });
      if (refChanged) {
        refChanged = false;
        void queryClient.invalidateQueries({ queryKey: ["workspace", "git-log", project] });
        void queryClient.invalidateQueries({
          queryKey: ["workspace", "git-commit-detail", project],
        });
        void queryClient.invalidateQueries({ queryKey: ["workspace", "git-branches", project] });
      }
    };

    const off = onWorkspaceFilesChanged((event) => {
      if (event.watchId !== watchId) return;
      for (const changedPath of event.changedPaths) {
        const normalized = changedPath.replaceAll("\\", "/");
        if (
          normalized.endsWith("/.git/HEAD") ||
          normalized.includes("/.git/refs/") ||
          normalized.endsWith("/.git/packed-refs") ||
          normalized.endsWith("/.git/index") ||
          normalized.endsWith("/.git/MERGE_HEAD") ||
          normalized.endsWith("/.git/REBASE_HEAD") ||
          normalized.includes("/.git/rebase-") ||
          normalized.endsWith("/.git/CHERRY_PICK_HEAD") ||
          normalized.endsWith("/.git/REVERT_HEAD") ||
          normalized.includes("/.git/logs/refs/stash")
        ) {
          refChanged = true;
        }
      }
      timer ??= setTimeout(flush, WATCH_REFRESH_DELAY_MS);
    });

    watchWorkspaceFiles(watchId, project).catch(() => {});
    return () => {
      off();
      if (timer) clearTimeout(timer);
      unwatchWorkspaceFiles(watchId).catch(() => {});
    };
  }, [project, queryClient]);

  const runGitMutation = useCallback(
    async <T extends GitActionMessageResult>(
      actionKey: string,
      fn: () => Promise<T>,
      options?: {
        rethrow?: boolean;
        silentSuccess?: boolean;
        afterSuccess?: (res: T) => void;
      },
    ): Promise<T | undefined> => {
      if (!project || busyAction) return undefined;
      setBusyAction(actionKey);
      setActionError(undefined);
      try {
        const result = await fn();
        await invalidateProjectGitQueries(queryClient, project);
        options?.afterSuccess?.(result);
        if (result.conflicts) {
          toast.warning(result.message);
          setActiveDiff(null);
          setSelectedSha(UNCOMMITTED_COMMIT_SHA);
          setPref("detailOpen", true);
        } else if (!options?.silentSuccess && result.message) {
          toast.success(result.message);
        }
        return result;
      } catch (err) {
        const message = errorMessageOf(err, t("git.error.actionFailedLater"));
        if (options?.rethrow) {
          throw err;
        }
        setActionError(message);
        toast.error(message);
        return undefined;
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, project, queryClient, setPref, t],
  );

  const handleRefreshAll = useCallback(() => {
    if (!project) return;
    setActionError(undefined);
    void invalidateProjectGitQueries(queryClient, project);
  }, [project, queryClient]);

  const handleSelectRef = useCallback((ref: string) => {
    setSelectedRef(ref);
    setSelectedSha(null);
    setActiveDiff(null);
    setDrawerOpen(false);
  }, []);

  const handleSelectCommit = useCallback((sha: string) => {
    setSelectedSha(sha);
    setActiveDiff(null);
  }, []);

  const handleOpenUncommitted = useCallback(() => {
    setSelectedRef("all");
    setSearch("");
    setActiveDiff(null);
    setSelectedSha(UNCOMMITTED_COMMIT_SHA);
    setPref("detailOpen", true);
  }, [setPref]);

  const handleOpenFile = useCallback(
    (file: GitChangedFile, scope: "all" | "staged" | "unstaged" = "all") => {
      setActiveDiff({ file, scope });
    },
    [],
  );

  const handleSwitchBranch = useCallback(
    async (refEntry: GitRefEntry) => {
      if (!project || busyAction) return;
      setBusyAction("switch");
      setActionError(undefined);
      try {
        const result = await gitSwitchBranch(
          project,
          refEntry.kind === "remote"
            ? { kind: "remote", ref: refEntry.name }
            : { kind: "local", name: refEntry.name },
        );
        setActiveDiff(null);
        setSelectedSha(null);
        setDrawerOpen(false);
        await invalidateProjectGitQueries(queryClient, project);
        toast.success(t("git.switchedToBranch", { branch: result.branch }));
      } catch (err) {
        const msg = errorMessageOf(err, t("git.error.switchFailed"));
        setActionError(msg);
        toast.error(msg);
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, project, queryClient, t],
  );

  // ---- 工具栏 & 进行中操作回调 ----
  const handleFetch = useCallback(() => {
    if (!project) return;
    void runGitMutation("fetch", () => gitFetch(project, { prune: true }));
  }, [project, runGitMutation]);

  const handlePull = useCallback(
    (mode?: "merge" | "rebase" | "ff-only") => {
      if (!project) return;
      void runGitMutation("pull", () => gitPull(project, mode ? { mode } : {}));
    },
    [project, runGitMutation],
  );

  const handlePush = useCallback(
    (options?: { tags?: boolean; branch?: string }) => {
      if (!project) return;
      void runGitMutation("push", () => gitPush(project, options));
    },
    [project, runGitMutation],
  );

  const handleForcePushWithLease = useCallback(() => {
    if (!project || !overview?.currentBranch) return;
    const branch = overview.currentBranch;
    setDialogState({
      kind: "confirm-action",
      title: t("git.dialog.forcePush.title"),
      description: t("git.dialog.forcePush.description", { branch }),
      confirmLabel: t("git.dialog.forcePush.confirm"),
      destructive: true,
      onConfirm: async () => {
        await runGitMutation("push", () => gitPush(project, { branch, forceWithLease: true }), {
          rethrow: true,
        });
      },
    });
  }, [overview?.currentBranch, project, runGitMutation, t]);

  // ---- 工作区暂存/取消暂存/丢弃/提交回调 ----
  const handleStageFiles = useCallback(
    (paths: string[]) => {
      if (!project) return;
      void runGitMutation("stage", () => gitStage(project, { paths }), {
        silentSuccess: true,
      });
    },
    [project, runGitMutation],
  );

  const handleStageAll = useCallback(() => {
    if (!project) return;
    void runGitMutation("stage", () => gitStage(project, { all: true }));
  }, [project, runGitMutation]);

  const handleUnstageFiles = useCallback(
    (paths: string[]) => {
      if (!project) return;
      void runGitMutation("unstage", () => gitUnstage(project, { paths }), {
        silentSuccess: true,
      });
    },
    [project, runGitMutation],
  );

  const handleUnstageAll = useCallback(() => {
    if (!project) return;
    void runGitMutation("unstage", () => gitUnstage(project, { all: true }));
  }, [project, runGitMutation]);

  const confirmDiscardFiles = useCallback(
    (paths: string[], clearDiffAfter = false) => {
      if (!project || paths.length === 0) return;
      const target =
        paths.length === 1
          ? t("git.dialog.discardFiles.single", { path: paths[0] ?? "" })
          : t("git.dialog.discardFiles.multiple", { count: paths.length });
      setDialogState({
        kind: "confirm-action",
        title: t("git.dialog.discardFiles.title"),
        description: t("git.dialog.discardFiles.description", { target }),
        confirmLabel: t("git.dialog.discardFiles.confirm"),
        destructive: true,
        onConfirm: async () => {
          await runGitMutation("discard", () => gitDiscard(project, { paths }), {
            rethrow: true,
            afterSuccess: () => {
              if (clearDiffAfter) setActiveDiff(null);
            },
          });
        },
      });
    },
    [project, runGitMutation, t],
  );

  const confirmDiscardAll = useCallback(
    (hasUntracked: boolean) => {
      if (!project) return;
      setDialogState({
        kind: "confirm-action",
        title: t("git.dialog.discardAll.title"),
        description: t("git.dialog.discardAll.description"),
        confirmLabel: t("git.dialog.discardAll.confirm"),
        destructive: true,
        allowUntrackedOption: hasUntracked,
        defaultIncludeUntracked: false,
        untrackedOptionLabel: t("git.dialog.discardAll.untrackedLabel"),
        onConfirm: async ({ includeUntracked }) => {
          await runGitMutation(
            "discard",
            () => gitDiscard(project, { all: true, includeUntracked }),
            {
              rethrow: true,
              afterSuccess: () => setActiveDiff(null),
            },
          );
        },
      });
    },
    [project, runGitMutation, t],
  );

  const handleCommit = useCallback(
    async (input: { message: string; amend: boolean; stageAll: boolean; push: boolean }) => {
      if (!project) return false;
      const result = await runGitMutation("commit", () => gitCommit(project, input), {
        afterSuccess: () => {
          setActiveDiff(null);
          setSelectedSha(null);
        },
      });
      return Boolean(result);
    },
    [project, runGitMutation],
  );

  // ---- 分支/标签/储藏/提交 操作收集 ----
  const branchActions: GitBranchNavigationActions = useMemo(
    () => ({
      busy: Boolean(busyAction),
      onCreateBranch: (fromRef) => {
        setDialogState({
          kind: "create-branch",
          ...(fromRef
            ? {
                defaultStartPoint: fromRef.fullRef,
                startPointLabel: fromRef.name,
              }
            : {}),
        });
      },
      onUpdateBranch: (refEntry) => {
        if (!project) return;
        void runGitMutation("update-branch", () =>
          gitUpdateBranch(project, { name: refEntry.name }),
        );
      },
      onPushBranch: (refEntry) => {
        handlePush({ branch: refEntry.name });
      },
      onRenameBranch: (refEntry) => {
        setDialogState({ kind: "rename-branch", branchName: refEntry.name });
      },
      onDeleteBranch: (refEntry) => {
        setDialogState({
          kind: "delete-branch",
          branchKind: refEntry.kind === "remote" ? "remote" : "local",
          branchName: refEntry.name,
          upstream: refEntry.upstream,
          upstreamGone: refEntry.upstreamGone,
        });
      },
      onMergeBranch: (refEntry) => {
        setDialogState({
          kind: "merge-branch",
          refName: refEntry.kind === "remote" ? refEntry.fullRef : refEntry.name,
          displayName: refEntry.name,
        });
      },
      onRebaseBranch: (refEntry) => {
        if (!project) return;
        const onto = refEntry.kind === "remote" ? refEntry.fullRef : refEntry.name;
        setDialogState({
          kind: "confirm-action",
          title: t("git.dialog.rebase.title"),
          description: t("git.dialog.rebase.description", {
            current: overview?.currentBranch ?? "HEAD",
            target: refEntry.name,
          }),
          confirmLabel: t("git.dialog.rebase.confirm"),
          onConfirm: async () => {
            await runGitMutation("rebase", () => gitRebase(project, { onto }), {
              rethrow: true,
              afterSuccess: () => setSelectedSha(null),
            });
          },
        });
      },
      onCreateTag: () => {
        setDialogState({ kind: "create-tag" });
      },
      onCreateBranchFromTag: (tag) => {
        setDialogState({
          kind: "create-branch",
          defaultStartPoint: tag.fullRef,
          startPointLabel: t("git.panel.tagStartLabel", { name: tag.name }),
        });
      },
      onPushTag: (tag) => {
        if (!project) return;
        void runGitMutation("tag", () => gitTagAction(project, { action: "push", name: tag.name }));
      },
      onDeleteTag: (tag) => {
        setDialogState({ kind: "delete-tag", tagName: tag.name });
      },
      onSaveStash: () => {
        setDialogState({ kind: "stash-save" });
      },
      onSelectStash: (stash: GitStashEntry) => {
        handleSelectCommit(stash.sha);
        setDrawerOpen(false);
        setPref("detailOpen", true);
      },
      onApplyStash: (stash) => {
        if (!project) return;
        void runGitMutation("stash", () =>
          gitStashAction(project, { action: "apply", ref: stash.ref }),
        );
      },
      onPopStash: (stash) => {
        if (!project) return;
        void runGitMutation("stash", () =>
          gitStashAction(project, { action: "pop", ref: stash.ref }),
        );
      },
      onBranchFromStash: (stash) => {
        setDialogState({
          kind: "stash-branch",
          stashRef: stash.ref,
          stashMessage: stash.message,
        });
      },
      onDropStash: (stash) => {
        if (!project) return;
        setDialogState({
          kind: "confirm-action",
          title: t("git.dialog.dropStash.title"),
          description: t("git.dialog.dropStash.description", {
            ref: stash.ref,
            message: stash.message,
          }),
          confirmLabel: t("git.dialog.dropStash.confirm"),
          destructive: true,
          onConfirm: async () => {
            await runGitMutation(
              "stash",
              () => gitStashAction(project, { action: "drop", ref: stash.ref }),
              {
                rethrow: true,
                afterSuccess: () => {
                  if (selectedSha === stash.sha) setSelectedSha(null);
                },
              },
            );
          },
        });
      },
    }),
    [
      busyAction,
      handlePush,
      handleSelectCommit,
      overview?.currentBranch,
      project,
      runGitMutation,
      selectedSha,
      setPref,
      t,
    ],
  );

  const openCheckoutCommitDialog = useCallback(
    (sha: string, shortSha: string, subject: string) => {
      if (!project) return;
      setDialogState({
        kind: "confirm-action",
        title: t("git.dialog.checkoutCommit.title"),
        description: t("git.dialog.checkoutCommit.description", { shortSha, subject }),
        confirmLabel: t("git.dialog.checkoutCommit.confirm"),
        onConfirm: async () => {
          await runGitMutation(
            "commit-action",
            () => gitCommitAction(project, { action: "checkout", sha }),
            {
              rethrow: true,
              afterSuccess: () => setActiveDiff(null),
            },
          );
        },
      });
    },
    [project, runGitMutation, t],
  );

  const openRevertCommitDialog = useCallback(
    (sha: string, shortSha: string, subject: string) => {
      if (!project) return;
      setDialogState({
        kind: "confirm-action",
        title: t("git.dialog.revertCommit.title"),
        description: t("git.dialog.revertCommit.description", { shortSha, subject }),
        confirmLabel: t("git.dialog.revertCommit.confirm"),
        onConfirm: async () => {
          await runGitMutation(
            "commit-action",
            () => gitCommitAction(project, { action: "revert", sha }),
            {
              rethrow: true,
              afterSuccess: () => setSelectedSha(null),
            },
          );
        },
      });
    },
    [project, runGitMutation, t],
  );

  const graphActions: GitGraphActions = useMemo(
    () => ({
      busy: Boolean(busyAction),
      onCreateBranchFromCommit: (commit) => {
        setDialogState({
          kind: "create-branch",
          defaultStartPoint: commit.sha,
          startPointLabel: `${commit.shortSha} · ${commit.subject}`,
        });
      },
      onCreateTagFromCommit: (commit) => {
        setDialogState({
          kind: "create-tag",
          target: commit.sha,
          targetLabel: `${commit.shortSha} · ${commit.subject}`,
        });
      },
      onCheckoutCommit: (commit) =>
        openCheckoutCommitDialog(commit.sha, commit.shortSha, commit.subject),
      onCherryPickCommit: (commit) => {
        if (!project) return;
        void runGitMutation(
          "commit-action",
          () => gitCommitAction(project, { action: "cherry-pick", sha: commit.sha }),
          { afterSuccess: () => setSelectedSha(null) },
        );
      },
      onRevertCommit: (commit) =>
        openRevertCommitDialog(commit.sha, commit.shortSha, commit.subject),
      onResetCommit: (commit) => {
        setDialogState({
          kind: "reset-commit",
          sha: commit.sha,
          shortSha: commit.shortSha,
          subject: commit.subject,
        });
      },
      onStageAll: handleStageAll,
      onSaveStash: () => setDialogState({ kind: "stash-save" }),
      onDiscardAll: () =>
        confirmDiscardAll((uncommittedFilesQuery.data ?? []).some((f) => f.status === "U")),
    }),
    [
      busyAction,
      confirmDiscardAll,
      handleStageAll,
      openCheckoutCommitDialog,
      openRevertCommitDialog,
      project,
      runGitMutation,
      uncommittedFilesQuery.data,
    ],
  );

  const detailActions: GitDetailActions = useMemo(
    () => ({
      busyAction,
      lastCommitMessage: commits[0]?.subject,
      onStageFiles: handleStageFiles,
      onStageAll: handleStageAll,
      onUnstageFiles: handleUnstageFiles,
      onUnstageAll: handleUnstageAll,
      onDiscardFiles: (paths) => confirmDiscardFiles(paths),
      onDiscardAll: confirmDiscardAll,
      onCommit: handleCommit,
      onSaveStash: () => setDialogState({ kind: "stash-save" }),
      onCreateBranchFromCommit: (detail: GitCommitDetail) => {
        setDialogState({
          kind: "create-branch",
          defaultStartPoint: detail.sha,
          startPointLabel: `${detail.shortSha} · ${detail.subject}`,
        });
      },
      onCreateTagFromCommit: (detail: GitCommitDetail) => {
        setDialogState({
          kind: "create-tag",
          target: detail.sha,
          targetLabel: `${detail.shortSha} · ${detail.subject}`,
        });
      },
      onCheckoutCommit: (detail: GitCommitDetail) =>
        openCheckoutCommitDialog(detail.sha, detail.shortSha, detail.subject),
      onCherryPickCommit: (detail: GitCommitDetail) => {
        if (!project) return;
        void runGitMutation(
          "commit-action",
          () => gitCommitAction(project, { action: "cherry-pick", sha: detail.sha }),
          { afterSuccess: () => setSelectedSha(null) },
        );
      },
      onRevertCommit: (detail: GitCommitDetail) =>
        openRevertCommitDialog(detail.sha, detail.shortSha, detail.subject),
      onResetCommit: (detail: GitCommitDetail) => {
        setDialogState({
          kind: "reset-commit",
          sha: detail.sha,
          shortSha: detail.shortSha,
          subject: detail.subject,
        });
      },
    }),
    [
      busyAction,
      commits,
      confirmDiscardAll,
      confirmDiscardFiles,
      handleCommit,
      handleStageAll,
      handleStageFiles,
      handleUnstageAll,
      handleUnstageFiles,
      openCheckoutCommitDialog,
      openRevertCommitDialog,
      project,
      runGitMutation,
    ],
  );

  const viewOptions: DiffViewOptions = {
    sideBySide: prefs.sideBySide,
    wrap: prefs.wrap,
    wordDiff: prefs.wordDiff,
  };

  const activeFiles = useMemo(() => {
    if (selectedSha !== UNCOMMITTED_COMMIT_SHA) {
      return commitDetailQuery.data?.files ?? [];
    }
    const all = uncommittedFilesQuery.data ?? [];
    if (!activeDiff || activeDiff.scope === "all") return all;
    if (activeDiff.scope === "staged") return all.filter((f) => f.staged);
    return all.filter(
      (f) => f.unstaged || f.conflicted || (f.staged === undefined && f.unstaged === undefined),
    );
  }, [activeDiff, commitDetailQuery.data?.files, selectedSha, uncommittedFilesQuery.data]);

  const branchesToggleActive = layoutMode === "wide" ? prefs.branchesOpen : drawerOpen;
  const toggleBranches = () => {
    if (layoutMode === "wide") {
      setPref("branchesOpen", !prefs.branchesOpen);
    } else {
      setDrawerOpen((open) => !open);
    }
  };

  const isRefreshing =
    overviewQuery.isFetching || logQuery.isFetching || commitDetailQuery.isFetching;

  const branchNavNode = (
    <CodingGitBranches
      overview={overview}
      selectedRef={selectedRef}
      selectedSha={selectedSha}
      onSelectRef={handleSelectRef}
      onSwitchBranch={handleSwitchBranch}
      switching={Boolean(busyAction)}
      actions={branchActions}
    />
  );

  const graphNode = (showToggle: boolean) => (
    <CodingGitGraph
      overview={overview}
      commits={commits}
      hasMore={hasMoreCommits}
      loading={logQuery.isPending}
      loadingMore={logQuery.isFetchingNextPage}
      error={
        logQuery.isError
          ? logQuery.error instanceof Error
            ? logQuery.error.message
            : t("git.panel.logError")
          : undefined
      }
      selectedSha={selectedSha}
      selectedRef={selectedRef}
      search={search}
      onSearchChange={setSearch}
      onClearRefFilter={() => handleSelectRef("all")}
      onSelectCommit={handleSelectCommit}
      onLoadMore={() => void logQuery.fetchNextPage()}
      actions={graphActions}
      showBranchToggle={showToggle}
      branchDrawerOpen={drawerOpen}
      onToggleBranchDrawer={() => setDrawerOpen((open) => !open)}
    />
  );

  const detailNode = (
    <CodingGitDetail
      selectedSha={selectedSha}
      overview={overview}
      commitDetail={commitDetailQuery.data}
      detailLoading={commitDetailQuery.isPending || commitDetailQuery.isFetching}
      detailError={
        commitDetailQuery.isError
          ? commitDetailQuery.error instanceof Error
            ? commitDetailQuery.error.message
            : t("git.panel.detailError")
          : undefined
      }
      uncommittedFiles={uncommittedFilesQuery.data}
      uncommittedLoading={uncommittedFilesQuery.isPending || uncommittedFilesQuery.isFetching}
      uncommittedError={
        uncommittedFilesQuery.isError
          ? uncommittedFilesQuery.error instanceof Error
            ? uncommittedFilesQuery.error.message
            : t("git.panel.uncommittedError")
          : undefined
      }
      treeMode={prefs.fileTreeMode}
      onTreeModeChange={(tree) => setPref("fileTreeMode", tree)}
      activeFilePath={activeDiff?.file.path}
      activeDiffScope={activeDiff?.scope}
      onOpenFile={handleOpenFile}
      onSelectCommit={handleSelectCommit}
      filesOpen={prefs.detailFilesOpen}
      onFilesOpenChange={(open) => setPref("detailFilesOpen", open)}
      infoOpen={prefs.detailInfoOpen}
      onInfoOpenChange={(open) => setPref("detailInfoOpen", open)}
      actions={detailActions}
    />
  );

  return (
    <aside
      id={showHeader ? "coding-git" : undefined}
      aria-label="Git"
      className="h-full min-h-0 bg-background"
    >
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title="Git"
            closeLabel={t("git.panel.closeRightPanel")}
            {...controls}
            tabs={
              headerTabs ??
              (overview?.isGitRepo ? <GitHeaderLabel overview={overview} /> : undefined)
            }
            actions={
              <>
                {isGitRepo && !activeDiff && (
                  <>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("git.panel.toggleBranchesAria")}
                      aria-pressed={branchesToggleActive}
                      title={t("git.panel.toggleBranchesTitle")}
                      className={cn(
                        "text-muted-foreground hover:text-foreground",
                        branchesToggleActive && "bg-accent text-foreground",
                      )}
                      onClick={toggleBranches}
                    >
                      <PanelLeft aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("git.panel.toggleDetailAria")}
                      aria-pressed={prefs.detailOpen}
                      title={
                        prefs.detailOpen
                          ? t("git.panel.hideDetailTitle")
                          : t("git.panel.showDetailTitle")
                      }
                      className={cn(
                        "text-muted-foreground hover:text-foreground",
                        prefs.detailOpen && "bg-accent text-foreground",
                      )}
                      onClick={() => setPref("detailOpen", !prefs.detailOpen)}
                    >
                      {layoutMode === "narrow" ? (
                        <PanelBottom aria-hidden="true" />
                      ) : (
                        <PanelRight aria-hidden="true" />
                      )}
                    </Button>
                  </>
                )}
                {project && (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={t("git.panel.refreshAria")}
                    title={t("common.refresh")}
                    disabled={isRefreshing}
                    onClick={handleRefreshAll}
                  >
                    <RefreshCw aria-hidden="true" className={cn(isRefreshing && "animate-spin")} />
                  </Button>
                )}
              </>
            }
            menu={
              <>
                <DropdownMenuCheckboxItem
                  checked={prefs.branchesOpen}
                  onCheckedChange={(checked) => setPref("branchesOpen", checked === true)}
                >
                  {t("git.panel.menuShowBranches")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.detailOpen}
                  onCheckedChange={(checked) => setPref("detailOpen", checked === true)}
                >
                  {t("git.panel.menuShowDetail")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.fileTreeMode}
                  onCheckedChange={(checked) => setPref("fileTreeMode", checked === true)}
                >
                  {t("git.panel.menuFileTree")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={prefs.sideBySide}
                  onCheckedChange={(checked) => setPref("sideBySide", checked === true)}
                >
                  {t("git.panel.menuSideBySide")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.wrap}
                  onCheckedChange={(checked) => setPref("wrap", checked === true)}
                >
                  {t("git.panel.menuWrap")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.wordDiff}
                  onCheckedChange={(checked) => setPref("wordDiff", checked === true)}
                >
                  {t("git.panel.menuWordDiff")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.ignoreWhitespace}
                  onCheckedChange={(checked) => setPref("ignoreWhitespace", checked === true)}
                >
                  {t("git.panel.menuIgnoreWhitespace")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!project || isRefreshing} onSelect={handleRefreshAll}>
                  {t("common.refresh")}
                </DropdownMenuItem>
              </>
            }
          />
        )}

        {isDesktop && project && overview?.isGitRepo && !activeDiff && (
          <CodingGitToolbar
            overview={overview}
            busyAction={busyAction}
            onFetch={handleFetch}
            onPull={handlePull}
            onPush={handlePush}
            onForcePushWithLease={handleForcePushWithLease}
            onCreateBranch={() => setDialogState({ kind: "create-branch" })}
            onSaveStash={() => setDialogState({ kind: "stash-save" })}
            onOpenUncommitted={handleOpenUncommitted}
            onOperationContinue={() => {
              if (!project) return;
              void runGitMutation("op", () => gitOperation(project, { action: "continue" }));
            }}
            onOperationSkip={() => {
              if (!project) return;
              void runGitMutation("op", () => gitOperation(project, { action: "skip" }));
            }}
            onOperationAbort={() => {
              if (!project) return;
              setDialogState({
                kind: "confirm-action",
                title: t("git.dialog.abortOp.title"),
                description: t("git.dialog.abortOp.description"),
                confirmLabel: t("git.dialog.abortOp.confirm"),
                destructive: true,
                onConfirm: async () => {
                  await runGitMutation("op", () => gitOperation(project, { action: "abort" }), {
                    rethrow: true,
                  });
                },
              });
            }}
          />
        )}

        {actionError && (
          <div
            role="alert"
            className="flex shrink-0 items-center gap-2 border-b border-border bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
          >
            <span className="min-w-0 flex-1 truncate">{actionError}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("git.panel.closeErrorAria")}
              onClick={() => setActionError(undefined)}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        )}

        <div ref={bodyRef} className="relative flex min-h-0 flex-1 flex-col">
          {!isDesktop ? (
            <PanelNote>{t("git.panel.desktopOnly")}</PanelNote>
          ) : !project ? (
            <PanelNote>{t("git.panel.noProject")}</PanelNote>
          ) : overviewQuery.isPending ? (
            <p
              role="status"
              className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground"
            >
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              {t("git.panel.loadingOverview")}
            </p>
          ) : overviewQuery.isError ? (
            <PanelNote className="text-destructive" role="alert">
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : t("git.panel.overviewError")}
            </PanelNote>
          ) : !overview?.isGitRepo ? (
            <PanelNote>{t("git.panel.notGitRepo")}</PanelNote>
          ) : (
            <>
              {activeDiff && selectedSha && (
                <CodingGitFileDiff
                  project={project}
                  commitSha={selectedSha}
                  shortSha={
                    selectedSha === UNCOMMITTED_COMMIT_SHA
                      ? undefined
                      : (commitDetailQuery.data?.shortSha ?? selectedSha.slice(0, 7))
                  }
                  diffScope={activeDiff.scope}
                  files={activeFiles}
                  activeFile={activeDiff.file}
                  onSelectFile={(file) => setActiveDiff({ file, scope: activeDiff.scope })}
                  onBack={() => setActiveDiff(null)}
                  viewOptions={viewOptions}
                  ignoreWhitespace={prefs.ignoreWhitespace}
                  treeMode={prefs.fileTreeMode}
                  onTreeModeChange={(tree) => setPref("fileTreeMode", tree)}
                  onToggleSideBySide={() => setPref("sideBySide", !prefs.sideBySide)}
                  onToggleWrap={() => setPref("wrap", !prefs.wrap)}
                  busyAction={busyAction}
                  onStageFile={(file) => {
                    if (!project) return;
                    void runGitMutation("stage", () => gitStage(project, { paths: [file.path] }), {
                      afterSuccess: () => setActiveDiff(null),
                    });
                  }}
                  onUnstageFile={(file) => {
                    if (!project) return;
                    void runGitMutation(
                      "unstage",
                      () => gitUnstage(project, { paths: [file.path] }),
                      {
                        afterSuccess: () => setActiveDiff(null),
                      },
                    );
                  }}
                  onDiscardFile={(file) => confirmDiscardFiles([file.path], true)}
                  defaultSidebarOpen={layoutMode === "wide"}
                />
              )}

              <div
                hidden={Boolean(activeDiff)}
                className={cn("relative min-h-0 flex-1", activeDiff ? "hidden" : "flex")}
              >
                {layoutMode !== "wide" && drawerOpen && (
                  <div className="absolute inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-border/80 bg-background shadow-elevation-floating">
                    {branchNavNode}
                  </div>
                )}

                {layoutMode === "wide" ? (
                  <ResizablePanelGroup
                    key={`wide-${prefs.branchesOpen}-${prefs.detailOpen}`}
                    orientation="horizontal"
                  >
                    {prefs.branchesOpen && (
                      <>
                        <ResizablePanel defaultSize="18" minSize="12" maxSize="32">
                          {branchNavNode}
                        </ResizablePanel>
                        <ResizableHandle
                          aria-label={t("git.panel.resizeBranchesAria")}
                          className="hover:bg-ring"
                        />
                      </>
                    )}
                    <ResizablePanel
                      defaultSize={
                        prefs.detailOpen
                          ? prefs.branchesOpen
                            ? "48"
                            : "60"
                          : prefs.branchesOpen
                            ? "82"
                            : "100"
                      }
                      minSize="28"
                    >
                      {graphNode(false)}
                    </ResizablePanel>
                    {prefs.detailOpen && (
                      <>
                        <ResizableHandle
                          aria-label={t("git.panel.resizeDetailAria")}
                          className="hover:bg-ring"
                        />
                        <ResizablePanel defaultSize={prefs.branchesOpen ? "34" : "40"} minSize="22">
                          {detailNode}
                        </ResizablePanel>
                      </>
                    )}
                  </ResizablePanelGroup>
                ) : layoutMode === "medium" ? (
                  <ResizablePanelGroup key={`medium-${prefs.detailOpen}`} orientation="horizontal">
                    <ResizablePanel defaultSize={prefs.detailOpen ? "58" : "100"} minSize="32">
                      {graphNode(true)}
                    </ResizablePanel>
                    {prefs.detailOpen && (
                      <>
                        <ResizableHandle
                          aria-label={t("git.panel.resizeDetailAria")}
                          className="hover:bg-ring"
                        />
                        <ResizablePanel defaultSize="42" minSize="26">
                          {detailNode}
                        </ResizablePanel>
                      </>
                    )}
                  </ResizablePanelGroup>
                ) : (
                  <ResizablePanelGroup key={`narrow-${prefs.detailOpen}`} orientation="vertical">
                    <ResizablePanel defaultSize={prefs.detailOpen ? "52" : "100"} minSize="28">
                      {graphNode(true)}
                    </ResizablePanel>
                    {prefs.detailOpen && (
                      <>
                        <ResizableHandle
                          aria-label={t("git.panel.resizeVerticalAria")}
                          className="hover:bg-ring"
                        />
                        <ResizablePanel defaultSize="48" minSize="25">
                          {detailNode}
                        </ResizablePanel>
                      </>
                    )}
                  </ResizablePanelGroup>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {project && (
        <CodingGitDialogs
          state={dialogState}
          overview={overview}
          onClose={() => setDialogState(null)}
          onCreateBranch={async (input) => {
            await runGitMutation(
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
              {
                rethrow: true,
                afterSuccess: () => {
                  setActiveDiff(null);
                  if (input.checkout) setSelectedSha(null);
                },
              },
            );
          }}
          onRenameBranch={async (input) => {
            await runGitMutation("rename-branch", () => gitRenameBranch(project, input), {
              rethrow: true,
              afterSuccess: () => {
                if (selectedRef === `refs/heads/${input.oldName}`) {
                  setSelectedRef(`refs/heads/${input.newName}`);
                }
              },
            });
          }}
          onDeleteBranch={async (input) => {
            await runGitMutation("delete-branch", () => gitDeleteBranch(project, input), {
              rethrow: true,
              afterSuccess: () => {
                const refTarget =
                  input.kind === "remote"
                    ? `refs/remotes/${input.name}`
                    : `refs/heads/${input.name}`;
                if (selectedRef === refTarget) {
                  setSelectedRef("all");
                  setSelectedSha(null);
                }
              },
            });
          }}
          onCreateTag={async (input) => {
            await runGitMutation(
              "tag",
              () => gitTagAction(project, { action: "create", ...input }),
              {
                rethrow: true,
              },
            );
          }}
          onDeleteTag={async (input) => {
            await runGitMutation(
              "tag",
              () => gitTagAction(project, { action: "delete", ...input }),
              {
                rethrow: true,
                afterSuccess: () => {
                  if (selectedRef === `refs/tags/${input.name}`) {
                    setSelectedRef("all");
                    setSelectedSha(null);
                  }
                },
              },
            );
          }}
          onSaveStash={async (input) => {
            await runGitMutation(
              "stash",
              () => gitStashAction(project, { action: "save", ...input }),
              {
                rethrow: true,
                afterSuccess: () => {
                  setActiveDiff(null);
                  if (selectedSha === UNCOMMITTED_COMMIT_SHA) setSelectedSha(null);
                },
              },
            );
          }}
          onBranchFromStash={async (input) => {
            await runGitMutation(
              "stash",
              () => gitStashAction(project, { action: "branch", ...input }),
              {
                rethrow: true,
                afterSuccess: () => {
                  setActiveDiff(null);
                  setSelectedSha(null);
                },
              },
            );
          }}
          onResetCommit={async (input) => {
            await runGitMutation(
              "commit-action",
              () => gitCommitAction(project, { action: "reset", ...input }),
              {
                rethrow: true,
                afterSuccess: () => {
                  setActiveDiff(null);
                  setSelectedSha(null);
                },
              },
            );
          }}
          onMergeBranch={async (input) => {
            await runGitMutation("merge", () => gitMerge(project, input), {
              rethrow: true,
              afterSuccess: () => setSelectedSha(null),
            });
          }}
        />
      )}
    </aside>
  );
}

function GitHeaderLabel({ overview }: { overview: GitRepoOverview }) {
  const { t } = useT();
  const label = overview.currentBranch
    ? overview.currentBranch
    : overview.headShort
      ? t("git.detachedShort", { sha: overview.headShort })
      : "Git";
  return (
    <h2 className="flex min-w-0 items-center gap-1.5 text-xs font-medium" title={label}>
      <GitBranch aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{label}</span>
    </h2>
  );
}

function PanelNote({
  className,
  role,
  children,
}: {
  className?: string;
  role?: string;
  children: ReactNode;
}) {
  return (
    <p role={role} className={cn("px-4 py-3 text-xs text-muted-foreground", className)}>
      {children}
    </p>
  );
}
