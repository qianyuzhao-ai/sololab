import type {
  GitChangedFile,
  GitLogCommit,
  GitRefEntry,
  GitRepoOverview,
} from "@sololab/desktop/api";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, LoaderCircle, PanelLeft, RefreshCw, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  gitCommitDetail,
  gitLog,
  gitOverview,
  gitSwitchBranch,
  gitUncommittedFiles,
  onWorkspaceFilesChanged,
  unwatchWorkspaceFiles,
  watchWorkspaceFiles,
} from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { invalidateProjectGitQueries } from "./coding-branch-picker.tsx";
import { CodingGitBranches } from "./coding-git-branches.tsx";
import { CodingGitDetail } from "./coding-git-detail.tsx";
import { CodingGitFileDiff } from "./coding-git-file-diff.tsx";
import { CodingGitGraph } from "./coding-git-graph.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const LOG_PAGE_SIZE = 150;
const SEARCH_DEBOUNCE_MS = 220;
const WATCH_REFRESH_DELAY_MS = 400;
const PREFS_KEY = "sololab.coding.git-panel";

type GitPanelPrefs = DiffViewOptions & {
  branchesOpen: boolean;
  fileTreeMode: boolean;
  ignoreWhitespace: boolean;
};

const DEFAULT_PREFS: GitPanelPrefs = {
  ...DEFAULT_DIFF_VIEW,
  branchesOpen: true,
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

/** Coding 右侧「Git」面板：分支/标签树 + 提交记录 DAG 图 + 改动文件与提交详情 + 单文件 Diff 查看。 */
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
  const [activeFile, setActiveFile] = useState<GitChangedFile | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switchingBranch, setSwitchingBranch] = useState(false);
  const [actionError, setActionError] = useState<string>();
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
    setActiveFile(null);
    setDrawerOpen(false);
    setActionError(undefined);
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
      setActiveFile(null);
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

  // 监听项目目录改动：工作区文件修改或切换分支/提交后自动刷新 Git 状态与历史。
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
          normalized.endsWith("/.git/index")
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

  const handleRefreshAll = useCallback(() => {
    if (!project) return;
    setActionError(undefined);
    void invalidateProjectGitQueries(queryClient, project);
  }, [project, queryClient]);

  const handleSelectRef = useCallback((ref: string) => {
    setSelectedRef(ref);
    setSelectedSha(null);
    setActiveFile(null);
    setDrawerOpen(false);
  }, []);

  const handleSelectCommit = useCallback((sha: string) => {
    setSelectedSha(sha);
    setActiveFile(null);
  }, []);

  const handleSwitchBranch = useCallback(
    async (refEntry: GitRefEntry) => {
      if (!project || switchingBranch) return;
      setSwitchingBranch(true);
      setActionError(undefined);
      try {
        await gitSwitchBranch(
          project,
          refEntry.kind === "remote"
            ? { kind: "remote", ref: refEntry.name }
            : { kind: "local", name: refEntry.name },
        );
        setActiveFile(null);
        setSelectedSha(null);
        await invalidateProjectGitQueries(queryClient, project);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "切换分支失败，请重试。");
      } finally {
        setSwitchingBranch(false);
      }
    },
    [project, queryClient, switchingBranch],
  );

  const viewOptions: DiffViewOptions = {
    sideBySide: prefs.sideBySide,
    wrap: prefs.wrap,
    wordDiff: prefs.wordDiff,
  };

  const activeFiles =
    selectedSha === UNCOMMITTED_COMMIT_SHA
      ? (uncommittedFilesQuery.data ?? [])
      : (commitDetailQuery.data?.files ?? []);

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
            closeLabel="收起右边栏"
            {...controls}
            tabs={
              headerTabs ??
              (overview?.isGitRepo ? <GitHeaderLabel overview={overview} /> : undefined)
            }
            actions={
              <>
                {isGitRepo && !activeFile && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="分支与标签栏"
                    aria-pressed={branchesToggleActive}
                    title="显示或隐藏分支栏"
                    className={cn(branchesToggleActive && "bg-accent")}
                    onClick={toggleBranches}
                  >
                    <PanelLeft aria-hidden="true" />
                  </Button>
                )}
                {project && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="刷新 Git 状态"
                    title="刷新"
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
                  宽屏显示分支栏
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.fileTreeMode}
                  onCheckedChange={(checked) => setPref("fileTreeMode", checked === true)}
                >
                  改动文件以目录树显示
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={prefs.sideBySide}
                  onCheckedChange={(checked) => setPref("sideBySide", checked === true)}
                >
                  Diff 并排对比
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.wrap}
                  onCheckedChange={(checked) => setPref("wrap", checked === true)}
                >
                  Diff 自动换行
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.wordDiff}
                  onCheckedChange={(checked) => setPref("wordDiff", checked === true)}
                >
                  突出显示更改的字词
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.ignoreWhitespace}
                  onCheckedChange={(checked) => setPref("ignoreWhitespace", checked === true)}
                >
                  隐藏空白字符更改
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!project || isRefreshing} onSelect={handleRefreshAll}>
                  刷新
                </DropdownMenuItem>
              </>
            }
          />
        )}

        {headerTabs && overview?.isGitRepo && (
          <div className="flex h-8 shrink-0 items-center justify-between border-b border-border px-3">
            <GitHeaderLabel overview={overview} />
            {overview.uncommittedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedRef("all");
                  setSearch("");
                  setActiveFile(null);
                  setSelectedSha(UNCOMMITTED_COMMIT_SHA);
                }}
                className="rounded-sm px-1.5 py-0.5 text-[11px] text-amber-700 hover:bg-accent dark:text-amber-300"
              >
                {overview.uncommittedCount} 个未提交改动
              </button>
            )}
          </div>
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
              size="icon-xs"
              aria-label="关闭错误提示"
              onClick={() => setActionError(undefined)}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        )}

        <div ref={bodyRef} className="relative flex min-h-0 flex-1 flex-col">
          {!isDesktop ? (
            <PanelNote>Git 面板仅在 Mac 桌面版中可用。</PanelNote>
          ) : !project ? (
            <PanelNote>打开一个项目后可查看分支、提交记录树与文件改动。</PanelNote>
          ) : overviewQuery.isPending ? (
            <p
              role="status"
              className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground"
            >
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              正在读取 Git 仓库信息…
            </p>
          ) : overviewQuery.isError ? (
            <PanelNote className="text-destructive" role="alert">
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "无法读取 Git 仓库信息。"}
            </PanelNote>
          ) : !overview?.isGitRepo ? (
            <PanelNote>当前项目目录不是 Git 仓库。</PanelNote>
          ) : (
            <>
              {activeFile && selectedSha && (
                <CodingGitFileDiff
                  project={project}
                  commitSha={selectedSha}
                  shortSha={
                    selectedSha === UNCOMMITTED_COMMIT_SHA
                      ? undefined
                      : (commitDetailQuery.data?.shortSha ?? selectedSha.slice(0, 7))
                  }
                  files={activeFiles}
                  activeFile={activeFile}
                  onSelectFile={setActiveFile}
                  onBack={() => setActiveFile(null)}
                  viewOptions={viewOptions}
                  ignoreWhitespace={prefs.ignoreWhitespace}
                  treeMode={prefs.fileTreeMode}
                  onTreeModeChange={(tree) => setPref("fileTreeMode", tree)}
                  onToggleSideBySide={() => setPref("sideBySide", !prefs.sideBySide)}
                  onToggleWrap={() => setPref("wrap", !prefs.wrap)}
                  defaultSidebarOpen={layoutMode === "wide"}
                />
              )}

              <div
                hidden={Boolean(activeFile)}
                className={cn("relative min-h-0 flex-1", activeFile ? "hidden" : "flex")}
              >
                {layoutMode !== "wide" && drawerOpen && (
                  <div className="absolute inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-border bg-background shadow-md">
                    <CodingGitBranches
                      overview={overview}
                      selectedRef={selectedRef}
                      onSelectRef={handleSelectRef}
                      onSwitchBranch={handleSwitchBranch}
                      switching={switchingBranch}
                    />
                  </div>
                )}

                {layoutMode === "wide" ? (
                  <ResizablePanelGroup key={`wide-${prefs.branchesOpen}`} orientation="horizontal">
                    {prefs.branchesOpen && (
                      <>
                        <ResizablePanel defaultSize="18" minSize="12" maxSize="32">
                          <CodingGitBranches
                            overview={overview}
                            selectedRef={selectedRef}
                            onSelectRef={handleSelectRef}
                            onSwitchBranch={handleSwitchBranch}
                            switching={switchingBranch}
                          />
                        </ResizablePanel>
                        <ResizableHandle aria-label="调整分支栏宽度" className="hover:bg-ring" />
                      </>
                    )}
                    <ResizablePanel defaultSize={prefs.branchesOpen ? "48" : "60"} minSize="28">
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
                              : "读取提交记录失败。"
                            : undefined
                        }
                        selectedSha={selectedSha}
                        selectedRef={selectedRef}
                        search={search}
                        onSearchChange={setSearch}
                        onClearRefFilter={() => handleSelectRef("all")}
                        onSelectCommit={handleSelectCommit}
                        onLoadMore={() => void logQuery.fetchNextPage()}
                      />
                    </ResizablePanel>
                    <ResizableHandle aria-label="调整提交详情宽度" className="hover:bg-ring" />
                    <ResizablePanel defaultSize={prefs.branchesOpen ? "34" : "40"} minSize="22">
                      <CodingGitDetail
                        selectedSha={selectedSha}
                        overview={overview}
                        commitDetail={commitDetailQuery.data}
                        detailLoading={commitDetailQuery.isPending || commitDetailQuery.isFetching}
                        detailError={
                          commitDetailQuery.isError
                            ? commitDetailQuery.error instanceof Error
                              ? commitDetailQuery.error.message
                              : "读取提交详情失败。"
                            : undefined
                        }
                        uncommittedFiles={uncommittedFilesQuery.data}
                        uncommittedLoading={
                          uncommittedFilesQuery.isPending || uncommittedFilesQuery.isFetching
                        }
                        uncommittedError={
                          uncommittedFilesQuery.isError
                            ? uncommittedFilesQuery.error instanceof Error
                              ? uncommittedFilesQuery.error.message
                              : "读取未提交文件失败。"
                            : undefined
                        }
                        treeMode={prefs.fileTreeMode}
                        onTreeModeChange={(tree) => setPref("fileTreeMode", tree)}
                        onOpenFile={setActiveFile}
                        onSelectCommit={handleSelectCommit}
                      />
                    </ResizablePanel>
                  </ResizablePanelGroup>
                ) : layoutMode === "medium" ? (
                  <ResizablePanelGroup key="medium" orientation="horizontal">
                    <ResizablePanel defaultSize="58" minSize="32">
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
                              : "读取提交记录失败。"
                            : undefined
                        }
                        selectedSha={selectedSha}
                        selectedRef={selectedRef}
                        search={search}
                        onSearchChange={setSearch}
                        onClearRefFilter={() => handleSelectRef("all")}
                        onSelectCommit={handleSelectCommit}
                        onLoadMore={() => void logQuery.fetchNextPage()}
                        showBranchToggle
                        branchDrawerOpen={drawerOpen}
                        onToggleBranchDrawer={() => setDrawerOpen((open) => !open)}
                      />
                    </ResizablePanel>
                    <ResizableHandle aria-label="调整提交详情宽度" className="hover:bg-ring" />
                    <ResizablePanel defaultSize="42" minSize="26">
                      <CodingGitDetail
                        selectedSha={selectedSha}
                        overview={overview}
                        commitDetail={commitDetailQuery.data}
                        detailLoading={commitDetailQuery.isPending || commitDetailQuery.isFetching}
                        detailError={
                          commitDetailQuery.isError
                            ? commitDetailQuery.error instanceof Error
                              ? commitDetailQuery.error.message
                              : "读取提交详情失败。"
                            : undefined
                        }
                        uncommittedFiles={uncommittedFilesQuery.data}
                        uncommittedLoading={
                          uncommittedFilesQuery.isPending || uncommittedFilesQuery.isFetching
                        }
                        uncommittedError={
                          uncommittedFilesQuery.isError
                            ? uncommittedFilesQuery.error instanceof Error
                              ? uncommittedFilesQuery.error.message
                              : "读取未提交文件失败。"
                            : undefined
                        }
                        treeMode={prefs.fileTreeMode}
                        onTreeModeChange={(tree) => setPref("fileTreeMode", tree)}
                        onOpenFile={setActiveFile}
                        onSelectCommit={handleSelectCommit}
                      />
                    </ResizablePanel>
                  </ResizablePanelGroup>
                ) : (
                  <ResizablePanelGroup key="narrow" orientation="vertical">
                    <ResizablePanel defaultSize="52" minSize="28">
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
                              : "读取提交记录失败。"
                            : undefined
                        }
                        selectedSha={selectedSha}
                        selectedRef={selectedRef}
                        search={search}
                        onSearchChange={setSearch}
                        onClearRefFilter={() => handleSelectRef("all")}
                        onSelectCommit={handleSelectCommit}
                        onLoadMore={() => void logQuery.fetchNextPage()}
                        showBranchToggle
                        branchDrawerOpen={drawerOpen}
                        onToggleBranchDrawer={() => setDrawerOpen((open) => !open)}
                      />
                    </ResizablePanel>
                    <ResizableHandle aria-label="调整提交树与详情高度" className="hover:bg-ring" />
                    <ResizablePanel defaultSize="48" minSize="25">
                      <CodingGitDetail
                        selectedSha={selectedSha}
                        overview={overview}
                        commitDetail={commitDetailQuery.data}
                        detailLoading={commitDetailQuery.isPending || commitDetailQuery.isFetching}
                        detailError={
                          commitDetailQuery.isError
                            ? commitDetailQuery.error instanceof Error
                              ? commitDetailQuery.error.message
                              : "读取提交详情失败。"
                            : undefined
                        }
                        uncommittedFiles={uncommittedFilesQuery.data}
                        uncommittedLoading={
                          uncommittedFilesQuery.isPending || uncommittedFilesQuery.isFetching
                        }
                        uncommittedError={
                          uncommittedFilesQuery.isError
                            ? uncommittedFilesQuery.error instanceof Error
                              ? uncommittedFilesQuery.error.message
                              : "读取未提交文件失败。"
                            : undefined
                        }
                        treeMode={prefs.fileTreeMode}
                        onTreeModeChange={(tree) => setPref("fileTreeMode", tree)}
                        onOpenFile={setActiveFile}
                        onSelectCommit={handleSelectCommit}
                      />
                    </ResizablePanel>
                  </ResizablePanelGroup>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}

function GitHeaderLabel({ overview }: { overview: GitRepoOverview }) {
  const label = overview.currentBranch
    ? overview.currentBranch
    : overview.headShort
      ? `游离 ${overview.headShort}`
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
