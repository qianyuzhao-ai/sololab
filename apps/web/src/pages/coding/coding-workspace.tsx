import type {
  AgentApi,
  AgentConnectResult,
  AgentInstanceStatus,
  AgentPresetId,
  AgentPromptInput,
  AgentSessionInfo,
  AgentStatus,
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionModeState,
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
  applyConfigChoicesToTemplate,
  decodeUnifiedModelValue,
  encodeUnifiedModelValue,
  flattenSelectOptions,
  partitionConfigOptions,
  pendingConfigOverrides,
  pendingLegacyModeOverride,
  readProjectAgentPreset,
  readProjectConfigChoices,
  saveProjectAgentPreset,
  saveProjectConfigChoice,
} from "../../lib/coding/agent-config-options.ts";
import { useAgentPromptQueue } from "../../lib/coding/agent-queue.ts";
import { readBrowserPrefs } from "../../lib/coding/browser-prefs.ts";
import {
  clearComposerDraft,
  composerDraftKey,
  formatSessionLoadError,
  isSessionRunning,
  shouldLoadSessionFromServer,
} from "../../lib/coding/composer-drafts.ts";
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
  canonicalProjectPath,
  fetchAllAgentSessions,
  groupProjectsAndSessions,
} from "../../lib/coding/project-grouping.ts";
import {
  type AgentConfigTemplate,
  readAgentConfigTemplate,
  readSessionSnapshot,
  removeSessionSnapshot,
  writeAgentConfigTemplate,
  writeSessionSnapshot,
} from "../../lib/coding/session-cache.ts";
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
import { ProjectPicker, projectName } from "./project-picker.tsx";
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

export type CodingSessionSelection = {
  sessionId: string;
  cwd: string;
  project?: string;
  /** 记住该会话属于哪个 ACP Agent 预设，切换 Agent 后不拿旧 sessionId 去新 Agent 里加载。 */
  presetId?: string;
};

type ActiveSession = {
  sessionId: string;
  cwd: string;
  /** 用户是否是在具体项目里打开的（undefined 表示无项目聊天）。 */
  project?: string;
  /** 该会话归属的 ACP Agent 预设。 */
  presetId?: AgentPresetId;
};

const UNIFIED_MODEL_CONFIG_ID = "__unified_model__";
const UNIFIED_DEFAULT_MODEL_VALUE = "__default__";

function sessionDisplayTitle(
  session: Pick<AgentSessionInfo, "sessionId" | "title">,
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
  defaultDraftProject,
  onSessionChange,
  onRestart,
  onAuthRequired,
}: {
  api: AgentApi;
  connectResult: AgentConnectResult;
  agentStatus: AgentStatus;
  restoreSession?: CodingSessionSelection;
  defaultDraftProject?: string;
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

  // 项目列表与隐藏列表统一由主进程 agent-projects.json 作为唯一数据源。
  const savedProjectsQuery = useQuery({
    queryKey: ["agent", "projects"],
    queryFn: () => api.listProjects(),
    retry: false,
  });

  const enabledAgents: AgentInstanceStatus[] = useMemo(() => {
    if (agentStatus.agents.length > 0) return agentStatus.agents;
    if (connectResult.agents.length > 0) return connectResult.agents;
    return [
      {
        presetId: connectResult.activePreset.id,
        preset: connectResult.activePreset,
        state: agentStatus.state,
        reason: agentStatus.reason,
        probe: agentStatus.probe,
        agentInfo: connectResult.agentInfo,
        agentCapabilities: connectResult.agentCapabilities,
        authMethods: connectResult.authMethods,
      },
    ];
  }, [agentStatus, connectResult]);

  const enabledAgentById = useMemo(
    () => new Map(enabledAgents.map((item) => [item.presetId, item])),
    [enabledAgents],
  );

  const defaultPresetId: AgentPresetId = agentStatus.activePreset.id;

  const resolveDraftPresetId = useCallback(
    (projectPath?: string | null): AgentPresetId => {
      const remembered = readProjectAgentPreset(projectPath ?? undefined);
      if (remembered && enabledAgentById.has(remembered)) return remembered;
      return defaultPresetId;
    },
    [defaultPresetId, enabledAgentById],
  );

  const capabilitiesForPreset = useCallback(
    (targetPresetId?: AgentPresetId) => {
      if (targetPresetId) {
        const instance = enabledAgentById.get(targetPresetId);
        if (instance?.agentCapabilities) return instance.agentCapabilities;
      }
      return connectResult.agentCapabilities;
    },
    [connectResult.agentCapabilities, enabledAgentById],
  );

  const canListSessions = useMemo(
    () =>
      enabledAgents.some((item) => Boolean(item.agentCapabilities?.sessionCapabilities?.list)) ||
      Boolean(connectResult.agentCapabilities?.sessionCapabilities?.list),
    [connectResult.agentCapabilities, enabledAgents],
  );
  const canForkSession = useMemo(
    () =>
      enabledAgents.some((item) => Boolean(item.agentCapabilities?.sessionCapabilities?.fork)) ||
      Boolean(connectResult.agentCapabilities?.sessionCapabilities?.fork),
    [connectResult.agentCapabilities, enabledAgents],
  );
  const canCloseSession = useMemo(
    () =>
      enabledAgents.some((item) => Boolean(item.agentCapabilities?.sessionCapabilities?.close)) ||
      Boolean(connectResult.agentCapabilities?.sessionCapabilities?.close),
    [connectResult.agentCapabilities, enabledAgents],
  );

  const enabledAgentsKey = enabledAgents.map((item) => `${item.presetId}:${item.state}`).join(",");

  // 全量分页拉一次汇总会话，在前端按归一化 cwd 严格分组（兼容忽略 cwd 参数的 ACP 服务端如 agy acp）。
  const allSessionsQuery = useQuery({
    queryKey: ["agent", "sessions", "all", enabledAgentsKey],
    enabled: canListSessions,
    queryFn: () => fetchAllAgentSessions(api),
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });

  const [restoreTarget] = useState(restoreSession);
  const [initialRestoreSnapshot] = useState(() =>
    restoreSession
      ? readSessionSnapshot(
          (restoreSession.presetId as AgentPresetId | undefined) ?? defaultPresetId,
          restoreSession.sessionId,
        )
      : undefined,
  );
  const [sessions, setSessions] = useState<Record<string, AgentSessionState>>({});
  const [previewSnapshots, setPreviewSnapshots] = useState<Record<string, AgentSessionState>>(() =>
    restoreSession && initialRestoreSnapshot
      ? { [restoreSession.sessionId]: initialRestoreSnapshot }
      : {},
  );
  const [configTemplates, setConfigTemplates] = useState<
    Partial<Record<AgentPresetId, AgentConfigTemplate>>
  >(() => {
    const initial: Partial<Record<AgentPresetId, AgentConfigTemplate>> = {};
    for (const agent of enabledAgents) {
      const cached = readAgentConfigTemplate(agent.presetId);
      if (cached) {
        initial[agent.presetId] = cached;
      } else if (agent.initialConfigOptions?.length || agent.initialModes?.availableModes?.length) {
        initial[agent.presetId] = {
          configOptions: agent.initialConfigOptions ?? [],
          modes: agent.initialModes,
        };
      }
    }
    return initial;
  });
  const [draftConfigRevision, setDraftConfigRevision] = useState(0);
  const [createdSessions, setCreatedSessions] = useState<AgentSessionInfo[]>([]);
  const [knownTier, setKnownTier] = useState<AgentTierInfo | null>(null);
  const [active, setActive] = useState<ActiveSession | undefined>(() =>
    restoreSession && initialRestoreSnapshot
      ? {
          ...restoreSession,
          presetId: (restoreSession.presetId as AgentPresetId | undefined) ?? defaultPresetId,
        }
      : undefined,
  );
  const [draft, setDraft] = useState<
    { key: string; project: string | null; presetId: AgentPresetId } | undefined
  >(() =>
    restoreSession
      ? undefined
      : {
          key: `draft-${crypto.randomUUID()}`,
          project: defaultDraftProject ?? null,
          presetId: resolveDraftPresetId(defaultDraftProject ?? null),
        },
  );
  const [boundDraft, setBoundDraft] = useState<{ key: string; sessionId: string }>();
  const [project, setProject] = useState<string | undefined>(
    () => restoreSession?.project ?? defaultDraftProject,
  );
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(() => {
    const initialProject = restoreSession?.project ?? defaultDraftProject;
    return initialProject ? new Set([initialProject]) : new Set();
  });
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentOpen, setRecentOpen] = useState(true);

  const [loadingSessionId, setLoadingSessionId] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const [restoring, setRestoring] = useState(Boolean(restoreTarget && !initialRestoreSnapshot));
  const [busy, setBusy] = useState(false);
  const [pickingProject, setPickingProject] = useState(false);
  const [error, setError] = useState<string>();
  const [closeTarget, setCloseTarget] = useState<AgentSessionInfo>();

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
  const loadingPromisesRef = useRef(new Map<string, Promise<void>>());
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeRef = useRef(active);
  activeRef.current = active;
  const loadErrorRef = useRef(loadError);
  loadErrorRef.current = loadError;

  const rememberConfigTemplate = useCallback(
    (
      targetPresetId: AgentPresetId,
      configOptions?: SessionConfigOption[],
      modes?: SessionModeState | null,
    ) => {
      const nextOptions = configOptions?.length ? configOptions : undefined;
      const nextModes = modes?.availableModes?.length ? modes : undefined;
      if (!nextOptions && !nextModes) return;
      setConfigTemplates((prevMap) => {
        const prev = prevMap[targetPresetId];
        const merged: AgentConfigTemplate = {
          configOptions: nextOptions ?? prev?.configOptions ?? [],
          modes: nextModes ?? prev?.modes,
        };
        writeAgentConfigTemplate(targetPresetId, merged);
        return { ...prevMap, [targetPresetId]: merged };
      });
    },
    [],
  );

  // 当新启用的 Agent 握手完成并带有 initialConfigOptions（例如 Grok）时，补进模板缓存。
  useEffect(() => {
    for (const agent of enabledAgents) {
      if (agent.initialConfigOptions?.length || agent.initialModes?.availableModes?.length) {
        rememberConfigTemplate(agent.presetId, agent.initialConfigOptions, agent.initialModes);
      }
    }
  }, [enabledAgents, rememberConfigTemplate]);

  const {
    approvals,
    allApprovals,
    respond: respondPermission,
  } = useAgentApprovals(api, connectResult.pendingPermissions, active?.sessionId);
  const pendingApprovalSessionIds = useMemo(
    () => new Set(allApprovals.map((entry) => entry.sessionId)),
    [allApprovals],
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

  // 统一计算项目分组、每个项目下的会话（严格按 cwd 匹配并倒序）以及「最近」无项目会话。
  const savedProjects = savedProjectsQuery.data?.projects ?? [];
  const hiddenProjects = savedProjectsQuery.data?.hidden ?? [];
  const listedSessions = allSessionsQuery.data ?? [];
  const scratchCwd = connectResult.scratchCwd ?? agentStatus.scratchCwd;

  const { projects, sessionsByProject, recentSessions, allSessions } = useMemo(
    () =>
      groupProjectsAndSessions({
        savedProjects,
        hiddenProjects,
        listedSessions,
        createdSessions,
        scratchCwd,
        sessionStates: sessions,
      }),
    [savedProjects, hiddenProjects, listedSessions, createdSessions, scratchCwd, sessions],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: 首次拿到项目列表时自动展开第一个项目。
  useEffect(() => {
    if (!project && projects[0]) {
      setProject(projects[0]);
      setExpandedProjects((current) => (current.size ? current : new Set([projects[0] as string])));
    }
  }, [projects]);

  const projectPathByKey = useMemo(
    () => new Map(projects.map((path) => [canonicalProjectPath(path), path])),
    [projects],
  );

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
    async (
      target: CodingSessionSelection,
      info?: AgentSessionInfo,
      options?: { forceReload?: boolean },
    ) => {
      const forceReload = options?.forceReload ?? false;
      const targetPresetId: AgentPresetId =
        info?.presetId ?? (target.presetId as AgentPresetId | undefined) ?? defaultPresetId;
      const selectionWithPreset: CodingSessionSelection = {
        ...target,
        presetId: targetPresetId,
      };
      const targetCanLoad = Boolean(capabilitiesForPreset(targetPresetId)?.loadSession);
      const existing = sessionsRef.current[target.sessionId];
      const needsServerLoad = shouldLoadSessionFromServer(existing, {
        canLoadSession: targetCanLoad,
        forceReload,
      });

      // 点击当前已打开且无需重新拉取的同一个会话时直接短路，不清空时间线也不重复发 session/load。
      if (
        !forceReload &&
        !needsServerLoad &&
        activeRef.current?.sessionId === target.sessionId &&
        !loadErrorRef.current
      ) {
        if (target.project) {
          setProject(target.project);
          setExpandedProjects((current) => new Set([...current, target.project as string]));
        }
        return;
      }

      const nonce = ++selectionNonce.current;
      setError(undefined);
      setLoadError(undefined);
      setDraft(undefined);
      setActive({ ...target, presetId: targetPresetId });
      if (target.project) {
        setProject(target.project);
        setExpandedProjects((current) => new Set([...current, target.project as string]));
      }
      onSessionChange(selectionWithPreset);

      if (!needsServerLoad) {
        setLoadingSessionId(undefined);
        setPreviewSnapshots((current) => {
          if (!(target.sessionId in current)) return current;
          const next = { ...current };
          delete next[target.sessionId];
          return next;
        });
        setSessions((current) => ({
          ...current,
          [target.sessionId]: applySessionMetadata(
            current[target.sessionId] ??
              createSessionState({
                title: info?.title ?? undefined,
                updatedAt: info?.updatedAt ?? undefined,
                hydrated: !targetCanLoad,
              }),
            {
              title: info?.title ?? undefined,
              updatedAt: info?.updatedAt ?? undefined,
            },
          ),
        }));
        return;
      }

      // 若本地已有快照（且非手动强制重试），先用快照秒开展示，后台静默同步服务端历史。
      const cached = forceReload
        ? undefined
        : readSessionSnapshot(targetPresetId, target.sessionId);
      setPreviewSnapshots((current) => {
        if (cached) return { ...current, [target.sessionId]: cached };
        if (!(target.sessionId in current)) return current;
        const next = { ...current };
        delete next[target.sessionId];
        return next;
      });
      if (cached) {
        rememberConfigTemplate(targetPresetId, cached.configOptions, cached.modes);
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

      const runLoad = (async () => {
        try {
          const loaded = await api.loadSession({
            sessionId: target.sessionId,
            cwd: target.cwd,
            presetId: targetPresetId,
          });
          if (selectionNonce.current !== nonce) return;
          const tier = extractAgentTier(loaded._meta);
          if (tier) setKnownTier(tier);
          rememberConfigTemplate(targetPresetId, loaded.configOptions ?? undefined, loaded.modes);
          setSessions((current) => {
            const base = current[target.sessionId] ?? createSessionState();
            const nextState = finishSessionReplay(
              applySessionMetadata(base, {
                title: info?.title ?? undefined,
                updatedAt: info?.updatedAt ?? undefined,
                configOptions: loaded.configOptions,
                modes: loaded.modes,
                _meta: loaded._meta,
              }),
            );
            writeSessionSnapshot(targetPresetId, target.sessionId, nextState);
            return {
              ...current,
              [target.sessionId]: nextState,
            };
          });
          setPreviewSnapshots((current) => {
            if (!(target.sessionId in current)) return current;
            const next = { ...current };
            delete next[target.sessionId];
            return next;
          });
        } catch (err) {
          if (selectionNonce.current !== nonce) return;
          setPreviewSnapshots((current) => {
            if (!(target.sessionId in current)) return current;
            const next = { ...current };
            delete next[target.sessionId];
            return next;
          });
          if (isAgentAuthRequiredError(err)) {
            onAuthRequired(err instanceof Error ? err.message : "需要先登录本机 CLI");
            return;
          }
          setLoadError(formatSessionLoadError(err));
        } finally {
          if (selectionNonce.current === nonce) setLoadingSessionId(undefined);
        }
      })();
      loadingPromisesRef.current.set(target.sessionId, runLoad);
      try {
        await runLoad;
      } finally {
        if (loadingPromisesRef.current.get(target.sessionId) === runLoad) {
          loadingPromisesRef.current.delete(target.sessionId);
        }
      }
    },
    [
      api,
      capabilitiesForPreset,
      defaultPresetId,
      onAuthRequired,
      onSessionChange,
      rememberConfigTemplate,
    ],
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
        const snapshot = await api.addProject(path);
        queryClient.setQueryData(["agent", "projects"], snapshot);
        const normalized = snapshot.projects[0]?.path ?? canonicalProjectPath(path);
        expandProject(normalized);
        return normalized;
      }
      return path;
    } finally {
      setPickingProject(false);
    }
  }

  async function removeProject(path: string) {
    const snapshot = await api.removeProject(path).catch(() => undefined);
    if (snapshot) {
      queryClient.setQueryData(["agent", "projects"], snapshot);
    } else {
      await queryClient.invalidateQueries({ queryKey: ["agent", "projects"] });
    }
    setExpandedProjects((paths) => {
      const next = new Set(paths);
      next.delete(path);
      return next;
    });
    if (project === path) {
      const remaining = projects.filter((item) => item !== path);
      setProject(remaining[0]);
    }
  }

  function ensureSavedProject(path: string) {
    const key = canonicalProjectPath(path);
    if (savedProjects.some((entry) => canonicalProjectPath(entry.path) === key)) return;
    void api
      .addProject(path)
      .then((snapshot) => queryClient.setQueryData(["agent", "projects"], snapshot))
      .catch(() => {});
  }

  function openDraft(path: string | null) {
    selectionNonce.current += 1;
    setLoadingSessionId(undefined);
    setLoadError(undefined);
    setActive(undefined);
    onSessionChange();
    setError(undefined);
    setDraft({
      key: `draft-${crypto.randomUUID()}`,
      project: path,
      presetId: resolveDraftPresetId(path),
    });
    if (path) {
      ensureSavedProject(path);
      expandProject(path);
    }
  }

  function selectComposerProject(path: string | null) {
    if (!active && draft) {
      setDraft({ ...draft, project: path });
      if (path) {
        ensureSavedProject(path);
        expandProject(path);
      }
      return;
    }
    openDraft(path);
  }

  async function createSessionForDraft(
    projectPath: string | null,
    draftKey?: string,
    targetPresetId: AgentPresetId = defaultPresetId,
  ): Promise<ActiveSession> {
    const result = await api.newSession({
      ...(projectPath ? { cwd: projectPath } : {}),
      presetId: targetPresetId,
    });
    const sessionPresetId = result.presetId ?? targetPresetId;
    const tier = extractAgentTier(result._meta);
    if (tier) setKnownTier(tier);
    rememberConfigTemplate(sessionPresetId, result.configOptions ?? undefined, result.modes);
    let initialState = createSessionState({
      configOptions: result.configOptions,
      modes: result.modes,
      meta: result._meta,
      hydrated: true,
    });
    // 按项目 + Agent 记住的偏好自动同步模型 / 思考等级 / 权限模式。
    const savedChoices = readProjectConfigChoices(projectPath ?? undefined, sessionPresetId);
    const overrides = pendingConfigOverrides(initialState.configOptions, savedChoices);
    for (const override of overrides) {
      try {
        const updated = await api.setConfigOption({
          sessionId: result.sessionId,
          configId: override.configId,
          value: override.value,
          presetId: sessionPresetId,
        });
        initialState = applySessionMetadata(initialState, {
          configOptions: updated.configOptions,
        });
        rememberConfigTemplate(sessionPresetId, updated.configOptions, initialState.modes);
      } catch {
        // 单个偏好应用失败不阻断发送。
      }
    }
    const legacyMode = pendingLegacyModeOverride(
      initialState.modes ?? undefined,
      initialState.configOptions,
      savedChoices,
    );
    if (legacyMode) {
      try {
        await api.setMode({
          sessionId: result.sessionId,
          modeId: legacyMode,
          presetId: sessionPresetId,
        });
        initialState = applySessionUpdate(initialState, {
          sessionUpdate: "current_mode_update",
          currentModeId: legacyMode,
        });
        rememberConfigTemplate(sessionPresetId, initialState.configOptions, initialState.modes);
      } catch {
        // 单个偏好应用失败不阻断发送。
      }
    }
    const created: AgentSessionInfo = {
      sessionId: result.sessionId,
      cwd: result.cwd,
      title: null,
      updatedAt: new Date().toISOString(),
      presetId: sessionPresetId,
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
      presetId: sessionPresetId,
    };
    if (projectPath) {
      expandProject(projectPath);
    }
    setActive(nextActive);
    onSessionChange({ ...nextActive, presetId: sessionPresetId });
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
      target = await createSessionForDraft(draft.project, draft.key, draft.presetId);
    } else {
      // 若该会话正通过本地快照秒开并在后台同步 session/load，先等同步结束再发消息，避免撞车。
      const pendingLoad = loadingPromisesRef.current.get(target.sessionId);
      if (pendingLoad) await pendingLoad;
      if (loadErrorRef.current) return false;
    }
    // 拿到 sessionId 后立刻在后台启动 prompt（executePrompt 会先同步写入乐观用户消息与 inProgress 态），
    // 不阻塞输入框清空和回复期间的排队发送。
    void promptQueue.launch(target.sessionId, blocks, executePrompt);
    return true;
  }

  async function forkSession(source?: AgentSessionInfo | ActiveSession) {
    if (!canForkSession) return;
    const target = source ?? active;
    if (!target) return;
    const targetPresetId = target.presetId ?? defaultPresetId;
    const cwd = target.cwd;
    const targetProject =
      "project" in target ? target.project : projectPathByKey.get(canonicalProjectPath(cwd));
    const result = await api.forkSession({
      sessionId: target.sessionId,
      cwd,
      presetId: targetPresetId,
    });
    const tier = extractAgentTier(result._meta);
    if (tier) setKnownTier(tier);
    const created: AgentSessionInfo = {
      sessionId: result.sessionId,
      cwd,
      title: null,
      updatedAt: new Date().toISOString(),
      presetId: targetPresetId,
    };
    setCreatedSessions((items) => [created, ...items]);
    await loadExistingSession(
      { sessionId: result.sessionId, cwd, project: targetProject, presetId: targetPresetId },
      created,
    );
    await queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
  }

  async function closeSession(target: AgentSessionInfo) {
    if (!canCloseSession) return;
    const targetPresetId = target.presetId ?? defaultPresetId;
    await api.closeSession({ sessionId: target.sessionId, presetId: targetPresetId });
    clearComposerDraft(composerDraftKey({ sessionId: target.sessionId }));
    removeSessionSnapshot(targetPresetId, target.sessionId);
    setCreatedSessions((items) => items.filter((item) => item.sessionId !== target.sessionId));
    setPreviewSnapshots((current) => {
      if (!(target.sessionId in current)) return current;
      const next = { ...current };
      delete next[target.sessionId];
      return next;
    });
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

  const liveSessionState = active ? sessions[active.sessionId] : undefined;
  const previewSnapshot = active ? previewSnapshots[active.sessionId] : undefined;
  const isBackgroundSyncing = Boolean(
    active && loadingSessionId === active.sessionId && previewSnapshot,
  );
  const activeSessionState = isBackgroundSyncing ? previewSnapshot : liveSessionState;

  const activeSessionPresetId: AgentPresetId =
    active?.presetId ?? draft?.presetId ?? defaultPresetId;

  // 当前会话完成同步且不在生成中时，更新本地快照供下次秒开。
  useEffect(() => {
    if (!active || !liveSessionState?.hydrated || isSessionRunning(liveSessionState)) return;
    writeSessionSnapshot(active.presetId ?? defaultPresetId, active.sessionId, liveSessionState);
  }, [active, defaultPresetId, liveSessionState]);

  // 为每个已启用的 Agent 合成可用配置模板（优先缓存/握手初始模型，其次从当前已知会话提取）。
  const effectiveTemplatesByPreset = useMemo(() => {
    const map: Partial<Record<AgentPresetId, AgentConfigTemplate>> = {};
    for (const agent of enabledAgents) {
      const fromCache = configTemplates[agent.presetId];
      if (fromCache) {
        map[agent.presetId] = fromCache;
        continue;
      }
      if (agent.initialConfigOptions?.length || agent.initialModes?.availableModes?.length) {
        map[agent.presetId] = {
          configOptions: agent.initialConfigOptions ?? [],
          modes: agent.initialModes,
        };
      }
    }
    for (const info of allSessions) {
      const ownerId = info.presetId ?? defaultPresetId;
      if (map[ownerId]) continue;
      const candidate = sessions[info.sessionId];
      if (
        candidate &&
        (candidate.configOptions.length > 0 || candidate.modes?.availableModes?.length)
      ) {
        map[ownerId] = {
          configOptions: candidate.configOptions,
          modes: candidate.modes ?? undefined,
        };
      }
    }
    return map;
  }, [allSessions, configTemplates, defaultPresetId, enabledAgents, sessions]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: draftConfigRevision 用于在草稿修改偏好后重新读取。
  const draftConfig = useMemo(() => {
    if (active || !draft) return undefined;
    const activeDraftPresetId = enabledAgentById.has(draft.presetId)
      ? draft.presetId
      : defaultPresetId;
    const activeTemplate = effectiveTemplatesByPreset[activeDraftPresetId];
    const activeChoices = readProjectConfigChoices(draft.project ?? undefined, activeDraftPresetId);
    const appliedActive = activeTemplate
      ? applyConfigChoicesToTemplate(activeTemplate, activeChoices)
      : { configOptions: [], modes: undefined };

    if (enabledAgents.length <= 1) {
      if (!activeTemplate) return undefined;
      return appliedActive;
    }

    // 多 Agent 模式：把所有已启用 Agent 的模型合并到一个按 Agent 分组的模型选择器里。
    const groups: SessionConfigSelectGroup[] = [];
    let currentUnifiedModel = encodeUnifiedModelValue(
      activeDraftPresetId,
      UNIFIED_DEFAULT_MODEL_VALUE,
    );

    for (const agent of enabledAgents) {
      const template = effectiveTemplatesByPreset[agent.presetId];
      const choices = readProjectConfigChoices(draft.project ?? undefined, agent.presetId);
      const applied = template ? applyConfigChoicesToTemplate(template, choices) : undefined;
      const partitioned = applied
        ? partitionConfigOptions(applied.configOptions, applied.modes)
        : undefined;
      const modelOption = partitioned?.model;
      const flatOptions = modelOption ? flattenSelectOptions(modelOption.options) : [];
      if (flatOptions.length > 0 && modelOption) {
        groups.push({
          group: agent.presetId,
          name: agent.preset.name,
          options: flatOptions.map((opt) => ({
            ...opt,
            value: encodeUnifiedModelValue(agent.presetId, opt.value),
          })),
        });
        if (agent.presetId === activeDraftPresetId) {
          currentUnifiedModel = encodeUnifiedModelValue(agent.presetId, modelOption.currentValue);
        }
      } else {
        const fallbackValue = encodeUnifiedModelValue(agent.presetId, UNIFIED_DEFAULT_MODEL_VALUE);
        groups.push({
          group: agent.presetId,
          name: agent.preset.name,
          options: [
            {
              value: fallbackValue,
              name: `${agent.preset.name}（默认模型）`,
              description: agent.preset.description,
            },
          ],
        });
        if (agent.presetId === activeDraftPresetId) {
          currentUnifiedModel = fallbackValue;
        }
      }
    }

    const unifiedModelOption: SessionConfigOption = {
      id: UNIFIED_MODEL_CONFIG_ID,
      name: "模型",
      category: "model",
      type: "select",
      currentValue: currentUnifiedModel,
      options: groups,
    };

    const nonModelOptions = appliedActive.configOptions.filter(
      (option) =>
        !(option.type === "select" && (option.category === "model" || option.id === "model")),
    );

    return {
      configOptions: [unifiedModelOption, ...nonModelOptions],
      modes: appliedActive.modes,
    };
  }, [
    active,
    defaultPresetId,
    draft,
    draftConfigRevision,
    effectiveTemplatesByPreset,
    enabledAgentById,
    enabledAgents,
  ]);

  const activeTier = activeSessionState?.tier ?? knownTier;
  const activeAgentInstance = enabledAgentById.get(activeSessionPresetId);
  const agentDisplayName =
    activeAgentInstance?.preset.name ||
    activeAgentInstance?.agentInfo?.name ||
    connectResult.agentInfo?.name ||
    agentStatus.activePreset.name ||
    "ACP Agent";
  const sidebarAgentLabel =
    enabledAgents.length > 1 ? `${enabledAgents.length} 个 Agent` : agentStatus.activePreset.name;
  const activeInfo = active ? allSessions.find((s) => s.sessionId === active.sessionId) : undefined;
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
          void queryClient.invalidateQueries({ queryKey: ["agent", "sessions", "all"] }),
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

  function sessionActions(info: AgentSessionInfo): RowAction[] {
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
          <span className="min-w-0 flex-1 truncate text-left">{sidebarAgentLabel}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground group-aria-expanded/agent:rotate-180" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="已启用的 ACP Agent"
        className="w-64 items-start gap-0 px-3 pt-3 pb-2"
      >
        <div className="flex w-full flex-col gap-2 pb-2">
          {enabledAgents.map((agent) => (
            <div key={agent.presetId} className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-medium">{agent.preset.name}</p>
                <Badge
                  variant={
                    agent.state === "ready"
                      ? "secondary"
                      : agent.state === "connecting"
                        ? "outline"
                        : "destructive"
                  }
                >
                  {agent.state === "ready"
                    ? "已就绪"
                    : agent.state === "connecting"
                      ? "连接中"
                      : "未连接"}
                </Badge>
              </div>
              {agent.probe.version && (
                <p className="truncate font-mono text-xs text-muted-foreground">
                  v{agent.probe.version}
                </p>
              )}
            </div>
          ))}
          {activeTier && (
            <div className="pt-0.5">
              <Badge variant="secondary">{activeTier.name}</Badge>
            </div>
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
                      items={sessionsByProject[path] ?? []}
                      loading={canListSessions && allSessionsQuery.isPending}
                      error={canListSessions && allSessionsQuery.isError}
                      onRetry={() => void allSessionsQuery.refetch()}
                      sessions={sessions}
                      pendingApprovalSessionIds={pendingApprovalSessionIds}
                      activeId={active?.sessionId}
                      busy={busy}
                      onOpen={(info) =>
                        void loadExistingSession(
                          {
                            sessionId: info.sessionId,
                            cwd: info.cwd,
                            project: path,
                            presetId: info.presetId,
                          },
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
                        indicator={
                          pendingApprovalSessionIds.has(info.sessionId)
                            ? "approval"
                            : isSessionRunning(sessions[info.sessionId])
                              ? "running"
                              : undefined
                        }
                        disabled={busy}
                        actions={sessionActions(info)}
                        onOpen={() =>
                          void loadExistingSession(
                            {
                              sessionId: info.sessionId,
                              cwd: info.cwd,
                              project: undefined,
                              presetId: info.presetId,
                            },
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
              capabilities={capabilitiesForPreset(activeSessionPresetId)}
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
              sessionPresetId={active?.presetId}
              sessionState={activeSessionState}
              draftConfigOptions={draftConfig?.configOptions}
              draftModes={draftConfig?.modes}
              onDraftConfigChange={(configId, value) => {
                if (!draft) return;
                if (configId === UNIFIED_MODEL_CONFIG_ID && typeof value === "string") {
                  const decoded = decodeUnifiedModelValue(value);
                  if (decoded) {
                    setDraft((current) =>
                      current ? { ...current, presetId: decoded.presetId } : current,
                    );
                    saveProjectAgentPreset(draft.project ?? undefined, decoded.presetId);
                    if (decoded.modelValue !== UNIFIED_DEFAULT_MODEL_VALUE) {
                      const targetTemplate = effectiveTemplatesByPreset[decoded.presetId];
                      const targetModelOption = targetTemplate
                        ? partitionConfigOptions(targetTemplate.configOptions, targetTemplate.modes)
                            .model
                        : undefined;
                      saveProjectConfigChoice(
                        draft.project ?? undefined,
                        targetModelOption?.id ?? "model",
                        decoded.modelValue,
                        decoded.presetId,
                      );
                    }
                    setDraftConfigRevision((n) => n + 1);
                  }
                  return;
                }
                saveProjectConfigChoice(
                  draft.project ?? undefined,
                  configId,
                  value,
                  draft.presetId,
                );
                setDraftConfigRevision((n) => n + 1);
              }}
              draftKey={composerDraftKey({
                sessionId: active?.sessionId,
                draftProject: !active && draft ? draft.project : undefined,
              })}
              loading={Boolean(active && loadingSessionId === active.sessionId && !previewSnapshot)}
              syncing={isBackgroundSyncing}
              restoring={restoring}
              loadError={loadError}
              onRetryLoad={
                active
                  ? () => void loadExistingSession(active, activeInfo, { forceReload: true })
                  : undefined
              }
              onCloseSession={
                active && canCloseSession && activeInfo
                  ? () => setCloseTarget(activeInfo)
                  : undefined
              }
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
              onConfigOptionsUpdated={(sid, configOptions) => {
                const ownerPreset = active?.presetId ?? defaultPresetId;
                rememberConfigTemplate(ownerPreset, configOptions);
                setSessions((current) => ({
                  ...current,
                  [sid]: applySessionMetadata(current[sid] ?? createSessionState(), {
                    configOptions,
                  }),
                }));
              }}
              onModeUpdated={(sid, modeId) =>
                setSessions((current) => {
                  const prev = current[sid];
                  if (!prev) return current;
                  const next = applySessionUpdate(prev, {
                    sessionUpdate: "current_mode_update",
                    currentModeId: modeId,
                  });
                  rememberConfigTemplate(
                    active?.presetId ?? defaultPresetId,
                    next.configOptions,
                    next.modes,
                  );
                  return {
                    ...current,
                    [sid]: next,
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
  items,
  loading,
  error,
  onRetry,
  sessions,
  pendingApprovalSessionIds,
  activeId,
  busy,
  onOpen,
  actions,
}: {
  items: AgentSessionInfo[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  sessions: Record<string, AgentSessionState>;
  pendingApprovalSessionIds: ReadonlySet<string>;
  activeId?: string;
  busy: boolean;
  onOpen: (info: AgentSessionInfo) => void;
  actions: (info: AgentSessionInfo) => RowAction[];
}) {
  return (
    <>
      {loading && !items.length && (
        <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
          正在读取会话…
        </p>
      )}
      {error && !items.length && (
        <div className="flex flex-col items-start gap-1 px-2.5 py-1">
          <p role="alert" className="text-sm text-destructive">
            无法读取会话。
          </p>
          <Button size="sm" variant="outline" onClick={onRetry}>
            重试
          </Button>
        </div>
      )}
      {!loading && !error && !items.length && (
        <p className="px-2.5 py-1 text-sm text-muted-foreground">此项目还没有会话</p>
      )}
      <ul aria-label="项目会话" className="flex flex-col gap-1">
        {items.map((info) => (
          <SessionRow
            key={info.sessionId}
            title={sessionDisplayTitle(info, sessions[info.sessionId])}
            active={activeId === info.sessionId}
            indicator={
              pendingApprovalSessionIds.has(info.sessionId)
                ? "approval"
                : isSessionRunning(sessions[info.sessionId])
                  ? "running"
                  : undefined
            }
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
  indicator,
  indent,
  disabled,
  actions,
  onOpen,
}: {
  title: string;
  active: boolean;
  indicator?: "approval" | "running";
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
            className="min-w-0 flex-1 justify-start gap-2 hover:bg-transparent!"
            disabled={disabled}
            aria-current={active ? "page" : undefined}
            title={title}
            onClick={onOpen}
          >
            {indicator === "approval" ? (
              <span
                role="img"
                aria-label="等待权限审批"
                title="等待权限审批"
                className="size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
              />
            ) : indicator === "running" ? (
              <span
                role="img"
                aria-label="正在回复"
                title="正在回复"
                className="size-2 shrink-0 animate-pulse rounded-full bg-primary"
              />
            ) : null}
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
