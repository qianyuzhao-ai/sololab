import type { CodexClient, v2 } from "@sololab/codex-protocol";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import {
  Archive,
  Ellipsis,
  FileDiff,
  Folder,
  FolderOpen,
  Globe,
  LayoutList,
  Plus,
  RefreshCw,
  SquarePen,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  lazy,
  type MouseEvent,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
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
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";
import { readBrowserPrefs } from "../../lib/coding/browser-prefs.ts";
import { shellQuote } from "../../lib/coding/launch-config.ts";
import { rememberThreadServiceTier } from "../../lib/coding/model-choice.ts";
import {
  browserRequests,
  fileRequests,
  terminalRequests,
} from "../../lib/coding/panel-requests.ts";
import { parseFileLink } from "../../lib/coding/project-files.ts";
import { readProjectSafetyMode, threadSafety } from "../../lib/coding/project-safety.ts";
import { retryCodexBusy } from "../../lib/coding/retry-busy.ts";
import { type CodingTurn, reduceThread } from "../../lib/coding/thread-reducer.ts";
import { useTurnQueue } from "../../lib/coding/turn-queue.ts";
import { isDesktop } from "../../lib/platform.ts";
import { useShell } from "../chat/app-shell.tsx";
import { useCodingApprovals, useGuardianDenials } from "./coding-approval.tsx";
import { CodingDiffPanel } from "./coding-diff-panel.tsx";
import { CodingMain } from "./coding-main.tsx";
import { CodingQuestionnaire } from "./coding-questionnaire.tsx";
import { CodingSessionPanel } from "./coding-session-panel.tsx";
import {
  ProjectPicker,
  projectName,
  readRecentProjects,
  rememberProject,
} from "./project-picker.tsx";

const CodingTerminal = lazy(() => import("./coding-terminal.tsx"));
type RightPanel = "diff" | "terminal" | "files" | "browser";
// 编辑器（CodeMirror）比较大，打开文件面板时再加载。
const CodingBrowserPanel = lazy(() =>
  import("./coding-browser-panel.tsx").then((module) => ({ default: module.CodingBrowserPanel })),
);
const CodingFilesPanel = lazy(() =>
  import("./coding-files-panel.tsx").then((module) => ({ default: module.CodingFilesPanel })),
);

const SIDEBAR_WIDTH_KEY = "sololab.coding.sidebarWidth";
const PROJECTLESS_KEY = "sololab.coding.projectlessThreadIds";
const SIDEBAR_WIDTH = { default: 256, min: 220, max: 480 };

function readSidebarWidth() {
  try {
    const width = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (width >= SIDEBAR_WIDTH.min && width <= SIDEBAR_WIDTH.max) return width;
  } catch {
    // 存储不可用时用默认宽度。
  }
  return SIDEBAR_WIDTH.default;
}

function threadTitle(thread: v2.Thread) {
  return thread.name?.trim() || thread.preview.trim() || "新会话";
}

function readProjectlessIds(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PROJECTLESS_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export type CodingSessionSelection = { threadId: string; project?: string };

async function resumeThread(client: CodexClient, selection: CodingSessionSelection) {
  const mode = readProjectSafetyMode(selection.project);
  const response = await retryCodexBusy(() =>
    client.request<v2.ThreadResumeResponse>("thread/resume", {
      threadId: selection.threadId,
      excludeTurns: true,
      ...threadSafety(mode),
    }),
  );
  rememberThreadServiceTier(response.thread.id, response.serviceTier);
  return response.thread;
}

export function CodexProjects({
  client,
  account,
  restoreThread,
  onThreadChange,
}: {
  client: CodexClient;
  account: ReactNode;
  restoreThread?: CodingSessionSelection;
  onThreadChange: (selection?: CodingSessionSelection) => void;
}) {
  const { sidebarOpen, codingTitlebar } = useShell();
  const [initialSidebarWidth] = useState(readSidebarWidth);
  const sidebarWidth = useRef(initialSidebarWidth);
  const [recentProjects, setRecentProjects] = useState(readRecentProjects);
  const [project, setProject] = useState(recentProjects[0]);
  const [expandedProjects, setExpandedProjects] = useState(
    () => new Set(recentProjects.slice(0, 1)),
  );
  const [diffOpen, setDiffOpen] = useState(false);
  // 会话栏紧挨在对话区右边、右侧面板左边，单独开关，跟右侧面板互不影响。
  const [sessionOpen, setSessionOpen] = useState(false);

  // /diff 每用一次加一，让改动面板重新挂载并切到「工作区改动」。
  const [workspaceDiffRequest, setWorkspaceDiffRequest] = useState(0);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [lastTerminalProject, setLastTerminalProject] = useState<string>();
  // 文件面板跟终端一样，关掉后保持挂载，打开的文件和没保存的修改都还在。
  const [filesOpen, setFilesOpen] = useState(false);
  const [lastFilesProject, setLastFilesProject] = useState<string>();
  // 内置浏览器也一样：关掉面板时标签页和原生 WebView 都留着。
  const [browserOpen, setBrowserOpen] = useState(false);
  const [lastBrowserProject, setLastBrowserProject] = useState<string>();
  const [rightPanelRestoreWidth, setRightPanelRestoreWidth] = useState<number>();
  const [rightPanelTitlebar, setRightPanelTitlebar] = useState<HTMLDivElement | null>(null);
  const rightPanelWidth = useRef(0);
  const [rightFullscreen, setRightFullscreen] = useState<RightPanel>();
  const [active, setActive] = useState<v2.Thread>();
  const [restoreTarget] = useState(restoreThread);
  const [restoring, setRestoring] = useState(Boolean(restoreTarget));
  const approvals = useCodingApprovals(client, active?.id);
  const denials = useGuardianDenials(client, active?.id);
  const turnQueue = useTurnQueue(client);
  const [threadNames, setThreadNames] = useState<Record<string, string>>({});
  const [started, setStarted] = useState<v2.Thread[]>([]);
  const [localProjectlessIds, setLocalProjectlessIds] = useState(readProjectlessIds);
  const [archived, setArchived] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentOpen, setRecentOpen] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<v2.Thread>();
  const [busy, setBusy] = useState(false);
  const [pickingProject, setPickingProject] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const threadSelection = useRef(0);
  const queryClient = useQueryClient();
  const [questions, setQuestions] = useState<
    {
      id: string | number;
      params: v2.ToolRequestUserInputParams;
      answer: (response: v2.ToolRequestUserInputResponse) => boolean;
    }[]
  >([]);
  useEffect(() => {
    const pending = new Map<
      string | number,
      (response: v2.ToolRequestUserInputResponse) => boolean
    >();
    const unregister = client.handle("item/tool/requestUserInput", (params, id) => {
      if (!params.questions.length) return { answers: {} };
      return new Promise<v2.ToolRequestUserInputResponse>((resolve) => {
        const answer = (response: v2.ToolRequestUserInputResponse) => {
          if (!pending.delete(id)) return false;
          setQuestions((current) => current.filter((request) => request.id !== id));
          resolve(response);
          return true;
        };
        pending.set(id, answer);
        setQuestions((current) => [...current, { id, params, answer }]);
      });
    });
    const unsubscribe = client.on("serverRequest/resolved", ({ requestId }) => {
      pending.get(requestId)?.({ answers: {} });
    });
    return () => {
      unregister();
      unsubscribe();
      for (const answer of pending.values()) answer({ answers: {} });
    };
  }, [client]);
  useLayoutEffect(() => {
    codingTitlebar?.style.setProperty("--coding-sidebar-width", `${sidebarWidth.current}px`);
    codingTitlebar?.style.setProperty("--coding-right-panel-width", `${rightPanelWidth.current}px`);
  }, [codingTitlebar]);

  function syncSidebarWidth(width: number) {
    sidebarWidth.current = width;
    codingTitlebar?.style.setProperty("--coding-sidebar-width", `${width}px`);
  }
  useEffect(
    () =>
      client.onAny((event) => {
        if (event.method === "thread/tokenUsage/updated") {
          const { threadId, tokenUsage } = event.params;
          queryClient.setQueryData(["codex", "thread-token-usage", threadId], tokenUsage);
          return;
        }
        if (event.method === "thread/name/updated") {
          const { threadId, threadName } = event.params;
          setThreadNames((names) => ({ ...names, [threadId]: threadName?.trim() ?? "" }));
          return;
        }
        const params = event.params;
        if (!params || !("threadId" in params) || typeof params.threadId !== "string") return;
        const { threadId } = params;
        queryClient.setQueryData<CodingTurn[]>(["codex", "thread-live", threadId], (previous) => {
          const base = previous ?? [];
          const next = reduceThread(base, event);
          return next === base ? previous : next;
        });
        if (event.method === "turn/completed") {
          setStarted((threads) => threads.filter((thread) => thread.id !== threadId));
          void queryClient.invalidateQueries({ queryKey: ["codex", "threads"] });
          void queryClient.invalidateQueries({ queryKey: ["codex", "project-discovery"] });
        }
      }),
    [client, queryClient],
  );
  useEffect(() => {
    if (!restoreTarget) return;
    const selection = ++threadSelection.current;
    const { threadId, project } = restoreTarget;
    const liveKey = ["codex", "thread-live", threadId];
    // 清理断线前停留在运行中的快照，恢复后的事件会写入同一个缓存。
    queryClient.removeQueries({ queryKey: liveKey, exact: true });
    void resumeThread(client, restoreTarget)
      .then((thread) => {
        if (selection !== threadSelection.current) return;
        queryClient.removeQueries({ queryKey: ["codex", "thread-preview", threadId], exact: true });
        if (project) {
          setProject(thread.cwd);
          setExpandedProjects((current) => new Set([...current, thread.cwd]));
        }
        setActive(thread);
        onThreadChange({ threadId: thread.id, project: project ? thread.cwd : undefined });
      })
      .catch(() => {
        if (selection === threadSelection.current) {
          setError("无法恢复断线前的会话，请从左栏重新打开。");
        }
      })
      .finally(() => {
        if (selection === threadSelection.current) setRestoring(false);
      });
    return () => {
      threadSelection.current += 1;
    };
  }, [client, onThreadChange, queryClient, restoreTarget]);

  const discovery = useInfiniteQuery({
    queryKey: ["codex", "project-discovery"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      client.request<v2.ThreadListResponse>("thread/list", {
        limit: 100,
        sortKey: "updated_at",
        cursor: pageParam,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });
  const projectless = useQuery({
    queryKey: ["codex", "projectless-thread-ids"],
    queryFn: () => invoke<string[]>("codex_list_projectless_threads"),
    refetchOnWindowFocus: true,
    retry: false,
  });
  const projectlessIds = new Set([...(projectless.data ?? []), ...localProjectlessIds]);
  const discovered = discovery.data?.pages.flatMap((page) => page.data) ?? [];
  const recentThreads = [
    ...new Map(
      [...started, ...discovered]
        .filter((thread) => projectlessIds.has(thread.id))
        .map((thread) => [thread.id, thread]),
    ).values(),
  ];
  const projects = [
    ...new Set([
      ...recentProjects,
      ...(projectless.isPending
        ? []
        : discovered
            .filter((thread) => !projectlessIds.has(thread.id) && thread.cwd.startsWith("/"))
            .map((thread) => thread.cwd)),
    ]),
  ];
  function expandProject(path: string) {
    setProject(path);
    setExpandedProjects((paths) => new Set([...paths, path]));
  }

  function toggleProject(path: string) {
    if (!expandedProjects.has(path)) {
      expandProject(path);
      return;
    }
    setExpandedProjects((paths) => {
      const next = new Set(paths);
      next.delete(path);
      return next;
    });
  }

  async function run(action: () => Promise<void>, failure: string) {
    if (inFlight.current) return;
    threadSelection.current += 1;
    setRestoring(false);
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function openThread(thread: v2.Thread, isNew = false) {
    if (inFlight.current) return;
    const selection = ++threadSelection.current;
    setRestoring(false);
    if (thread.id === active?.id) return;
    const project = projectlessIds.has(thread.id) ? undefined : thread.cwd;
    setError(undefined);
    try {
      const selected = isNew
        ? thread
        : await resumeThread(client, { threadId: thread.id, project });
      if (selection !== threadSelection.current) return;
      if (project) setProject(selected.cwd);
      setActive(selected);
      onThreadChange({ threadId: selected.id, project: project ? selected.cwd : undefined });
    } catch {
      if (selection === threadSelection.current) setError("无法打开会话。");
    }
  }

  async function changeThread(
    thread: v2.Thread,
    method: "thread/archive" | "thread/unarchive" | "thread/delete",
  ) {
    await client.request(method, { threadId: thread.id });
    setStarted((items) => items.filter((item) => item.id !== thread.id));
    if (active?.id === thread.id) {
      setActive(undefined);
      onThreadChange();
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["codex", "threads", thread.cwd] }),
      queryClient.invalidateQueries({ queryKey: ["codex", "project-discovery"] }),
    ]);
  }

  async function pickProject() {
    setPickingProject(true);
    try {
      const path = await invoke<string | null>("codex_pick_project");
      if (path) {
        setRecentProjects((recent) => rememberProject(recent, path));
        expandProject(path);
        setArchived(false);
      }
      return path;
    } finally {
      setPickingProject(false);
    }
  }

  function markProjectless(threadId: string) {
    const next = [...new Set([...readProjectlessIds(), ...localProjectlessIds, threadId])];
    setLocalProjectlessIds(next);
    try {
      localStorage.setItem(PROJECTLESS_KEY, JSON.stringify(next));
    } catch {
      // 当前窗口仍可识别这条会话。
    }
    setRecentOpen(true);
  }

  /** /fork：从当前会话分叉出一个新会话，带着完整历史，再切过去。 */
  async function forkThread() {
    if (!active) return;
    const cwd = currentProject;
    const { thread, serviceTier } = await client.request<v2.ThreadForkResponse>("thread/fork", {
      threadId: active.id,
      ...threadSafety(readProjectSafetyMode(cwd)),
    });
    rememberThreadServiceTier(thread.id, serviceTier);
    if (!cwd) markProjectless(thread.id);
    await openThread(thread);
    await queryClient.invalidateQueries({ queryKey: ["codex", "threads", thread.cwd] });
  }

  async function startThread(path: string | null | undefined = project) {
    const cwd = path === undefined ? await pickProject() : path;
    if (cwd === null && path !== null) return;
    const mode = readProjectSafetyMode(cwd ?? undefined);
    const { thread, serviceTier } = await client.request<v2.ThreadStartResponse>("thread/start", {
      cwd,
      ...threadSafety(mode),
    });
    rememberThreadServiceTier(thread.id, serviceTier);
    if (cwd) {
      if (thread.cwd !== cwd) setRecentProjects((recent) => rememberProject(recent, thread.cwd));
      expandProject(thread.cwd);
    } else {
      markProjectless(thread.id);
    }
    setArchived(false);
    setStarted((items) => [thread, ...items]);
    setActive(thread);
    onThreadChange({ threadId: thread.id, project: cwd ? thread.cwd : undefined });
    await queryClient.invalidateQueries({ queryKey: ["codex", "threads", thread.cwd] });
  }

  const activeQuestions = questions.filter(({ params }) => params.threadId === active?.id);
  const currentProject = active
    ? projectlessIds.has(active.id) ||
      (restoreTarget?.threadId === active.id && !restoreTarget.project)
      ? undefined
      : active.cwd
    : project;
  const visibleTerminalProject = terminalOpen ? currentProject : undefined;
  const terminalProject = visibleTerminalProject ?? lastTerminalProject;
  const terminalVisible = Boolean(visibleTerminalProject);
  useLayoutEffect(() => {
    if (visibleTerminalProject) setLastTerminalProject(visibleTerminalProject);
  }, [visibleTerminalProject]);
  const visibleFilesProject = filesOpen ? currentProject : undefined;
  const filesProject = visibleFilesProject ?? lastFilesProject;
  const filesVisible = Boolean(visibleFilesProject);
  useLayoutEffect(() => {
    if (visibleFilesProject) setLastFilesProject(visibleFilesProject);
  }, [visibleFilesProject]);
  const visibleBrowserProject = browserOpen ? currentProject : undefined;
  const browserProject = visibleBrowserProject ?? lastBrowserProject;
  const browserVisible = Boolean(visibleBrowserProject);
  useLayoutEffect(() => {
    if (visibleBrowserProject) setLastBrowserProject(visibleBrowserProject);
  }, [visibleBrowserProject]);
  const rightPanelVisible = diffOpen || terminalVisible || filesVisible || browserVisible;
  const hasRightPanel =
    diffOpen || Boolean(terminalProject) || Boolean(filesProject) || Boolean(browserProject);
  const expandedPanel =
    (rightFullscreen === "diff" && diffOpen) ||
    (rightFullscreen === "terminal" && terminalVisible) ||
    (rightFullscreen === "files" && filesVisible) ||
    (rightFullscreen === "browser" && browserVisible)
      ? rightFullscreen
      : undefined;
  const rightExpanded = Boolean(expandedPanel);
  const dockRightPanelTitlebar = rightPanelVisible && !rightExpanded;

  function toggleRightFullscreen(panel: RightPanel) {
    setRightFullscreen((expanded) => (expanded === panel ? undefined : panel));
  }

  function hideRightPanel() {
    if (!rightExpanded && rightPanelWidth.current > 0) {
      setRightPanelRestoreWidth(rightPanelWidth.current);
    }
    setTerminalOpen(false);
    setFilesOpen(false);
    setBrowserOpen(false);
    setDiffOpen(false);
    setRightFullscreen(undefined);
  }

  function showRightPanel(panel: RightPanel) {
    setTerminalOpen(panel === "terminal");
    setFilesOpen(panel === "files");
    setBrowserOpen(panel === "browser");
    setDiffOpen(panel === "diff");
    setRightFullscreen(undefined);
  }

  const activeTitle = active
    ? (
        threadNames[active.id] ??
        discovered.find((thread) => thread.id === active.id)?.name ??
        active.name
      )?.trim()
    : undefined;

  // 浏览器要启动服务：让终端（没开过就先在后台挂上）新开一个标签去跑。
  function runInTerminal(project: string, title: string, command: string) {
    if (terminalProject !== project) setLastTerminalProject(project);
    terminalRequests.send({ project, title, command });
  }

  // 对话里点链接：指向项目文件的（比如 `src/a.ts:12`）在文件面板打开；
  // 「在内置浏览器中打开链接」开着时，http 链接改在内置浏览器里开。
  function openLinksInBrowser(event: MouseEvent) {
    if (!isDesktop || !currentProject || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    const link = (event.target as Element).closest?.("a[href]");
    if (!(link instanceof HTMLAnchorElement) || link.closest("#coding-browser")) return;
    // 看原始的 href：相对路径会被浏览器补成 http://localhost/... ，不能看 link.href。
    const file = parseFileLink(link.getAttribute("href") ?? "", currentProject);
    if (file !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      // 项目外的文件打不开，只拦住，别让主窗口跳走。
      if (!file) return;
      fileRequests.send({ project: currentProject, ...file });
      showRightPanel("files");
      return;
    }
    if (!/^https?:$/.test(link.protocol) || !readBrowserPrefs().openLinksInBrowser) return;
    event.preventDefault();
    event.stopPropagation();
    browserRequests.send({ url: link.href });
    showRightPanel("browser");
  }

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
      onClickCapture={openLinksInBrowser}
    >
      {codingTitlebar &&
        createPortal(
          <div
            className={`flex h-full min-w-0 items-center gap-2 pr-3 ${
              sidebarOpen
                ? dockRightPanelTitlebar
                  ? "absolute inset-y-0 right-[calc(var(--coding-right-panel-width)+var(--sl-space-unit)*1.5+1px)]"
                  : "absolute inset-y-0 right-0"
                : dockRightPanelTitlebar
                  ? "mr-[calc(var(--coding-right-panel-width)+var(--sl-space-unit)*1.5+1px)] flex-1"
                  : "flex-1"
            }`}
            style={
              sidebarOpen
                ? {
                    left: "calc(var(--sl-space-unit) * 10.75 + var(--coding-sidebar-width))",
                  }
                : undefined
            }
            data-tauri-drag-region
          >
            {!sidebarOpen && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="新聊天"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => startThread(active && !currentProject ? null : currentProject),
                        "无法新建会话。",
                      )
                    }
                  >
                    <SquarePen />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>新聊天</TooltipContent>
              </Tooltip>
            )}
            {activeTitle && (
              <>
                <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
                {currentProject && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        className="flex size-7 shrink-0 items-center justify-center"
                        role="img"
                        aria-label={projectName(currentProject)}
                      >
                        <Folder aria-hidden="true" className="size-4" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{projectName(currentProject)}</TooltipContent>
                  </Tooltip>
                )}
                <span className="truncate text-sm font-medium" data-tauri-drag-region>
                  {activeTitle}
                </span>
              </>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto shrink-0 hover:bg-foreground/20! aria-expanded:bg-accent!"
                  aria-label={sessionOpen ? "收起会话面板" : "展开会话面板"}
                  aria-expanded={sessionOpen}
                  aria-controls={sessionOpen ? "coding-session" : undefined}
                  onClick={() => setSessionOpen((open) => !open)}
                >
                  <LayoutList />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{sessionOpen ? "收起会话面板" : "展开会话面板"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 hover:bg-foreground/20! aria-expanded:bg-accent!"
                  aria-label={filesVisible ? "收起文件面板" : "展开文件面板"}
                  aria-expanded={filesVisible}
                  aria-controls={filesProject ? "coding-files" : undefined}
                  disabled={!currentProject}
                  onClick={() => (filesVisible ? hideRightPanel() : showRightPanel("files"))}
                >
                  <FolderOpen />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{filesVisible ? "收起文件面板" : "展开文件面板"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 hover:bg-foreground/20! aria-expanded:bg-accent!"
                  aria-label={browserVisible ? "收起浏览器" : "打开浏览器"}
                  aria-expanded={browserVisible}
                  aria-controls={browserProject ? "coding-browser" : undefined}
                  disabled={!currentProject}
                  onClick={() => (browserVisible ? hideRightPanel() : showRightPanel("browser"))}
                >
                  <Globe />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{browserVisible ? "收起浏览器" : "打开浏览器"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 hover:bg-foreground/20! aria-expanded:bg-accent!"
                  aria-label={diffOpen ? "收起改动面板" : "展开改动面板"}
                  aria-expanded={diffOpen}
                  aria-controls={diffOpen ? "coding-diff" : undefined}
                  onClick={() => (diffOpen ? hideRightPanel() : showRightPanel("diff"))}
                >
                  <FileDiff />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{diffOpen ? "收起改动面板" : "展开改动面板"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 hover:bg-foreground/20! aria-expanded:bg-accent!"
                  aria-label={terminalVisible ? "隐藏终端面板" : "显示终端面板"}
                  aria-expanded={terminalVisible}
                  aria-controls={terminalProject ? "coding-terminal" : undefined}
                  disabled={!currentProject}
                  onClick={() => (terminalVisible ? hideRightPanel() : showRightPanel("terminal"))}
                >
                  <Terminal />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{terminalVisible ? "隐藏终端面板" : "显示终端面板"}</TooltipContent>
            </Tooltip>
          </div>,
          codingTitlebar,
        )}
      {codingTitlebar &&
        dockRightPanelTitlebar &&
        createPortal(
          <div
            ref={setRightPanelTitlebar}
            className="group/tabs absolute inset-y-0 right-1.5 z-10 grid w-[calc(var(--coding-right-panel-width)+1px)] grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-tr-bubble border-l border-border [&>[data-slot=sidebar-header]]:h-full"
            data-horizontal=""
          />,
          codingTitlebar,
        )}
      <ResizablePanelGroup orientation="horizontal" className="min-w-0 flex-1">
        {sidebarOpen && (
          <CodingSidebarPanel
            layoutKey={hasRightPanel}
            getWidth={() => sidebarWidth.current}
            onWidthChange={syncSidebarWidth}
          >
            <aside
              inert={rightExpanded}
              aria-label="项目和会话"
              className="flex h-full min-h-0 flex-col bg-sidebar"
            >
              <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto overscroll-y-contain px-3 py-4">
                <header className="flex flex-col gap-3">
                  {account}
                  <Button
                    variant="ghost"
                    className="w-full justify-start gap-2 hover:bg-foreground/20!"
                    disabled={busy}
                    onClick={() => void run(startThread, "无法新建会话，请检查项目目录。")}
                  >
                    <SquarePen /> 新聊天
                  </Button>
                </header>
                <SidebarSection
                  label={archived ? "已归档" : "项目"}
                  open={projectsOpen}
                  onOpenChange={setProjectsOpen}
                  actions={
                    <>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            className="hover:bg-foreground/20! aria-expanded:bg-foreground/20!"
                            aria-label="项目会话选项"
                            disabled={busy}
                          >
                            <Ellipsis />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-max! whitespace-nowrap">
                          <DropdownMenuItem
                            onSelect={() => {
                              void discovery.refetch();
                              void projectless.refetch();
                              void queryClient.invalidateQueries({
                                queryKey: ["codex", "threads"],
                              });
                              if (active)
                                void queryClient.invalidateQueries({
                                  queryKey: ["codex", "thread-preview", active.id],
                                });
                            }}
                          >
                            <RefreshCw /> 刷新本机项目与会话
                          </DropdownMenuItem>
                          {project && (
                            <DropdownMenuItem onSelect={() => setArchived((value) => !value)}>
                              <Archive /> {archived ? "查看项目会话" : "查看归档会话"}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="hover:bg-foreground/20! data-[state=open]:bg-foreground/20! data-[state=open]:opacity-100!"
                        data-state={pickingProject ? "open" : undefined}
                        disabled={busy}
                        aria-label="选择目录"
                        title="添加项目目录"
                        onClick={() =>
                          void run(async () => {
                            await pickProject();
                          }, "无法选择项目目录。")
                        }
                      >
                        <Plus />
                      </Button>
                    </>
                  }
                >
                  {(discovery.isPending || projectless.isPending) && !projects.length && (
                    <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
                      正在读取本机项目…
                    </p>
                  )}
                  {discovery.isError && (
                    <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
                      暂时无法读取本机项目。
                    </p>
                  )}
                  {discovery.isSuccess && !projectless.isPending && !projects.length && (
                    <p className="px-2.5 py-1 text-sm text-muted-foreground">还没有项目</p>
                  )}
                  <ProjectPicker
                    projects={projects}
                    expandedProjects={expandedProjects}
                    disabled={busy}
                    onToggle={toggleProject}
                    onNewThread={(path) =>
                      void run(() => startThread(path), "无法新建会话，请检查项目目录。")
                    }
                    onRefresh={(path) =>
                      void queryClient.invalidateQueries({ queryKey: ["codex", "threads", path] })
                    }
                    onCopyPath={(path) =>
                      void run(() => navigator.clipboard.writeText(path), "无法复制项目路径。")
                    }
                    renderThreads={(path) => (
                      <ProjectThreads
                        client={client}
                        project={path}
                        archived={archived}
                        projectlessIds={projectlessIds}
                        started={started}
                        activeId={active?.id}
                        busy={busy}
                        onOpen={openThread}
                        onArchive={(thread) =>
                          void run(
                            () =>
                              changeThread(
                                thread,
                                archived ? "thread/unarchive" : "thread/archive",
                              ),
                            archived ? "无法恢复会话。" : "无法归档会话。",
                          )
                        }
                        onDelete={setDeleteTarget}
                      />
                    )}
                  />
                </SidebarSection>
                <SidebarSection label="最近" open={recentOpen} onOpenChange={setRecentOpen}>
                  {discovery.isPending || projectless.isPending ? (
                    <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
                      正在读取会话…
                    </p>
                  ) : !recentThreads.length && (discovery.isError || projectless.isError) ? (
                    <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
                      暂时无法读取最近会话。
                    </p>
                  ) : !recentThreads.length ? (
                    <p className="px-2.5 py-1 text-sm text-muted-foreground">
                      暂无未归属项目的对话
                    </p>
                  ) : (
                    <ul aria-label="最近会话" className="flex min-w-0 flex-col gap-1">
                      {recentThreads.map((thread) => (
                        <li key={thread.id} className="min-w-0">
                          <Button
                            variant={active?.id === thread.id ? "secondary" : "ghost"}
                            className="w-full justify-start hover:bg-foreground/20!"
                            aria-pressed={active?.id === thread.id}
                            title={threadTitle(thread)}
                            disabled={busy}
                            onClick={() =>
                              openThread(
                                thread,
                                started.some((item) => item.id === thread.id),
                              )
                            }
                          >
                            <span className="truncate">{threadTitle(thread)}</span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </SidebarSection>
                {discovery.hasNextPage && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={discovery.isFetching}
                    onClick={() => void discovery.fetchNextPage()}
                  >
                    {discovery.isFetchingNextPage ? "正在读取…" : "加载更多本机会话"}
                  </Button>
                )}
              </div>
            </aside>
          </CodingSidebarPanel>
        )}
        {sidebarOpen && (
          <ResizableHandle
            aria-label="调整 Coding 左栏宽度"
            disabled={rightExpanded}
            className="hover:bg-ring"
          />
        )}
        <ResizablePanel id="coding-main" inert={rightExpanded} className="flex min-w-0">
          <CodingMain
            key={active?.id ?? project}
            client={client}
            project={currentProject}
            projectMenuDisabled={busy}
            onStartProjectless={() => void run(() => startThread(null), "无法新建无项目会话。")}
            onChooseProject={() =>
              void run(async () => {
                const path = await pickProject();
                if (path) await startThread(path);
              }, "无法新建会话，请检查项目目录。")
            }
            approvals={approvals}
            denials={denials}
            queuedTurns={turnQueue.queue.filter((entry) => entry.params.threadId === active?.id)}
            onQueueTurn={turnQueue.enqueue}
            onRemoveQueuedTurn={turnQueue.remove}
            onRetryQueuedTurn={turnQueue.retry}
            pendingQuestions={
              activeQuestions.length
                ? activeQuestions.map(({ id, params, answer }) => (
                    <CodingQuestionnaire
                      key={`${typeof id}:${id}`}
                      questions={params.questions}
                      onSubmit={answer}
                    />
                  ))
                : undefined
            }
            thread={active}
            isNew={started.some((thread) => thread.id === active?.id)}
            error={error}
            restoring={restoring}
            onSlashAction={async (action) => {
              if (action === "new") await startThread(currentProject ?? null);
              else if (action === "fork") await forkThread();
              else if (action === "archive" && active) await changeThread(active, "thread/archive");
              else if (action === "diff") {
                showRightPanel("diff");
                setWorkspaceDiffRequest((count) => count + 1);
              }
            }}
          />
          {sessionOpen && (
            <CodingSessionPanel
              className="w-80 shrink-0 border-l border-border"
              client={client}
              project={currentProject}
              threadId={active?.id}
            />
          )}
        </ResizablePanel>
        {hasRightPanel && (
          <>
            <ResizableHandle
              aria-label="调整右侧面板宽度"
              disabled={rightExpanded || !rightPanelVisible}
              className={rightPanelVisible ? "hover:bg-ring" : "hidden"}
            />
            <ResizablePanel
              id="coding-right-sidebar"
              inert={!rightPanelVisible}
              className={
                rightExpanded
                  ? "absolute inset-0 z-10 bg-background"
                  : rightPanelVisible
                    ? undefined
                    : "invisible"
              }
              style={rightExpanded ? { maxWidth: "none", maxHeight: "none" } : undefined}
              defaultSize={rightPanelVisible ? (rightPanelRestoreWidth ?? "45%") : 0}
              minSize={rightPanelVisible ? "240px" : 0}
              maxSize={rightPanelVisible ? "75%" : 0}
              onResize={({ inPixels }) => {
                if (!inPixels) return;
                rightPanelWidth.current = inPixels;
                codingTitlebar?.style.setProperty("--coding-right-panel-width", `${inPixels}px`);
              }}
            >
              {diffOpen && (
                <CodingDiffPanel
                  key={`${currentProject}:${workspaceDiffRequest}`}
                  client={client}
                  project={currentProject}
                  titlebar={dockRightPanelTitlebar ? rightPanelTitlebar : null}
                  expanded={expandedPanel === "diff"}
                  onToggleExpand={() => toggleRightFullscreen("diff")}
                  onClose={hideRightPanel}
                />
              )}
              {browserProject && (
                <div hidden={!browserVisible} className="h-full min-h-0">
                  <Suspense
                    fallback={
                      <p role="status" className="p-3 text-sm text-muted-foreground">
                        正在加载浏览器…
                      </p>
                    }
                  >
                    <CodingBrowserPanel
                      key={browserProject}
                      client={client}
                      project={browserProject}
                      visible={browserVisible}
                      onRunCommand={(title, command) =>
                        runInTerminal(browserProject, title, command)
                      }
                      titlebar={
                        browserVisible && dockRightPanelTitlebar ? rightPanelTitlebar : null
                      }
                      expanded={expandedPanel === "browser"}
                      onToggleExpand={() => toggleRightFullscreen("browser")}
                      onClose={hideRightPanel}
                    />
                  </Suspense>
                </div>
              )}
              {filesProject && (
                <div hidden={!filesVisible} className="h-full min-h-0">
                  <Suspense
                    fallback={
                      <p role="status" className="p-3 text-sm text-muted-foreground">
                        正在加载文件面板…
                      </p>
                    }
                  >
                    <CodingFilesPanel
                      key={filesProject}
                      client={client}
                      project={filesProject}
                      onOpenInTerminal={(dir) => {
                        runInTerminal(
                          filesProject,
                          dir.split("/").filter(Boolean).at(-1) ?? "终端",
                          `cd ${shellQuote(dir)}`,
                        );
                        showRightPanel("terminal");
                      }}
                      titlebar={filesVisible && dockRightPanelTitlebar ? rightPanelTitlebar : null}
                      expanded={expandedPanel === "files"}
                      onToggleExpand={() => toggleRightFullscreen("files")}
                      onClose={hideRightPanel}
                    />
                  </Suspense>
                </div>
              )}
              {terminalProject && (
                <div hidden={!terminalVisible} className="h-full min-h-0">
                  <Suspense
                    fallback={
                      <p role="status" className="p-3 text-sm text-muted-foreground">
                        正在加载终端…
                      </p>
                    }
                  >
                    <CodingTerminal
                      key={terminalProject}
                      project={terminalProject}
                      visible={terminalVisible}
                      titlebar={
                        terminalVisible && dockRightPanelTitlebar ? rightPanelTitlebar : null
                      }
                      expanded={expandedPanel === "terminal"}
                      onToggleExpand={() => toggleRightFullscreen("terminal")}
                      onClose={hideRightPanel}
                    />
                  </Suspense>
                </div>
              )}
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除会话？</AlertDialogTitle>
            <AlertDialogDescription>
              「{deleteTarget ? threadTitle(deleteTarget) : ""}」将从 Codex 会话历史中删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget)
                  void run(() => changeThread(deleteTarget, "thread/delete"), "无法删除会话。");
              }}
            >
              删除会话
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CodingSidebarPanel({
  children,
  layoutKey,
  getWidth,
  onWidthChange,
}: {
  children: ReactNode;
  /** 同一组里的面板有增减时（比如右栏开关）换一个值。 */
  layoutKey: unknown;
  getWidth: () => number;
  onWidthChange: (width: number) => void;
}) {
  // 拖动库在面板增减时会按各面板的 defaultSize 重排。只在挂载时读一次的话，
  // 用户拖过左栏后再开关右栏，左栏会跳回挂载时的宽度。
  // 所以面板增减时把 defaultSize 换成当前宽度；平时不变，免得拖动时反复重新注册面板。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在面板增减时重新读取宽度
  const defaultSize = useMemo(() => `${getWidth()}px`, [layoutKey]);
  return (
    <ResizablePanel
      id="coding-sidebar"
      defaultSize={defaultSize}
      minSize={`${SIDEBAR_WIDTH.min}px`}
      maxSize={`${SIDEBAR_WIDTH.max}px`}
      groupResizeBehavior="preserve-pixel-size"
      onResize={({ inPixels }) => {
        const width = Math.round(inPixels);
        if (width < SIDEBAR_WIDTH.min || width > SIDEBAR_WIDTH.max) return;
        onWidthChange(width);
        try {
          localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
        } catch {
          // 存储不可用时仍然可以拖动。
        }
      }}
    >
      {children}
    </ResizablePanel>
  );
}

function SidebarSection({
  label,
  open,
  onOpenChange,
  actions,
  children,
}: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="flex min-w-0 flex-col gap-1">
      <div className="group/section flex items-center gap-2">
        <h2 className="min-w-0 flex-1">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start px-2.5! text-xs text-muted-foreground hover:bg-transparent! hover:text-muted-foreground! aria-expanded:bg-transparent! aria-expanded:text-muted-foreground!"
            >
              {label}
            </Button>
          </CollapsibleTrigger>
        </h2>
        {actions && (
          <div className="pointer-events-none flex items-center opacity-0 group-hover/section:pointer-events-auto group-hover/section:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 has-[[data-state=open]]:pointer-events-auto has-[[data-state=open]]:opacity-100">
            {actions}
          </div>
        )}
      </div>
      <CollapsibleContent className="flex min-w-0 flex-col gap-1">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function ProjectThreads({
  client,
  project,
  archived,
  projectlessIds,
  started,
  activeId,
  busy,
  onOpen,
  onArchive,
  onDelete,
}: {
  client: CodexClient;
  project: string;
  archived: boolean;
  projectlessIds: ReadonlySet<string>;
  started: v2.Thread[];
  activeId?: string;
  busy: boolean;
  onOpen: (thread: v2.Thread, isNew: boolean) => void;
  onArchive: (thread: v2.Thread) => void;
  onDelete: (thread: v2.Thread) => void;
}) {
  const list = useInfiniteQuery({
    queryKey: ["codex", "threads", project, archived],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      client.request<v2.ThreadListResponse>("thread/list", {
        cwd: project,
        archived,
        limit: 30,
        sortKey: "updated_at",
        cursor: pageParam,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const listed =
    list.data?.pages.flatMap((page) =>
      page.data.filter((thread) => archived || !projectlessIds.has(thread.id)),
    ) ?? [];
  const local = archived
    ? []
    : started.filter(
        (thread) => thread.cwd === project && !listed.some((item) => item.id === thread.id),
      );
  const threads = [...new Map([...local, ...listed].map((thread) => [thread.id, thread])).values()];

  return (
    <>
      {list.isPending && (
        <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
          正在读取会话…
        </p>
      )}
      {list.isError && (
        <div className="flex flex-col items-start gap-1">
          <p role="alert" className="text-sm text-destructive">
            无法读取会话。
          </p>
          <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
            重试
          </Button>
        </div>
      )}
      {list.isSuccess && !threads.length && (
        <p className="px-2.5 py-1 text-sm text-muted-foreground">
          {archived ? "没有归档会话" : "此项目还没有会话"}
        </p>
      )}
      <ul aria-label={archived ? "归档会话" : "项目会话"} className="flex flex-col gap-1">
        {threads.map((thread) => (
          <li
            key={thread.id}
            className={`group/thread flex min-w-0 items-center rounded-lg ${activeId === thread.id ? "bg-accent hover:bg-foreground/25" : "hover:bg-foreground/20"}`}
          >
            <Button
              variant="ghost"
              className="min-w-0 flex-1 justify-start pl-8.5! hover:bg-transparent!"
              aria-pressed={activeId === thread.id}
              title={threadTitle(thread)}
              disabled={busy || archived}
              onClick={() =>
                onOpen(
                  thread,
                  local.some((item) => item.id === thread.id),
                )
              }
            >
              <span className="truncate">{threadTitle(thread)}</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="opacity-0 hover:bg-foreground/20! focus-visible:opacity-100 aria-expanded:bg-foreground/20! aria-expanded:opacity-100 group-hover/thread:opacity-100"
                  disabled={busy || local.some((item) => item.id === thread.id)}
                  aria-label={`${threadTitle(thread)}的操作`}
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onArchive(thread)}>
                  <Archive /> {archived ? "恢复会话" : "归档"}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => onDelete(thread)}>
                  <Trash2 /> 删除
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ul>
      {list.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy || list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? "正在加载…" : "加载更多"}
        </Button>
      )}
    </>
  );
}
