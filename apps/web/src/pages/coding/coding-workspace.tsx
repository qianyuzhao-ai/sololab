import type {
  AgentApi,
  AgentConnectResult,
  AgentPromptInput,
  AgentStatus,
  SessionInfo,
} from "@sololab/desktop/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  Copy,
  Cpu,
  Ellipsis,
  EyeOff,
  FileDiff,
  Folder,
  FolderOpen,
  GitFork,
  Globe,
  LayoutList,
  NotebookText,
  Plus,
  RefreshCw,
  Settings,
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
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Layout, LayoutChangedMeta, PanelImperativeHandle } from "react-resizable-panels";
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
import { Badge } from "../../components/ui/badge.tsx";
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
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";
import {
  pendingConfigOverrides,
  readProjectConfigChoices,
} from "../../lib/coding/agent-config-options.ts";
import { useAgentPromptQueue } from "../../lib/coding/agent-queue.ts";
import { readBrowserPrefs } from "../../lib/coding/browser-prefs.ts";
import { shellQuote } from "../../lib/coding/launch-config.ts";
import {
  attachmentRequests,
  browserRequests,
  composerRequests,
  fileRequests,
  terminalRequests,
} from "../../lib/coding/panel-requests.ts";
import { parseFileLink } from "../../lib/coding/project-files.ts";
import {
  type AgentSessionState,
  type AgentTierInfo,
  applySessionMetadata,
  applySessionUpdate,
  createSessionState,
  extractAgentTier,
  finishLocalTurn,
  finishSessionReplay,
  resetSessionTimeline,
  startLocalTurn,
} from "../../lib/coding/session-reducer.ts";
import { isAgentAuthRequiredError } from "../../lib/coding/use-agent.tsx";
import { fileReveal, pickProject as pickProjectFolder } from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { useShell } from "../app-shell.tsx";
import { useAgentApprovals } from "./coding-approval.tsx";
import { CodingDiffPanel } from "./coding-diff-panel.tsx";
import { CodingMain } from "./coding-main.tsx";
import { CodingNotesPanel } from "./coding-notes-panel.tsx";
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
const CodingBrowserPanel = lazy(() =>
  import("./coding-browser-panel.tsx").then((module) => ({ default: module.CodingBrowserPanel })),
);
const CodingFilesPanel = lazy(() =>
  import("./coding-files-panel.tsx").then((module) => ({ default: module.CodingFilesPanel })),
);

type RightPanel = "diff" | "terminal" | "files" | "browser" | "notes";

const SIDEBAR_WIDTH_KEY = "sololab.coding.sidebarWidth";
const SIDEBAR_WIDTH = { default: 256, min: 220, max: 480 };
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

export type CodingSessionSelection = { sessionId: string; cwd: string; project?: string };

type ActiveSession = {
  sessionId: string;
  cwd: string;
  /** 用户是否是在具体项目里打开的（undefined 表示无项目聊天）。 */
  project?: string;
};

function sessionDisplayTitle(
  session: Pick<SessionInfo, "sessionId" | "title">,
  state?: AgentSessionState,
): string {
  const fromState = state?.title?.trim();
  if (fromState) return fromState;
  const fromInfo = session.title?.trim();
  if (fromInfo) return fromInfo;
  const firstUser = state?.turns[0]?.items.find((item) => item.type === "userMessage");
  const text = firstUser?.blocks
    .filter((block): block is Extract<AgentPromptInput, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join(" ")
    .trim();
  if (text) return text.slice(0, 60);
  return "新会话";
}

export function CodingWorkspace({
  api,
  connectResult,
  agentStatus,
  restoreSession,
  onSessionChange,
  onRestart,
  onAuthRequired,
}: {
  api: AgentApi;
  connectResult: AgentConnectResult;
  agentStatus: AgentStatus;
  restoreSession?: CodingSessionSelection;
  onSessionChange: (selection?: CodingSessionSelection) => void;
  onRestart: () => void;
  onAuthRequired: (message: string) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { sidebarOpen, setSidebarOpen, codingTitlebar } = useShell();

  const [initialSidebarWidth] = useState(readSidebarWidth);
  const sidebarWidth = useRef(initialSidebarWidth);
  const sidebarPanel = useRef<PanelImperativeHandle>(null);
  const rightPanel = useRef<PanelImperativeHandle>(null);
  const [initialSidebarOpen] = useState(sidebarOpen);

  // 本地最近项目（兼容旧 localStorage）+ 主进程持久化的项目目录列表。
  const [localRecent, setLocalRecent] = useState(readRecentProjects);
  const [hiddenProjects, setHiddenProjects] = useState(readHiddenProjects);
  const savedProjectsQuery = useQuery({
    queryKey: ["agent", "projects"],
    queryFn: () => api.listProjects(),
    retry: false,
  });

  const canListSessions = Boolean(connectResult.agentCapabilities?.sessionCapabilities?.list);
  const canLoadSession = Boolean(connectResult.agentCapabilities?.loadSession);
  const canForkSession = Boolean(connectResult.agentCapabilities?.sessionCapabilities?.fork);
  const canCloseSession = Boolean(connectResult.agentCapabilities?.sessionCapabilities?.close);

  // 全局拉一次最近会话用于发现项目与「最近」区域。
  const allSessionsQuery = useQuery({
    queryKey: ["agent", "sessions", "all"],
    enabled: canListSessions,
    queryFn: () => api.listSessions({}),
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });

  const [sessions, setSessions] = useState<Record<string, AgentSessionState>>({});
  const [createdSessions, setCreatedSessions] = useState<SessionInfo[]>([]);
  const [knownTier, setKnownTier] = useState<AgentTierInfo | null>(null);
  const [active, setActive] = useState<ActiveSession>();
  const [draft, setDraft] = useState<{ key: string; project: string | null }>();
  const [boundDraft, setBoundDraft] = useState<{ key: string; sessionId: string }>();
  const [project, setProject] = useState<string | undefined>(() => localRecent[0]);
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(
    () => new Set(localRecent.slice(0, 1)),
  );
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentOpen, setRecentOpen] = useState(true);

  const [loadingSessionId, setLoadingSessionId] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const [restoreTarget] = useState(restoreSession);
  const [restoring, setRestoring] = useState(Boolean(restoreTarget));
  const [busy, setBusy] = useState(false);
  const [pickingProject, setPickingProject] = useState(false);
  const [error, setError] = useState<string>();
  const [closeTarget, setCloseTarget] = useState<SessionInfo>();

  // 右侧面板状态（全部完整保留）。
  const [sessionOpen, setSessionOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [workspaceDiffRequest, setWorkspaceDiffRequest] = useState(0);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [lastTerminalProject, setLastTerminalProject] = useState<string>();
  const [filesOpen, setFilesOpen] = useState(false);
  const [lastFilesProject, setLastFilesProject] = useState<string>();
  const [browserOpen, setBrowserOpen] = useState(false);
  const [lastBrowserProject, setLastBrowserProject] = useState<string>();
  const [notesOpen, setNotesOpen] = useState(false);
  const [rightPanelTitlebar, setRightPanelTitlebar] = useState<HTMLDivElement | null>(null);
  const rightPanelWidth = useRef(0);
  const [rightFullscreen, setRightFullscreen] = useState<RightPanel>();

  const selectionNonce = useRef(0);
  const inFlight = useRef(false);

  const { approvals, respond: respondPermission } = useAgentApprovals(
    api,
    connectResult.pendingPermissions,
    active?.sessionId,
  );
  const promptQueue = useAgentPromptQueue();

  // 订阅 ACP session/update 批量事件流。
  useEffect(
    () =>
      api.onEvents((events) => {
        const updates = events.filter((event) => event.kind === "sessionUpdate");
        if (!updates.length) return;
        const now = Date.now();
        setSessions((current) => {
          let next = current;
          for (const event of updates) {
            const sid = event.notification.sessionId;
            const prev = next[sid] ?? createSessionState();
            const updated = applySessionUpdate(prev, event.notification.update, now);
            if (updated !== prev) {
              if (next === current) next = { ...current };
              next[sid] = updated;
            }
          }
          return next;
        });
      }),
    [api],
  );

  // 同步项目列表默认选中/展开状态。
  const savedProjectPaths = useMemo(
    () => (savedProjectsQuery.data ?? []).map((entry) => entry.path),
    [savedProjectsQuery.data],
  );
  const discoveredSessions = allSessionsQuery.data?.sessions ?? [];
  const hiddenSet = useMemo(() => new Set(hiddenProjects), [hiddenProjects]);

  const projects = useMemo(() => {
    const discoveredCwds = discoveredSessions
      .map((s) => s.cwd)
      .filter((cwd) => cwd.startsWith("/"));
    const merged = [...new Set([...savedProjectPaths, ...localRecent, ...discoveredCwds])];
    return merged.filter((path) => !hiddenSet.has(path));
  }, [savedProjectPaths, localRecent, discoveredSessions, hiddenSet]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 首次拿到项目列表时自动展开第一个项目。
  useEffect(() => {
    if (!project && projects[0]) {
      setProject(projects[0]);
      setExpandedProjects((current) => (current.size ? current : new Set([projects[0] as string])));
    }
  }, [projects]);

  const projectSet = useMemo(() => new Set(projects), [projects]);
  const recentSessions = useMemo(() => {
    const all = [...createdSessions, ...discoveredSessions];
    const deduped = [...new Map(all.map((entry) => [entry.sessionId, entry])).values()];
    return deduped.filter((entry) => !projectSet.has(entry.cwd));
  }, [createdSessions, discoveredSessions, projectSet]);

  // 合并标题栏宽度 CSS 变量。
  useLayoutEffect(() => {
    codingTitlebar?.style.setProperty("--coding-sidebar-width", `${sidebarWidth.current}px`);
    codingTitlebar?.style.setProperty("--coding-right-panel-width", `${rightPanelWidth.current}px`);
  }, [codingTitlebar]);

  function syncSidebarWidth(width: number) {
    sidebarWidth.current = width;
    codingTitlebar?.style.setProperty("--coding-sidebar-width", `${width}px`);
  }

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

  const loadExistingSession = useCallback(
    async (target: CodingSessionSelection, info?: SessionInfo) => {
      const nonce = ++selectionNonce.current;
      setError(undefined);
      setLoadError(undefined);
      setDraft(undefined);
      setActive(target);
      if (target.project) {
        setProject(target.project);
        setExpandedProjects((current) => new Set([...current, target.project as string]));
      }
      onSessionChange(target);

      if (!canLoadSession) {
        setSessions((current) => ({
          ...current,
          [target.sessionId]:
            current[target.sessionId] ??
            createSessionState({
              title: info?.title ?? undefined,
              updatedAt: info?.updatedAt ?? undefined,
            }),
        }));
        return;
      }

      setLoadingSessionId(target.sessionId);
      setSessions((current) => ({
        ...current,
        [target.sessionId]: resetSessionTimeline(
          current[target.sessionId] ??
            createSessionState({
              title: info?.title ?? undefined,
              updatedAt: info?.updatedAt ?? undefined,
            }),
        ),
      }));

      try {
        const loaded = await api.loadSession({ sessionId: target.sessionId, cwd: target.cwd });
        if (selectionNonce.current !== nonce) return;
        const tier = extractAgentTier(loaded._meta);
        if (tier) setKnownTier(tier);
        setSessions((current) => {
          const base = current[target.sessionId] ?? createSessionState();
          return {
            ...current,
            [target.sessionId]: finishSessionReplay(
              applySessionMetadata(base, {
                title: info?.title ?? undefined,
                updatedAt: info?.updatedAt ?? undefined,
                configOptions: loaded.configOptions,
                modes: loaded.modes,
                _meta: loaded._meta,
              }),
            ),
          };
        });
      } catch (err) {
        if (selectionNonce.current !== nonce) return;
        if (isAgentAuthRequiredError(err)) {
          onAuthRequired(err instanceof Error ? err.message : "需要先登录本机 CLI");
          return;
        }
        setLoadError("无法加载该会话历史，请重试或从左侧重新打开。");
      } finally {
        if (selectionNonce.current === nonce) setLoadingSessionId(undefined);
      }
    },
    [api, canLoadSession, onAuthRequired, onSessionChange],
  );

  // 首次挂载尝试恢复上次打开的会话。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 仅在挂载时恢复一次。
  useEffect(() => {
    if (!restoreTarget) return;
    let cancelled = false;
    void loadExistingSession(restoreTarget)
      .catch(() => {
        if (!cancelled) {
          onSessionChange();
          setError("无法恢复上次打开的会话，请从左侧重新打开。");
        }
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function runAction(action: () => Promise<void>, failure: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      if (isAgentAuthRequiredError(err)) {
        onAuthRequired(err instanceof Error ? err.message : "需要先登录本机 CLI");
        return;
      }
      setError(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function pickProject() {
    setPickingProject(true);
    try {
      const path = await pickProjectFolder();
      if (path) {
        await api.addProject(path);
        setLocalRecent((recent) => rememberProject(recent, path));
        setHiddenProjects(readHiddenProjects());
        expandProject(path);
        await queryClient.invalidateQueries({ queryKey: ["agent", "projects"] });
      }
      return path;
    } finally {
      setPickingProject(false);
    }
  }

  async function removeProject(path: string) {
    await api.removeProject(path).catch(() => {});
    setLocalRecent((recent) => forgetProject(recent, path));
    setHiddenProjects(readHiddenProjects());
    setExpandedProjects((paths) => {
      const next = new Set(paths);
      next.delete(path);
      return next;
    });
    await queryClient.invalidateQueries({ queryKey: ["agent", "projects"] });
  }

  function openDraft(path: string | null) {
    selectionNonce.current += 1;
    setLoadingSessionId(undefined);
    setLoadError(undefined);
    setActive(undefined);
    onSessionChange();
    setError(undefined);
    setDraft({ key: `draft-${crypto.randomUUID()}`, project: path });
    if (path) {
      setLocalRecent((recent) => (recent.includes(path) ? recent : rememberProject(recent, path)));
      expandProject(path);
    }
  }

  function selectComposerProject(path: string | null) {
    if (!active && draft) {
      setDraft({ ...draft, project: path });
      if (path) {
        setLocalRecent((recent) =>
          recent.includes(path) ? recent : rememberProject(recent, path),
        );
        expandProject(path);
      }
      return;
    }
    openDraft(path);
  }

  async function createSessionForDraft(
    projectPath: string | null,
    draftKey?: string,
  ): Promise<ActiveSession> {
    const result = await api.newSession(projectPath ? { cwd: projectPath } : {});
    const tier = extractAgentTier(result._meta);
    if (tier) setKnownTier(tier);
    let initialState = createSessionState({
      configOptions: result.configOptions,
      modes: result.modes,
      meta: result._meta,
    });
    // 按项目记住的偏好自动同步模型 / 思考等级 / 模式。
    const overrides = pendingConfigOverrides(
      initialState.configOptions,
      readProjectConfigChoices(projectPath ?? undefined),
    );
    for (const override of overrides) {
      try {
        const updated = await api.setConfigOption({
          sessionId: result.sessionId,
          configId: override.configId,
          value: override.value,
        });
        initialState = applySessionMetadata(initialState, {
          configOptions: updated.configOptions,
        });
      } catch {
        // 单个偏好应用失败不阻断发送。
      }
    }
    const created: SessionInfo = {
      sessionId: result.sessionId,
      cwd: result.cwd,
      title: null,
      updatedAt: new Date().toISOString(),
    };
    setSessions((current) => ({ ...current, [result.sessionId]: initialState }));
    setCreatedSessions((items) => [
      created,
      ...items.filter((i) => i.sessionId !== result.sessionId),
    ]);
    if (draftKey) setBoundDraft({ key: draftKey, sessionId: result.sessionId });
    setDraft(undefined);
    const nextActive: ActiveSession = {
      sessionId: result.sessionId,
      cwd: result.cwd,
      project: projectPath ?? undefined,
    };
    if (projectPath) {
      expandProject(projectPath);
    }
    setActive(nextActive);
    onSessionChange(nextActive);
    void queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
    return nextActive;
  }

  const executePrompt = useCallback(
    async (sessionId: string, blocks: AgentPromptInput[]): Promise<boolean> => {
      const turnId = crypto.randomUUID();
      setSessions((current) => {
        const base = current[sessionId] ?? createSessionState();
        return { ...current, [sessionId]: startLocalTurn(base, { id: turnId, blocks }) };
      });

      try {
        const response = await api.prompt({ sessionId, prompt: blocks });
        setSessions((current) => {
          const base = current[sessionId];
          if (!base) return current;
          return { ...current, [sessionId]: finishLocalTurn(base, turnId, { ok: true, response }) };
        });
        void queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setSessions((current) => {
          const base = current[sessionId];
          if (!base) return current;
          return {
            ...current,
            [sessionId]: finishLocalTurn(base, turnId, { ok: false, error: message }),
          };
        });
        if (isAgentAuthRequiredError(err)) {
          onAuthRequired(message);
        }
        throw err;
      }
    },
    [api, onAuthRequired, queryClient],
  );

  async function handleSendPrompt(blocks: AgentPromptInput[]): Promise<boolean> {
    let target = active;
    if (!target) {
      if (!draft) return false;
      target = await createSessionForDraft(draft.project, draft.key);
    }
    // 拿到 sessionId 后立刻在后台启动 prompt（executePrompt 会先同步写入乐观用户消息与 inProgress 态），
    // 不阻塞输入框清空和回复期间的排队发送。
    void promptQueue.launch(target.sessionId, blocks, executePrompt);
    return true;
  }

  async function forkSession(source?: SessionInfo | ActiveSession) {
    if (!canForkSession) return;
    const target = source ?? active;
    if (!target) return;
    const cwd = target.cwd;
    const targetProject =
      "project" in target ? target.project : projectSet.has(cwd) ? cwd : undefined;
    const result = await api.forkSession({ sessionId: target.sessionId, cwd });
    const tier = extractAgentTier(result._meta);
    if (tier) setKnownTier(tier);
    const created: SessionInfo = {
      sessionId: result.sessionId,
      cwd,
      title: null,
      updatedAt: new Date().toISOString(),
    };
    setCreatedSessions((items) => [created, ...items]);
    await loadExistingSession(
      { sessionId: result.sessionId, cwd, project: targetProject },
      created,
    );
    await queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
  }

  async function closeSession(target: SessionInfo) {
    if (!canCloseSession) return;
    await api.closeSession({ sessionId: target.sessionId });
    setCreatedSessions((items) => items.filter((item) => item.sessionId !== target.sessionId));
    setSessions((current) => {
      const next = { ...current };
      delete next[target.sessionId];
      return next;
    });
    if (active?.sessionId === target.sessionId) {
      setActive(undefined);
      onSessionChange();
    }
    await queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
  }

  // 右侧面板状态派生（与之前完全一致）。
  const currentProject = active ? active.project : draft ? (draft.project ?? undefined) : project;

  // 右侧面板（浏览器报错「发给 AI」、笔记「引用到对话」、文件树「作为上下文附加」）触发时：
  // 如果右侧面板正处于全屏则先退回分栏，如果当前还没有活跃会话或草稿则自动打开新聊天草稿，
  // 返回 false 不截留消息，交由挂载好的 CodingMain 消费并填入输入框。
  const autoDraftContext = useRef({ active, draft, currentProject, openDraft });
  autoDraftContext.current = { active, draft, currentProject, openDraft };
  useEffect(() => {
    const offComposer = composerRequests.subscribe((request) => {
      if (!request.text) return false;
      setRightFullscreen(undefined);
      const ctx = autoDraftContext.current;
      if (!ctx.active && !ctx.draft) {
        ctx.openDraft(request.project ?? ctx.currentProject ?? null);
      }
      return false;
    });
    const offAttachment = attachmentRequests.subscribe((request) => {
      setRightFullscreen(undefined);
      const ctx = autoDraftContext.current;
      if (!ctx.active && !ctx.draft) {
        ctx.openDraft(request.project);
      }
      return false;
    });
    return () => {
      offComposer();
      offAttachment();
    };
  }, []);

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

  const sidebarApplied = useRef(initialSidebarOpen);
  useLayoutEffect(() => {
    const panel = sidebarPanel.current;
    if (!panel || sidebarApplied.current === sidebarOpen) return;
    sidebarApplied.current = sidebarOpen;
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

  function runInTerminal(targetProject: string, title: string, command: string) {
    if (terminalProject !== targetProject) setLastTerminalProject(targetProject);
    terminalRequests.send({ project: targetProject, title, command });
  }

  function openLinksInBrowser(event: MouseEvent) {
    if (!isDesktop || !currentProject || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    const link = (event.target as Element).closest?.("a[href]");
    if (!(link instanceof HTMLAnchorElement) || link.closest("#coding-browser")) return;
    const file = parseFileLink(link.getAttribute("href") ?? "", currentProject);
    if (file !== undefined) {
      event.preventDefault();
      event.stopPropagation();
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

  const activeSessionState = active ? sessions[active.sessionId] : undefined;
  const activeTier = activeSessionState?.tier ?? knownTier;
  const agentDisplayName =
    connectResult.agentInfo?.name || agentStatus.activePreset.name || "ACP Agent";
  const activeInfo = active
    ? (createdSessions.find((s) => s.sessionId === active.sessionId) ??
      discoveredSessions.find((s) => s.sessionId === active.sessionId))
    : undefined;
  const activeTitle = active
    ? sessionDisplayTitle(
        activeInfo ?? { sessionId: active.sessionId, title: null },
        activeSessionState,
      )
    : undefined;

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
    if (current) {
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
    }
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
          void queryClient.invalidateQueries({ queryKey: ["agent", "sessions", path] }),
      },
      {
        key: "forget",
        label: "从列表中移除",
        icon: EyeOff,
        separatorBefore: true,
        disabled: current && Boolean(active),
        onSelect: () => void removeProject(path),
      },
    );
    return actions;
  }

  function sessionActions(info: SessionInfo): RowAction[] {
    const actions: RowAction[] = [];
    if (canForkSession) {
      actions.push({
        key: "fork",
        label: "分叉",
        icon: GitFork,
        onSelect: () => void runAction(() => forkSession(info), "无法分叉会话。"),
      });
    }
    actions.push({
      key: "copy-id",
      label: "复制会话 ID",
      icon: Copy,
      onSelect: () =>
        void navigator.clipboard
          .writeText(info.sessionId)
          .catch(() => setError("无法复制会话 ID。")),
    });
    if (canCloseSession) {
      actions.push({
        key: "close",
        label: "关闭会话",
        icon: Trash2,
        destructive: true,
        separatorBefore: true,
        onSelect: () => setCloseTarget(info),
      });
    }
    return actions;
  }

  const handleOpenSettings = () => {
    void navigate({
      to: "/settings/coding/editor",
      state: { settingsReturnTo: "/" },
    });
  };

  const agentHeader = (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="group/agent min-w-0 w-full justify-start gap-2 hover:bg-foreground/20!"
          title={agentDisplayName}
        >
          <Cpu className="shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">{agentStatus.activePreset.name}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground group-aria-expanded/agent:rotate-180" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="当前 ACP Agent"
        className="w-64 items-start gap-0 px-3 pt-3 pb-2"
      >
        <div className="flex w-full flex-col gap-1 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-medium">{agentDisplayName}</p>
            {connectResult.agentInfo?.version && (
              <span className="text-xs text-muted-foreground">
                v{connectResult.agentInfo.version}
              </span>
            )}
          </div>
          {activeTier && (
            <div className="pt-0.5">
              <Badge variant="secondary">{activeTier.name}</Badge>
            </div>
          )}
          {agentStatus.probe.resolvedPath && (
            <p
              className="truncate font-mono text-xs text-muted-foreground"
              title={agentStatus.probe.resolvedPath}
            >
              {agentStatus.probe.resolvedPath}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            笔记 MCP：{agentStatus.notesMcp.running ? "已连接" : "未启动"}
          </p>
        </div>
        <div className="w-full border-t border-border pt-1">
          <div className="-mx-2.5 flex flex-col">
            <Button
              variant="ghost"
              className="w-full justify-start gap-2 hover:bg-foreground/20!"
              size="sm"
              onClick={onRestart}
            >
              <RefreshCw className="size-3.5" />
              重启 Agent
            </Button>
            <Button
              variant="ghost"
              className="w-full justify-start gap-2 hover:bg-foreground/20!"
              size="sm"
              onClick={handleOpenSettings}
            >
              <Settings className="size-3.5" />
              切换 Agent 设置
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );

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
                {agentHeader}
                <div className="flex flex-col gap-1">
                  <Button
                    variant="ghost"
                    className="w-full justify-start gap-2 hover:bg-foreground/20!"
                    disabled={busy}
                    onClick={() => openDraft(null)}
                  >
                    <SquarePen /> 新聊天
                  </Button>
                </div>
              </header>

              <SidebarSection
                label="项目"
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
                            void queryClient.invalidateQueries({ queryKey: ["agent", "projects"] });
                            void queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
                          }}
                        >
                          <RefreshCw /> 刷新本机项目与会话
                        </DropdownMenuItem>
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
                        void runAction(async () => {
                          await pickProject();
                        }, "无法选择项目目录。")
                      }
                    >
                      <Plus />
                    </Button>
                  </>
                }
              >
                {savedProjectsQuery.isPending && !projects.length && (
                  <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
                    正在读取本机项目…
                  </p>
                )}
                {!savedProjectsQuery.isPending && !projects.length && (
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
                    <ProjectSessions
                      api={api}
                      project={path}
                      canList={canListSessions}
                      created={createdSessions}
                      sessions={sessions}
                      activeId={active?.sessionId}
                      busy={busy}
                      onOpen={(info) =>
                        void loadExistingSession(
                          { sessionId: info.sessionId, cwd: info.cwd, project: path },
                          info,
                        )
                      }
                      actions={sessionActions}
                    />
                  )}
                />
              </SidebarSection>

              <SidebarSection label="最近" open={recentOpen} onOpenChange={setRecentOpen}>
                {allSessionsQuery.isPending && !recentSessions.length ? (
                  <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
                    正在读取会话…
                  </p>
                ) : !recentSessions.length ? (
                  <p className="px-2.5 py-1 text-sm text-muted-foreground">暂无未归属项目的对话</p>
                ) : (
                  <ul aria-label="最近会话" className="flex min-w-0 flex-col gap-1">
                    {recentSessions.map((info) => (
                      <SessionRow
                        key={info.sessionId}
                        title={sessionDisplayTitle(info, sessions[info.sessionId])}
                        active={active?.sessionId === info.sessionId}
                        disabled={busy}
                        actions={sessionActions(info)}
                        onOpen={() =>
                          void loadExistingSession(
                            { sessionId: info.sessionId, cwd: info.cwd, project: undefined },
                            info,
                          )
                        }
                      />
                    ))}
                  </ul>
                )}
              </SidebarSection>
            </div>
          </aside>
        </CodingSidebarPanel>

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
          <div className="flex min-w-0 flex-1">
            <CodingMain
              key={
                active && boundDraft?.sessionId === active.sessionId
                  ? boundDraft.key
                  : (active?.sessionId ?? draft?.key ?? project)
              }
              api={api}
              agentName={agentDisplayName}
              capabilities={connectResult.agentCapabilities}
              notesMcp={agentStatus.notesMcp}
              project={currentProject}
              projectMenuDisabled={busy}
              projects={projects}
              onSelectProject={selectComposerProject}
              onChooseProject={() =>
                void runAction(async () => {
                  const path = await pickProject();
                  if (path) selectComposerProject(path);
                }, "无法选择项目目录。")
              }
              sessionId={active?.sessionId}
              sessionState={activeSessionState}
              loading={Boolean(active && loadingSessionId === active.sessionId)}
              restoring={restoring}
              loadError={loadError}
              onRetryLoad={active ? () => void loadExistingSession(active, activeInfo) : undefined}
              error={error}
              approvals={approvals}
              onRespondPermission={respondPermission}
              queuedPrompts={promptQueue.queue.filter(
                (entry) => entry.sessionId === active?.sessionId,
              )}
              onQueuePrompt={promptQueue.enqueue}
              onRemoveQueuedPrompt={promptQueue.remove}
              onRetryQueuedPrompt={(id) => {
                promptQueue.retry(id);
                if (active) void promptQueue.drain(active.sessionId, executePrompt);
              }}
              onSendPrompt={handleSendPrompt}
              onConfigOptionsUpdated={(sid, configOptions) =>
                setSessions((current) => ({
                  ...current,
                  [sid]: applySessionMetadata(current[sid] ?? createSessionState(), {
                    configOptions,
                  }),
                }))
              }
              onModeUpdated={(sid, modeId) =>
                setSessions((current) => {
                  const prev = current[sid];
                  if (!prev) return current;
                  return {
                    ...current,
                    [sid]: applySessionUpdate(prev, {
                      sessionUpdate: "current_mode_update",
                      currentModeId: modeId,
                    }),
                  };
                })
              }
              onAuthRequired={onAuthRequired}
              canCreateDraft={Boolean(!active && draft)}
              onSlashAction={async (action) => {
                if (action === "new") openDraft(currentProject ?? null);
                else if (action === "fork") await forkSession();
                else if (action === "diff") {
                  showRightPanel("diff");
                  setWorkspaceDiffRequest((count) => count + 1);
                }
              }}
            />
            {sessionOpen && (
              <CodingSessionPanel
                className="w-80 shrink-0 border-l border-border"
                project={currentProject}
                sessionId={active?.sessionId}
                sessionState={activeSessionState}
                notesMcp={agentStatus.notesMcp}
                agentName={agentDisplayName}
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

      <AlertDialog
        open={Boolean(closeTarget)}
        onOpenChange={(open) => {
          if (!open) setCloseTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>关闭会话？</AlertDialogTitle>
            <AlertDialogDescription>
              「
              {closeTarget ? sessionDisplayTitle(closeTarget, sessions[closeTarget.sessionId]) : ""}
              」将被关闭。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (closeTarget) void runAction(() => closeSession(closeTarget), "无法关闭会话。");
              }}
            >
              关闭会话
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

function ProjectSessions({
  api,
  project,
  canList,
  created,
  sessions,
  activeId,
  busy,
  onOpen,
  actions,
}: {
  api: AgentApi;
  project: string;
  canList: boolean;
  created: SessionInfo[];
  sessions: Record<string, AgentSessionState>;
  activeId?: string;
  busy: boolean;
  onOpen: (info: SessionInfo) => void;
  actions: (info: SessionInfo) => RowAction[];
}) {
  const list = useQuery({
    queryKey: ["agent", "sessions", project],
    enabled: canList,
    queryFn: () => api.listSessions({ cwd: project }),
    refetchOnWindowFocus: true,
    retry: false,
  });

  const listed = list.data?.sessions ?? [];
  const local = created.filter(
    (entry) => entry.cwd === project && !listed.some((item) => item.sessionId === entry.sessionId),
  );
  const merged = [
    ...new Map([...local, ...listed].map((entry) => [entry.sessionId, entry])).values(),
  ];

  return (
    <>
      {canList && list.isPending && (
        <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
          正在读取会话…
        </p>
      )}
      {canList && list.isError && (
        <div className="flex flex-col items-start gap-1">
          <p role="alert" className="text-sm text-destructive">
            无法读取会话。
          </p>
          <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
            重试
          </Button>
        </div>
      )}
      {(!canList || list.isSuccess) && !merged.length && (
        <p className="px-2.5 py-1 text-sm text-muted-foreground">此项目还没有会话</p>
      )}
      <ul aria-label="项目会话" className="flex flex-col gap-1">
        {merged.map((info) => (
          <SessionRow
            key={info.sessionId}
            title={sessionDisplayTitle(info, sessions[info.sessionId])}
            active={activeId === info.sessionId}
            indent
            disabled={busy}
            actions={actions(info)}
            onOpen={() => onOpen(info)}
          />
        ))}
      </ul>
    </>
  );
}

function SessionRow({
  title,
  active,
  indent,
  disabled,
  actions,
  onOpen,
}: {
  title: string;
  active: boolean;
  indent?: boolean;
  disabled: boolean;
  actions: RowAction[];
  onOpen: () => void;
}) {
  return (
    <li className={indent ? "min-w-0 pl-4" : "min-w-0"}>
      <RowContextMenu actions={actions} disabled={disabled}>
        <div
          className={`group/thread flex min-w-0 items-center rounded-lg ${
            active
              ? "bg-accent text-accent-foreground hover:bg-foreground/25 has-[[data-state=open]]:bg-foreground/25"
              : "hover:bg-foreground/20 has-[[data-state=open]]:bg-foreground/20"
          }`}
        >
          <Button
            variant="ghost"
            className="min-w-0 flex-1 justify-start hover:bg-transparent!"
            disabled={disabled}
            aria-current={active ? "page" : undefined}
            title={title}
            onClick={onOpen}
          >
            <span className="truncate">{title}</span>
          </Button>
          {actions.length > 0 && (
            <div className="flex shrink-0 items-center pr-1 opacity-0 group-hover/thread:opacity-100 has-[:focus-visible]:opacity-100 has-[[data-state=open]]:opacity-100">
              <RowMenuButton actions={actions} label={`${title}的操作`} disabled={disabled} />
            </div>
          )}
        </div>
      </RowContextMenu>
    </li>
  );
}
