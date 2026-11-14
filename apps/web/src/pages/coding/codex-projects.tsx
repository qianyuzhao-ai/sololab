import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Copy,
  Ellipsis,
  EyeOff,
  FileDiff,
  Folder,
  FolderOpen,
  GitFork,
  Globe,
  LayoutList,
  NotebookText,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  SquarePen,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  lazy,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Layout, LayoutChangedMeta, PanelImperativeHandle } from "react-resizable-panels";
import { Dialog } from "../../components/dialog.tsx";
import { TextField } from "../../components/text-field.tsx";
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
import { recordTurnUsage, type TurnTokenUsage } from "../../lib/coding/token-history.ts";
import { useTurnQueue } from "../../lib/coding/turn-queue.ts";
import {
  fileReveal,
  listProjectlessThreads,
  pickProject as pickProjectFolder,
} from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { useShell } from "../app-shell.tsx";
import { useCodingApprovals, useGuardianDenials } from "./coding-approval.tsx";
import { CodingDiffPanel } from "./coding-diff-panel.tsx";
import { CodingMain } from "./coding-main.tsx";
import { CodingNotesPanel } from "./coding-notes-panel.tsx";
import { CodingPluginsPage } from "./coding-plugins-page.tsx";
import { CodingQuestionnaire } from "./coding-questionnaire.tsx";
import { CodingSessionPanel } from "./coding-session-panel.tsx";
import {
  forgetProject,
  ProjectPicker,
  projectName,
  readHiddenProjects,
  readRecentProjects,
  rememberProject,
} from "./project-picker.tsx";
import { type RowAction, RowContextMenu, RowMenuButton } from "./row-actions.tsx";

const CodingTerminal = lazy(() => import("./coding-terminal.tsx"));
type RightPanel = "diff" | "terminal" | "files" | "browser" | "notes";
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
/** 对话区最窄多宽：会话栏（w-80）在对话区里面，再窄就放不下了。 */
const MAIN_MIN_WIDTH = "320px";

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

async function resumeThread(client: CodexConnection, selection: CodingSessionSelection) {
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
  client: CodexConnection;
  account: ReactNode;
  restoreThread?: CodingSessionSelection;
  onThreadChange: (selection?: CodingSessionSelection) => void;
}) {
  const { sidebarOpen, setSidebarOpen, codingTitlebar } = useShell();
  const [initialSidebarWidth] = useState(readSidebarWidth);
  const sidebarWidth = useRef(initialSidebarWidth);
  // 左栏和右侧面板一直挂在拖动组里，开关只是折叠到 0 宽。
  // 拖动库按「组里有哪些面板」分别记布局，面板一增一减就会套用上次那套旧布局，宽度会跳。
  const sidebarPanel = useRef<PanelImperativeHandle>(null);
  const rightPanel = useRef<PanelImperativeHandle>(null);
  const [initialSidebarOpen] = useState(sidebarOpen);
  const [recentProjects, setRecentProjects] = useState(readRecentProjects);
  // 「从列表中移除」的项目；重新添加同一个目录时 rememberProject 会把它放出来。
  const [hiddenProjects, setHiddenProjects] = useState(readHiddenProjects);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 最近项目变了（添加、移除）就重读隐藏列表。
  useEffect(() => setHiddenProjects(readHiddenProjects()), [recentProjects]);
  const [renameTarget, setRenameTarget] = useState<v2.Thread>();
  // 新聊天的草稿：还没建会话，只记着选了哪个项目（null 是不在项目里）。发第一条消息时才建。
  const [draft, setDraft] = useState<{ key: string; project: string | null }>();
  // 草稿建出会话后，对话区继续用草稿的 key，不重新挂载，正在发的第一条消息不会丢。
  const [boundDraft, setBoundDraft] = useState<{ key: string; threadId: string }>();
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
  // 笔记面板不跟项目走：笔记存在 App 自己的数据里，不属于哪个项目，在哪个会话里都能开。
  const [notesOpen, setNotesOpen] = useState(false);
  const [lastFilesProject, setLastFilesProject] = useState<string>();
  // 内置浏览器也一样：关掉面板时标签页和原生 WebView 都留着。
  const [browserOpen, setBrowserOpen] = useState(false);
  const [lastBrowserProject, setLastBrowserProject] = useState<string>();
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
  // 对话区的位置现在显示「插件」页。对话区只是藏起来，草稿和滚动位置都还在。
  const [pluginsView, setPluginsView] = useState(false);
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
          const { threadId, turnId, tokenUsage } = event.params;
          queryClient.setQueryData(["codex", "thread-token-usage", threadId], tokenUsage);
          // 每一轮的用量也留一份，会话栏画「上下文怎么涨上去的」。
          queryClient.setQueryData<TurnTokenUsage[]>(
            ["codex", "thread-token-history", threadId],
            (history) => recordTurnUsage(history, turnId, tokenUsage),
          );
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
          // 会话可能已经被删掉或归档了，别下次再试着恢复它。
          onThreadChange();
          setError("无法恢复上次打开的会话，请从左栏重新打开。");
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
    queryFn: listProjectlessThreads,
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
  const allProjects = [
    ...new Set([
      ...recentProjects,
      ...(projectless.isPending
        ? []
        : discovered
            .filter((thread) => !projectlessIds.has(thread.id) && thread.cwd.startsWith("/"))
            .map((thread) => thread.cwd)),
    ]),
  ];
  const hiddenSet = new Set(hiddenProjects);
  const projects = allProjects.filter((path) => !hiddenSet.has(path));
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
    setPluginsView(false);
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
      setDraft(undefined);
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
      const path = await pickProjectFolder();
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

  /** 从一个会话分叉出新会话，带着完整历史，再切过去。不传就分叉当前会话（/fork）。 */
  async function forkThread(source: v2.Thread | undefined = active, lastTurnId?: string) {
    if (!source) return;
    const cwd =
      source.id === active?.id
        ? currentProject
        : projectlessIds.has(source.id)
          ? undefined
          : source.cwd;
    const { thread, serviceTier } = await client.request<v2.ThreadForkResponse>("thread/fork", {
      threadId: source.id,
      // 只带到这一轮（含）为止的历史；不给就是整个会话。
      ...(lastTurnId ? { lastTurnId } : {}),
      ...threadSafety(readProjectSafetyMode(cwd)),
    });
    rememberThreadServiceTier(thread.id, serviceTier);
    if (!cwd) markProjectless(thread.id);
    await openThread(thread);
    await queryClient.invalidateQueries({ queryKey: ["codex", "threads", thread.cwd] });
  }

  async function startThread(
    path: string | null | undefined = project,
    draftKey?: string,
  ): Promise<v2.Thread | undefined> {
    const cwd = path === undefined ? await pickProject() : path;
    if (cwd === null && path !== null) return;
    const mode = readProjectSafetyMode(cwd ?? undefined);
    const { thread, serviceTier } = await client.request<v2.ThreadStartResponse>("thread/start", {
      cwd,
      ...threadSafety(mode),
    });
    rememberThreadServiceTier(thread.id, serviceTier);
    if (draftKey) setBoundDraft({ key: draftKey, threadId: thread.id });
    setDraft(undefined);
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
    return thread;
  }

  /** 新聊天：回到空白页，可以换项目，发第一条消息才建会话。path 为 null 是不在项目里。 */
  function openDraft(path: string | null) {
    setPluginsView(false);
    threadSelection.current += 1;
    setActive(undefined);
    onThreadChange();
    setArchived(false);
    setError(undefined);
    setDraft({ key: `draft-${crypto.randomUUID()}`, project: path });
    if (path) {
      setRecentProjects((recent) =>
        recent.includes(path) ? recent : rememberProject(recent, path),
      );
      expandProject(path);
    }
  }

  /** 输入框里换项目：草稿里就只换项目；已经在某个会话里，就开一个那个项目的新聊天。 */
  function selectComposerProject(path: string | null) {
    if (!active && draft) {
      setDraft({ ...draft, project: path });
      if (path) {
        setRecentProjects((recent) =>
          recent.includes(path) ? recent : rememberProject(recent, path),
        );
        expandProject(path);
      }
      return;
    }
    openDraft(path);
  }

  const activeQuestions = questions.filter(({ params }) => params.threadId === active?.id);
  const currentProject = active
    ? projectlessIds.has(active.id) ||
      (restoreTarget?.threadId === active.id && !restoreTarget.project)
      ? undefined
      : active.cwd
    : draft
      ? (draft.project ?? undefined)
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
  const rightPanelVisible =
    diffOpen || terminalVisible || filesVisible || browserVisible || notesOpen;
  const expandedPanel =
    (rightFullscreen === "diff" && diffOpen) ||
    (rightFullscreen === "terminal" && terminalVisible) ||
    (rightFullscreen === "files" && filesVisible) ||
    (rightFullscreen === "browser" && browserVisible) ||
    (rightFullscreen === "notes" && notesOpen)
      ? rightFullscreen
      : undefined;
  const rightExpanded = Boolean(expandedPanel);
  const dockRightPanelTitlebar = rightPanelVisible && !rightExpanded;

  // 开关左栏、右侧面板时，用拖动库自己的折叠/展开，它会记住折叠前的宽度，空出来的地方只给对话区。
  // applied 记的是面板现在实际是开还是关，挂载时已经按 defaultSize 摆好，不用再动。
  const sidebarApplied = useRef(initialSidebarOpen);
  useLayoutEffect(() => {
    const panel = sidebarPanel.current;
    if (!panel || sidebarApplied.current === sidebarOpen) return;
    sidebarApplied.current = sidebarOpen;
    // 左栏按像素记宽度（窗口变宽变窄时它不跟着缩放），所以展开时按记下的像素宽度来。
    if (sidebarOpen) panel.resize(`${sidebarWidth.current}px`);
    else panel.collapse();
  }, [sidebarOpen]);
  const rightApplied = useRef(false);
  const rightOpenedBefore = useRef(false);
  useLayoutEffect(() => {
    const panel = rightPanel.current;
    if (!panel || rightApplied.current === rightPanelVisible) return;
    rightApplied.current = rightPanelVisible;
    if (!rightPanelVisible) panel.collapse();
    else if (rightOpenedBefore.current) panel.expand();
    else panel.resize("45%");
    rightOpenedBefore.current = true;
  }, [rightPanelVisible]);

  /** 用户把左栏或右侧面板拖到底时，拖动库会把它折叠掉；这时把开关状态也改成关。 */
  function syncCollapsedByDrag(layout: Layout, { isUserInteraction }: LayoutChangedMeta) {
    if (!isUserInteraction) return;
    if (sidebarOpen && layout["coding-sidebar"] === 0) {
      sidebarApplied.current = false;
      setSidebarOpen(false);
    }
    if (rightPanelVisible && !rightExpanded && layout["coding-right-sidebar"] === 0) {
      rightApplied.current = false;
      hideRightPanel();
    }
  }

  function toggleRightFullscreen(panel: RightPanel) {
    setRightFullscreen((expanded) => (expanded === panel ? undefined : panel));
  }

  function hideRightPanel() {
    setTerminalOpen(false);
    setFilesOpen(false);
    setBrowserOpen(false);
    setDiffOpen(false);
    setNotesOpen(false);
    setRightFullscreen(undefined);
  }

  function showRightPanel(panel: RightPanel) {
    setTerminalOpen(panel === "terminal");
    setFilesOpen(panel === "files");
    setBrowserOpen(panel === "browser");
    setDiffOpen(panel === "diff");
    setNotesOpen(panel === "notes");
    setRightFullscreen(undefined);
  }

  const activeTitle = active
    ? (
        threadNames[active.id] ??
        discovered.find((thread) => thread.id === active.id)?.name ??
        active.name
      )?.trim()
    : undefined;

  const titleOf = (thread: v2.Thread) => threadNames[thread.id]?.trim() || threadTitle(thread);

  /** 项目行的操作：「…」菜单和右键菜单共用。浏览文件、终端只对当前项目开放（面板跟着当前会话走）。 */
  function projectActions(path: string): RowAction[] {
    const current = path === currentProject;
    const actions: RowAction[] = [
      {
        key: "new",
        label: "新建聊天",
        icon: SquarePen,
        onSelect: () => openDraft(path),
      },
    ];
    if (current)
      actions.push(
        {
          key: "files",
          label: "浏览文件",
          icon: FolderOpen,
          onSelect: () => showRightPanel("files"),
        },
        {
          key: "terminal",
          label: "在终端中打开",
          icon: Terminal,
          disabled: !isDesktop,
          onSelect: () => showRightPanel("terminal"),
        },
      );
    actions.push(
      {
        key: "reveal",
        label: "在 Finder 中显示",
        icon: Folder,
        disabled: !isDesktop,
        separatorBefore: true,
        onSelect: () => void fileReveal(path).catch(() => setError("无法在 Finder 中显示。")),
      },
      {
        key: "copy",
        label: "复制路径",
        icon: Copy,
        onSelect: () =>
          void navigator.clipboard.writeText(path).catch(() => setError("无法复制项目路径。")),
      },
      {
        key: "refresh",
        label: "刷新会话",
        icon: RefreshCw,
        onSelect: () =>
          void queryClient.invalidateQueries({ queryKey: ["codex", "threads", path] }),
      },
      {
        key: "forget",
        label: "从列表中移除",
        icon: EyeOff,
        separatorBefore: true,
        // 当前会话所在的项目先别移除，免得左栏找不到正在看的会话。
        disabled: current && Boolean(active),
        onSelect: () => {
          setRecentProjects((recent) => forgetProject(recent, path));
          setExpandedProjects((paths) => {
            const next = new Set(paths);
            next.delete(path);
            return next;
          });
        },
      },
    );
    return actions;
  }

  /** 会话行的操作：项目里的会话和「最近」里的会话共用。 */
  function threadActions(thread: v2.Thread): RowAction[] {
    if (archived)
      return [
        {
          key: "restore",
          label: "恢复会话",
          icon: ArchiveRestore,
          onSelect: () =>
            void run(() => changeThread(thread, "thread/unarchive"), "无法恢复会话。"),
        },
        {
          key: "delete",
          label: "删除",
          icon: Trash2,
          destructive: true,
          separatorBefore: true,
          onSelect: () => setDeleteTarget(thread),
        },
      ];
    return [
      {
        key: "rename",
        label: "重命名…",
        icon: Pencil,
        onSelect: () => setRenameTarget(thread),
      },
      {
        key: "fork",
        label: "分叉",
        icon: GitFork,
        onSelect: () => void run(() => forkThread(thread), "无法分叉会话。"),
      },
      {
        key: "copy-id",
        label: "复制会话 ID",
        icon: Copy,
        onSelect: () =>
          void navigator.clipboard.writeText(thread.id).catch(() => setError("无法复制会话 ID。")),
      },
      {
        key: "archive",
        label: "归档",
        icon: Archive,
        separatorBefore: true,
        onSelect: () => void run(() => changeThread(thread, "thread/archive"), "无法归档会话。"),
      },
      {
        key: "delete",
        label: "删除",
        icon: Trash2,
        destructive: true,
        onSelect: () => setDeleteTarget(thread),
      },
    ];
  }

  async function renameThread(thread: v2.Thread, name: string) {
    await client.request("thread/name/set", { threadId: thread.id, name });
    setThreadNames((names) => ({ ...names, [thread.id]: name }));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["codex", "threads", thread.cwd] }),
      queryClient.invalidateQueries({ queryKey: ["codex", "project-discovery"] }),
    ]);
  }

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
                  ? "absolute inset-y-0 right-[calc(var(--coding-right-panel-width)+var(--spacing)*1.5+1px)]"
                  : "absolute inset-y-0 right-0"
                : dockRightPanelTitlebar
                  ? "mr-[calc(var(--coding-right-panel-width)+var(--spacing)*1.5+1px)] flex-1"
                  : "flex-1"
            }`}
            style={
              sidebarOpen
                ? {
                    left: "calc(var(--spacing) * 10.75 + var(--coding-sidebar-width))",
                  }
                : undefined
            }
            data-drag-region
          >
            {!sidebarOpen && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="新聊天"
                    disabled={busy}
                    onClick={() => openDraft(null)}
                  >
                    <SquarePen />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>新聊天</TooltipContent>
              </Tooltip>
            )}
            {activeTitle && !pluginsView && (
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
                <span className="truncate text-sm font-medium" data-drag-region>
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
                  aria-label={notesOpen ? "收起笔记面板" : "展开笔记面板"}
                  aria-expanded={notesOpen}
                  aria-controls={notesOpen ? "coding-notes" : undefined}
                  onClick={() => (notesOpen ? hideRightPanel() : showRightPanel("notes"))}
                >
                  <NotebookText />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{notesOpen ? "收起笔记面板" : "展开笔记面板"}</TooltipContent>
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
      <ResizablePanelGroup
        orientation="horizontal"
        className="min-w-0 flex-1"
        onLayoutChanged={syncCollapsedByDrag}
      >
        <CodingSidebarPanel
          panelRef={sidebarPanel}
          defaultWidth={initialSidebarOpen ? initialSidebarWidth : 0}
          onWidthChange={syncSidebarWidth}
        >
          <aside
            inert={rightExpanded || !sidebarOpen}
            aria-label="项目和会话"
            data-surface="sidebar"
            className="flex h-full min-h-0 flex-col bg-sidebar"
          >
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto overscroll-y-contain px-3 py-4">
              <header className="flex flex-col gap-3">
                {account}
                <div className="flex flex-col gap-1">
                  <Button
                    variant="ghost"
                    className="w-full justify-start gap-2 hover:bg-foreground/20!"
                    disabled={busy}
                    onClick={() => openDraft(null)}
                  >
                    <SquarePen /> 新聊天
                  </Button>
                  <Button
                    variant="ghost"
                    className={`w-full justify-start gap-2 ${pluginsView ? "bg-accent hover:bg-foreground/25!" : "hover:bg-foreground/20!"}`}
                    aria-current={pluginsView ? "page" : undefined}
                    onClick={() => setPluginsView(true)}
                  >
                    <Puzzle /> 插件
                  </Button>
                </div>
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
                  onNewThread={(path) => openDraft(path)}
                  actions={projectActions}
                  renderThreads={(path) => (
                    <ProjectThreads
                      client={client}
                      project={path}
                      archived={archived}
                      projectlessIds={projectlessIds}
                      started={started}
                      activeId={pluginsView ? undefined : active?.id}
                      busy={busy}
                      onOpen={openThread}
                      titleOf={titleOf}
                      actions={threadActions}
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
                  <p className="px-2.5 py-1 text-sm text-muted-foreground">暂无未归属项目的对话</p>
                ) : (
                  <ul aria-label="最近会话" className="flex min-w-0 flex-col gap-1">
                    {recentThreads.map((thread) => (
                      <ThreadRow
                        key={thread.id}
                        title={titleOf(thread)}
                        active={!pluginsView && active?.id === thread.id}
                        disabled={busy}
                        actions={threadActions(thread)}
                        onOpen={() =>
                          openThread(
                            thread,
                            started.some((item) => item.id === thread.id),
                          )
                        }
                      />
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
        {/* 面板收起时分隔条留着，只是变成 0 宽且看不见：display:none 会让拖动库算错旁边分隔条的拖动范围。 */}
        <ResizableHandle
          aria-label="调整 Coding 左栏宽度"
          disabled={rightExpanded || !sidebarOpen}
          className={sidebarOpen ? "hover:bg-ring" : "invisible w-0"}
        />
        <ResizablePanel
          id="coding-main"
          inert={rightExpanded}
          minSize={MAIN_MIN_WIDTH}
          className="flex min-w-0 bg-background"
        >
          {pluginsView && (
            <CodingPluginsPage client={client} project={currentProject} threadId={active?.id} />
          )}
          <div className={pluginsView ? "hidden" : "flex min-w-0 flex-1"}>
            <CodingMain
              key={
                active && boundDraft?.threadId === active.id
                  ? boundDraft.key
                  : (active?.id ?? draft?.key ?? project)
              }
              client={client}
              project={currentProject}
              projectMenuDisabled={busy}
              projects={projects}
              onSelectProject={selectComposerProject}
              onChooseProject={() =>
                void run(async () => {
                  const path = await pickProject();
                  if (path) selectComposerProject(path);
                }, "无法选择项目目录。")
              }
              onBranch={(turnId) => run(() => forkThread(active, turnId), "无法分支会话。")}
              onCreateThread={
                !active && draft ? () => startThread(draft.project, draft.key) : undefined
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
                if (action === "new") openDraft(currentProject ?? null);
                else if (action === "fork") await forkThread();
                else if (action === "archive" && active)
                  await changeThread(active, "thread/archive");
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
          </div>
        </ResizablePanel>
        <ResizableHandle
          aria-label="调整右侧面板宽度"
          disabled={rightExpanded || !rightPanelVisible}
          className={rightPanelVisible ? "hover:bg-ring" : "invisible w-0"}
        />
        <ResizablePanel
          id="coding-right-sidebar"
          panelRef={rightPanel}
          inert={!rightPanelVisible}
          className={
            rightExpanded
              ? "absolute inset-0 z-10 bg-background"
              : rightPanelVisible
                ? undefined
                : "invisible"
          }
          style={rightExpanded ? { maxWidth: "none", maxHeight: "none" } : undefined}
          collapsible
          collapsedSize={0}
          defaultSize={0}
          minSize="240px"
          maxSize="75%"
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
                  onRunCommand={(title, command) => runInTerminal(browserProject, title, command)}
                  titlebar={browserVisible && dockRightPanelTitlebar ? rightPanelTitlebar : null}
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
          {notesOpen && (
            <CodingNotesPanel
              titlebar={dockRightPanelTitlebar ? rightPanelTitlebar : null}
              expanded={expandedPanel === "notes"}
              onToggleExpand={() => toggleRightFullscreen("notes")}
              onClose={hideRightPanel}
            />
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
                  titlebar={terminalVisible && dockRightPanelTitlebar ? rightPanelTitlebar : null}
                  expanded={expandedPanel === "terminal"}
                  onToggleExpand={() => toggleRightFullscreen("terminal")}
                  onClose={hideRightPanel}
                />
              </Suspense>
            </div>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>
      <RenameThreadDialog
        thread={renameTarget}
        title={renameTarget ? titleOf(renameTarget) : ""}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(undefined);
        }}
        onRename={renameThread}
      />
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
  panelRef,
  defaultWidth,
  onWidthChange,
}: {
  children: ReactNode;
  panelRef: RefObject<PanelImperativeHandle | null>;
  /** 挂载时的宽度（像素），0 是收起。之后的开关由外面通过 panelRef 折叠、展开。 */
  defaultWidth: number;
  onWidthChange: (width: number) => void;
}) {
  return (
    <ResizablePanel
      id="coding-sidebar"
      panelRef={panelRef}
      collapsible
      collapsedSize={0}
      defaultSize={`${defaultWidth}px`}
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
  titleOf,
  actions,
}: {
  client: CodexConnection;
  project: string;
  archived: boolean;
  projectlessIds: ReadonlySet<string>;
  started: v2.Thread[];
  activeId?: string;
  busy: boolean;
  onOpen: (thread: v2.Thread, isNew: boolean) => void;
  titleOf: (thread: v2.Thread) => string;
  actions: (thread: v2.Thread) => RowAction[];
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
          <ThreadRow
            key={thread.id}
            title={titleOf(thread)}
            active={activeId === thread.id}
            indent
            disabled={busy}
            openDisabled={archived}
            actions={actions(thread)}
            onOpen={() =>
              onOpen(
                thread,
                local.some((item) => item.id === thread.id),
              )
            }
          />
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

/** 左栏里的一条会话：点一下打开；悬停出现「…」，右键也是同一份操作。 */
function ThreadRow({
  title,
  active,
  indent = false,
  disabled,
  openDisabled = false,
  actions,
  onOpen,
}: {
  title: string;
  active: boolean;
  indent?: boolean;
  disabled: boolean;
  openDisabled?: boolean;
  actions: RowAction[];
  onOpen: () => void;
}) {
  return (
    <RowContextMenu actions={actions} disabled={disabled}>
      <li
        className={`group/thread flex min-w-0 items-center rounded-lg has-[[data-state=open]]:bg-foreground/20 ${active ? "bg-accent hover:bg-foreground/25" : "hover:bg-foreground/20"}`}
      >
        <Button
          variant="ghost"
          className={`min-w-0 flex-1 justify-start hover:bg-transparent! ${indent ? "pl-8.5!" : ""}`}
          aria-pressed={active}
          title={title}
          disabled={disabled || openDisabled}
          onClick={onOpen}
        >
          <span className="truncate">{title}</span>
        </Button>
        <RowMenuButton
          actions={actions}
          label={`${title}的操作`}
          disabled={disabled}
          className="mr-1 opacity-0 focus-visible:opacity-100 aria-expanded:opacity-100 group-hover/thread:opacity-100"
        />
      </li>
    </RowContextMenu>
  );
}

/** 重命名会话：Codex 的 thread/name/set。 */
function RenameThreadDialog({
  thread,
  title,
  onOpenChange,
  onRename,
}: {
  thread?: v2.Thread;
  title: string;
  onOpenChange: (open: boolean) => void;
  onRename: (thread: v2.Thread, name: string) => Promise<void>;
}) {
  const [name, setName] = useState(title);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setName(title);
    setError(undefined);
  }, [title]);
  const submit = async () => {
    if (!thread) return;
    const trimmed = name.trim();
    if (!trimmed) return setError("名字不能为空。");
    setSaving(true);
    try {
      await onRename(thread, trimmed);
      onOpenChange(false);
    } catch {
      setError("改名失败，请重试。");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog
      open={Boolean(thread)}
      onOpenChange={onOpenChange}
      size="s"
      title="重命名会话"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="submit" form="rename-thread" disabled={saving}>
            保存
          </Button>
        </>
      }
    >
      <form
        id="rename-thread"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField
          label="名字"
          value={name}
          autoFocus
          onChange={(event) => setName(event.target.value)}
          error={error}
        />
      </form>
    </Dialog>
  );
}
