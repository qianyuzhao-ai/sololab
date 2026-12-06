import {
  type AgentApi,
  type AgentConnectResult,
  type AgentInstanceStatus,
  type AgentPresetId,
  type AgentPromptInput,
  type AgentSessionInfo,
  type AgentStatus,
  type AvailableCommand,
  type PendingPermission,
  type SessionConfigOption,
  type SessionModeState,
  type SkillEntry,
  stripInjectedMemoryText,
  stripInjectedSkillsText,
} from "@sololab/desktop/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  Copy,
  Ellipsis,
  EyeOff,
  Folder,
  FolderOpen,
  Gauge,
  LayoutList,
  PanelRight,
  Plus,
  Puzzle,
  RefreshCw,
  SquarePen,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Layout, LayoutChangedMeta, PanelImperativeHandle } from "react-resizable-panels";
import { toast } from "sonner";
import { ContentWidthButton } from "../../components/content-width-button.tsx";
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
import { Kbd, KbdGroup } from "../../components/ui/kbd.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";
import {
  applyConfigChoicesToTemplate,
  extractConfigChoicesFromState,
  mergeDefaultPermissionChoices,
  partitionConfigOptions,
  readProjectAgentPreset,
  readProjectConfigChoices,
  removeSessionConfigChoices,
  resolveSessionRestoreChoices,
  saveProjectAgentPreset,
  saveProjectConfigChoice,
  saveSessionConfigChoices,
  syncSessionConfigChoices,
} from "../../lib/coding/agent-config-options.ts";
import { stripInjectedMentionsText } from "../../lib/coding/agent-mentions.ts";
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
  extractLocalAttachments,
  stripLocalAttachmentsText,
} from "../../lib/coding/local-attachments.ts";
import { extractLocalMcpStatuses } from "../../lib/coding/local-mcps.ts";
import {
  buildPermissionNotification,
  buildTurnNotification,
  isCancelledPromptError,
  isSessionVisibleInUi,
} from "../../lib/coding/notifications.ts";
import {
  attachmentRequests,
  composerRequests,
  fileRequests,
  mentionRequests,
  sessionFocusRequests,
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
  readSessionSentImages,
  readSessionSnapshot,
  removeSessionSentImages,
  removeSessionSnapshot,
  writeAgentConfigTemplate,
  writeSessionSentImages,
  writeSessionSnapshot,
} from "../../lib/coding/session-cache.ts";
import {
  type AgentSessionState,
  applySessionMetadata,
  applySessionUpdate,
  createSessionState,
  dismissToolCall,
  finishLocalTurn,
  finishSessionReplay,
  preserveReplayTimings,
  resetSessionTimeline,
  restoreSessionSentImages,
  startLocalTurn,
} from "../../lib/coding/session-reducer.ts";
import {
  markSessionRead,
  markSessionUnread,
  readUnreadSessionIds,
  resolveSessionIndicator,
  type SessionIndicator,
  writeUnreadSessionIds,
} from "../../lib/coding/session-unread.ts";
import { isAgentAuthRequiredError } from "../../lib/coding/use-agent.tsx";
import {
  dismissDesktopNotification,
  fileReveal,
  onBrowserControl,
  pickProject as pickProjectFolder,
  showDesktopNotification,
} from "../../lib/desktop.ts";
import { isCodingWorkspaceInitialLoadReady } from "../../lib/launch-splash.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { getPreferences, setPreferences, usePreferences } from "../../lib/preferences.ts";
import { useShell } from "../app-shell.tsx";
import { useAgentApprovals } from "./coding-approval.tsx";
import { CodingMain } from "./coding-main.tsx";
import { CodingPluginsPage } from "./coding-plugins-page.tsx";
import {
  CodingRightPanel,
  type CodingRightPanelHandle,
  type OpenFeatureOptions,
  type RightTabKind,
} from "./coding-right-panel.tsx";
import { buildStopToolPrompt, CodingSessionPanel } from "./coding-session-panel.tsx";
import { ProjectPicker, projectName } from "./project-picker.tsx";
import { type RowAction, RowContextMenu, RowMenuButton } from "./row-actions.tsx";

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

function sessionDisplayTitle(
  session: Pick<AgentSessionInfo, "sessionId" | "title">,
  state?: AgentSessionState,
): string {
  const fromState = state?.title?.trim();
  if (fromState) return fromState;
  const fromInfo = session.title?.trim();
  if (fromInfo) return fromInfo;
  const firstUser = state?.turns[0]?.items.find((item) => item.type === "userMessage");
  const rawText = firstUser?.blocks
    .filter((block): block is Extract<AgentPromptInput, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  if (rawText) {
    const cleanedBase = stripInjectedMentionsText(
      stripInjectedSkillsText(stripInjectedMemoryText(rawText)),
    );
    const cleaned = stripLocalAttachmentsText(cleanedBase).replace(/\s+/g, " ").trim();
    if (cleaned) return cleaned.slice(0, 60);
    const firstAttachment = extractLocalAttachments(cleanedBase)[0];
    if (firstAttachment) return firstAttachment.name.slice(0, 60);
  }
  return "新会话";
}

export function CodingWorkspace({
  api,
  connectResult,
  agentStatus,
  restoreSession,
  defaultDraftProject,
  onSessionChange,
  onAuthRequired,
  onInitialLoadReady,
}: {
  api: AgentApi;
  connectResult: AgentConnectResult;
  agentStatus: AgentStatus;
  restoreSession?: CodingSessionSelection;
  defaultDraftProject?: string;
  onSessionChange: (selection?: CodingSessionSelection) => void;
  onAuthRequired: (message: string) => void;
  /** 首次挂载时本机项目、会话列表与上次对话恢复全部就绪后的回调，用来通知冷启动动画淡出。 */
  onInitialLoadReady?: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { sidebarOpen, setSidebarOpen, codingTitlebar, registerRightSidebarToggle } = useShell();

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
        initial[agent.presetId] = {
          ...cached,
          ...(agent.initialThoughtLevelsByModel
            ? {
                thoughtLevelByModel: {
                  ...agent.initialThoughtLevelsByModel,
                  ...cached.thoughtLevelByModel,
                },
              }
            : {}),
          ...(agent.initialAvailableCommands?.length && !cached.availableCommands?.length
            ? { availableCommands: agent.initialAvailableCommands }
            : {}),
        };
      } else if (
        agent.initialConfigOptions?.length ||
        agent.initialModes?.availableModes?.length ||
        agent.initialAvailableCommands?.length
      ) {
        initial[agent.presetId] = {
          configOptions: agent.initialConfigOptions ?? [],
          modes: agent.initialModes,
          ...(agent.initialThoughtLevelsByModel
            ? { thoughtLevelByModel: agent.initialThoughtLevelsByModel }
            : {}),
          ...(agent.initialAvailableCommands?.length
            ? { availableCommands: agent.initialAvailableCommands }
            : {}),
        };
      }
    }
    return initial;
  });
  const [draftConfigRevision, setDraftConfigRevision] = useState(0);
  const [createdSessions, setCreatedSessions] = useState<AgentSessionInfo[]>([]);
  const [active, setActive] = useState<ActiveSession | undefined>(() =>
    restoreSession && initialRestoreSnapshot
      ? {
          ...restoreSession,
          presetId: (restoreSession.presetId as AgentPresetId | undefined) ?? defaultPresetId,
        }
      : undefined,
  );
  const [unreadSessionIds, setUnreadSessionIds] = useState<Set<string>>(() =>
    readUnreadSessionIds(),
  );
  const activeSessionIdRef = useRef<string | undefined>(active?.sessionId);
  activeSessionIdRef.current = active?.sessionId;

  useEffect(() => {
    writeUnreadSessionIds(unreadSessionIds);
  }, [unreadSessionIds]);

  useEffect(() => {
    const sid = active?.sessionId;
    if (!sid) return;
    setUnreadSessionIds((current) => markSessionRead(current, sid));
  }, [active?.sessionId]);
  const { codingDefaultPermission, codingContentWidth } = usePreferences();
  const [draft, setDraft] = useState<
    | { key: string; project: string | null; presetId: AgentPresetId; modeOverride?: string }
    | undefined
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
  const initialLoadReportedRef = useRef(false);
  const initialLoadReady = isCodingWorkspaceInitialLoadReady({
    projectsPending: savedProjectsQuery.isPending,
    canListSessions,
    sessionsPending: allSessionsQuery.isPending,
    restoring,
  });

  useEffect(() => {
    if (!initialLoadReady || initialLoadReportedRef.current) return;
    initialLoadReportedRef.current = true;
    onInitialLoadReady?.();
  }, [initialLoadReady, onInitialLoadReady]);
  const [busy, setBusy] = useState(false);
  const [pickingProject, setPickingProject] = useState(false);
  const [error, setError] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<AgentSessionInfo>();
  // 对话区的位置显示独立「插件」页；切过去后聊天状态、草稿与右边栏标签都完整保留。
  const [pluginsView, setPluginsView] = useState(false);
  // 区分「全局插件页（undefined）」与「从左侧项目菜单打开的单项目上下文占用视图」。
  const [pluginsContextProject, setPluginsContextProject] = useState<string | undefined>();
  const [pluginsTabRequest, setPluginsTabRequest] = useState<
    { tab: "mcp" | "skills" | "context"; nonce: number } | undefined
  >();
  const pluginsTabNonceRef = useRef(0);

  const closePluginsView = useCallback(() => {
    setPluginsView(false);
    setPluginsContextProject(undefined);
  }, []);

  const openGlobalPlugins = useCallback(() => {
    setPluginsContextProject(undefined);
    setPluginsView(true);
  }, []);

  const openProjectContextBudget = useCallback((path: string) => {
    pluginsTabNonceRef.current += 1;
    setPluginsContextProject(path);
    setPluginsTabRequest({ tab: "context", nonce: pluginsTabNonceRef.current });
    setPluginsView(true);
  }, []);

  // 右侧面板状态。
  const [sessionOpen, setSessionOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [rightExpanded, setRightExpanded] = useState(false);
  const rightPanelContent = useRef<CodingRightPanelHandle>(null);
  const [rightPanelTitlebar, setRightPanelTitlebar] = useState<HTMLDivElement | null>(null);
  const rightPanelWidth = useRef(0);

  const selectionNonce = useRef(0);
  const inFlight = useRef(false);
  const loadingPromisesRef = useRef(new Map<string, Promise<void>>());
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeRef = useRef(active);
  activeRef.current = active;
  const loadErrorRef = useRef(loadError);
  loadErrorRef.current = loadError;
  const pathname = useLocation({ select: (location) => location.pathname });
  const uiViewRef = useRef({
    pathname,
    activeSessionId: active?.sessionId,
    rightExpanded,
  });
  uiViewRef.current = {
    pathname,
    activeSessionId: active?.sessionId,
    rightExpanded,
  };
  const allSessionsRef = useRef<AgentSessionInfo[]>([]);
  const sessionPresetByIdRef = useRef(new Map<string, AgentPresetId>());
  const projectPathByKeyRef = useRef(new Map<string, string>());
  const pendingCompletionNotifyRef = useRef(
    new Map<
      string,
      { turnId: string; outcome: "completed" | "failed"; error?: string; isAuthRequired?: boolean }
    >(),
  );
  const discardedSessionsRef = useRef(new Set<string>());
  const pendingJumpSessionIdRef = useRef<string | undefined>(undefined);

  const rememberConfigTemplate = useCallback(
    (
      targetPresetId: AgentPresetId,
      configOptions?: SessionConfigOption[],
      modes?: SessionModeState | null,
      thoughtLevelsOverride?: Record<
        string,
        Extract<SessionConfigOption, { type: "select" }> | null
      >,
      availableCommands?: AvailableCommand[],
    ) => {
      const nextOptions = configOptions?.length ? configOptions : undefined;
      const nextModes = modes?.availableModes?.length ? modes : undefined;
      const nextCommands = availableCommands?.length ? availableCommands : undefined;
      if (!nextOptions && !nextModes && !thoughtLevelsOverride && !nextCommands) return;
      // 如果本次 configOptions 里带有 model，顺手记录该模型对应的思考强度范围（无则记 null）。
      let observedThoughtByModel:
        | Record<string, Extract<SessionConfigOption, { type: "select" }> | null>
        | undefined;
      if (nextOptions) {
        const partitioned = partitionConfigOptions(nextOptions, nextModes);
        if (partitioned.model?.currentValue) {
          observedThoughtByModel = {
            [partitioned.model.currentValue]: partitioned.thoughtLevel ?? null,
          };
        }
      }
      setConfigTemplates((prevMap) => {
        const prev = prevMap[targetPresetId];
        const mergedThought =
          prev?.thoughtLevelByModel || thoughtLevelsOverride || observedThoughtByModel
            ? {
                ...prev?.thoughtLevelByModel,
                ...thoughtLevelsOverride,
                ...observedThoughtByModel,
              }
            : undefined;
        const merged: AgentConfigTemplate = {
          configOptions: nextOptions ?? prev?.configOptions ?? [],
          modes: nextModes ?? prev?.modes,
          ...(mergedThought ? { thoughtLevelByModel: mergedThought } : {}),
          ...((nextCommands ?? prev?.availableCommands)
            ? { availableCommands: nextCommands ?? prev?.availableCommands }
            : {}),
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
      if (
        agent.initialConfigOptions?.length ||
        agent.initialModes?.availableModes?.length ||
        agent.initialThoughtLevelsByModel ||
        agent.initialAvailableCommands?.length
      ) {
        rememberConfigTemplate(
          agent.presetId,
          agent.initialConfigOptions,
          agent.initialModes,
          agent.initialThoughtLevelsByModel,
          agent.initialAvailableCommands,
        );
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
  const { hasWaiting: hasWaitingPrompt, isSteering: isSteeringPrompt } = promptQueue;

  const resolveSessionTitle = useCallback((sessionId: string) => {
    const info = allSessionsRef.current.find((item) => item.sessionId === sessionId);
    return sessionDisplayTitle(info ?? { sessionId, title: null }, sessionsRef.current[sessionId]);
  }, []);

  const notifyPermission = useCallback(
    (permission: PendingPermission) => {
      if (!isDesktop) return;
      const prefs = getPreferences();
      if (!prefs.codingDesktopNotifications) return;
      const payload = buildPermissionNotification({
        permission,
        sessionTitle: resolveSessionTitle(permission.sessionId),
        isSessionActiveInUi: isSessionVisibleInUi(permission.sessionId, uiViewRef.current),
        silent: !prefs.codingDesktopNotificationSound,
      });
      void showDesktopNotification(payload).catch(() => {});
    },
    [resolveSessionTitle],
  );

  useEffect(() => {
    for (const permission of connectResult.pendingPermissions) {
      notifyPermission(permission);
    }
  }, [connectResult.pendingPermissions, notifyPermission]);

  // 订阅 ACP session/update 批量事件流，同时捕捉权限审批请求发出桌面通知。
  useEffect(
    () =>
      api.onEvents((events) => {
        for (const event of events) {
          if (event.kind === "permissionRequested") {
            notifyPermission(event.permission);
          }
        }
        const updates = events.filter((event) => event.kind === "sessionUpdate");
        if (!updates.length) return;
        const now = Date.now();
        setSessions((current) => {
          let next = current;
          for (const event of updates) {
            const sid = event.notification.sessionId;
            if (event.notification.update.sessionUpdate === "available_commands_update") {
              const ownerId = (event.presetId as AgentPresetId | undefined) ?? defaultPresetId;
              rememberConfigTemplate(
                ownerId,
                undefined,
                undefined,
                undefined,
                event.notification.update.availableCommands,
              );
            }
            const prev = next[sid] ?? createSessionState();
            const updated = applySessionUpdate(
              prev,
              event.notification.update,
              now,
              event.notification._meta,
            );
            if (updated !== prev) {
              if (next === current) next = { ...current };
              next[sid] = updated;
            }
          }
          return next;
        });
      }),
    [api, defaultPresetId, notifyPermission, rememberConfigTemplate],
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
  allSessionsRef.current = allSessions;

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
  projectPathByKeyRef.current = projectPathByKey;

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
        closePluginsView();
        if (target.project) {
          setProject(target.project);
          setExpandedProjects((current) => new Set([...current, target.project as string]));
        }
        return;
      }

      const nonce = ++selectionNonce.current;
      closePluginsView();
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
      const rawCachedSnapshot = readSessionSnapshot(targetPresetId, target.sessionId);
      const cached = forceReload ? undefined : rawCachedSnapshot;
      const existingInMemory = sessionsRef.current[target.sessionId];
      const timingSource = existingInMemory?.turns.length ? existingInMemory : rawCachedSnapshot;
      // 读取该会话窗口上次选中的模型 / 思考等级 / 权限模式（兼容升级前仅在快照中的配置）。
      const restoreChoices = resolveSessionRestoreChoices(
        targetPresetId,
        target.sessionId,
        rawCachedSnapshot ?? existingInMemory,
      );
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

      const savedImages = readSessionSentImages(targetPresetId, target.sessionId);
      sessionPresetByIdRef.current.set(target.sessionId, targetPresetId);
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
          let syncedConfigOptions = loaded.configOptions ?? undefined;
          let syncedModes = loaded.modes;
          if (Object.keys(restoreChoices).length > 0) {
            const synced = await syncSessionConfigChoices({
              configOptions: syncedConfigOptions ?? [],
              modes: syncedModes,
              desired: restoreChoices,
              setConfigOption: (configId, value) =>
                api.setConfigOption({
                  sessionId: target.sessionId,
                  configId,
                  value,
                  presetId: targetPresetId,
                }),
              setMode: (modeId) =>
                api.setMode({
                  sessionId: target.sessionId,
                  modeId,
                  presetId: targetPresetId,
                }),
            });
            syncedConfigOptions =
              loaded.configOptions != null || synced.configOptions.length > 0
                ? synced.configOptions
                : undefined;
            syncedModes = synced.modes;
          }
          const finalChoices = extractConfigChoicesFromState({
            configOptions: syncedConfigOptions,
            modes: syncedModes,
          });
          if (Object.keys(finalChoices).length > 0) {
            saveSessionConfigChoices(targetPresetId, target.sessionId, finalChoices);
          }
          rememberConfigTemplate(targetPresetId, syncedConfigOptions, syncedModes);
          setSessions((current) => {
            const base = current[target.sessionId] ?? createSessionState();
            const withTimings = preserveReplayTimings(
              finishSessionReplay(
                applySessionMetadata(base, {
                  title: info?.title ?? undefined,
                  updatedAt: info?.updatedAt ?? undefined,
                  configOptions: syncedConfigOptions ?? loaded.configOptions,
                  modes: syncedModes,
                  _meta: loaded._meta,
                }),
              ),
              timingSource,
            );
            const nextState = restoreSessionSentImages(withTimings, savedImages);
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
          setPreviewSnapshots((current) => {
            if (!(target.sessionId in current)) return current;
            const next = { ...current };
            delete next[target.sessionId];
            return next;
          });
          if (selectionNonce.current !== nonce) return;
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
      closePluginsView,
      defaultPresetId,
      onAuthRequired,
      onSessionChange,
      rememberConfigTemplate,
    ],
  );

  const jumpToSession = useCallback(
    (targetSessionId: string): boolean => {
      closePluginsView();
      setRightExpanded(false);
      setUnreadSessionIds((current) => markSessionRead(current, targetSessionId));
      if (activeRef.current?.sessionId === targetSessionId) {
        pendingJumpSessionIdRef.current = undefined;
        return true;
      }
      const info = allSessionsRef.current.find((item) => item.sessionId === targetSessionId);
      if (!info) return false;
      pendingJumpSessionIdRef.current = undefined;
      const targetProject = projectPathByKeyRef.current.get(canonicalProjectPath(info.cwd));
      void loadExistingSession(
        {
          sessionId: info.sessionId,
          cwd: info.cwd,
          project: targetProject,
          presetId: info.presetId,
        },
        info,
      );
      return true;
    },
    [closePluginsView, loadExistingSession],
  );

  useEffect(() => {
    return sessionFocusRequests.subscribe(({ sessionId }) => {
      if (!jumpToSession(sessionId)) {
        pendingJumpSessionIdRef.current = sessionId;
      }
      return true;
    });
  }, [jumpToSession]);

  useEffect(() => {
    const targetSessionId = pendingJumpSessionIdRef.current;
    if (!targetSessionId) return;
    if (!allSessions.some((item) => item.sessionId === targetSessionId)) return;
    jumpToSession(targetSessionId);
  }, [allSessions, jumpToSession]);

  const activeVisibleInUi = Boolean(
    active?.sessionId &&
      isSessionVisibleInUi(active.sessionId, {
        pathname,
        activeSessionId: active.sessionId,
        rightExpanded,
      }),
  );

  useEffect(() => {
    if (!isDesktop || !active?.sessionId || !activeVisibleInUi) return;
    void dismissDesktopNotification({ sessionId: active.sessionId }).catch(() => {});
  }, [active?.sessionId, activeVisibleInUi]);

  useEffect(() => {
    if (!isDesktop) return;
    const onFocus = () => {
      const currentActive = activeRef.current;
      if (!currentActive) return;
      if (isSessionVisibleInUi(currentActive.sessionId, uiViewRef.current)) {
        void dismissDesktopNotification({ sessionId: currentActive.sessionId }).catch(() => {});
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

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
    closePluginsView();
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
    draftModeOverride?: string,
  ): Promise<ActiveSession> {
    const result = await api.newSession({
      ...(projectPath ? { cwd: projectPath } : {}),
      presetId: targetPresetId,
    });
    const sessionPresetId = result.presetId ?? targetPresetId;
    rememberConfigTemplate(sessionPresetId, result.configOptions ?? undefined, result.modes);
    let initialState = createSessionState({
      configOptions: result.configOptions,
      modes: result.modes,
      meta: result._meta,
      hydrated: true,
    });
    // 按项目 + Agent 记住的偏好及全局默认权限，按依赖顺序同步模型 / 思考等级 / 权限模式。
    const savedChoices = readProjectConfigChoices(projectPath ?? undefined, sessionPresetId);
    const effectiveChoices = mergeDefaultPermissionChoices(
      {
        configOptions: initialState.configOptions,
        modes: initialState.modes ?? undefined,
      },
      savedChoices,
      getPreferences().codingDefaultPermission,
      draftModeOverride,
    );
    await syncSessionConfigChoices({
      configOptions: initialState.configOptions,
      modes: initialState.modes ?? undefined,
      desired: effectiveChoices,
      setConfigOption: (configId, value) =>
        api.setConfigOption({
          sessionId: result.sessionId,
          configId,
          value,
          presetId: sessionPresetId,
        }),
      setMode: (modeId) =>
        api.setMode({
          sessionId: result.sessionId,
          modeId,
          presetId: sessionPresetId,
        }),
      onUpdated: ({ configOptions: nextConfigOptions, modes: nextModes }) => {
        initialState = applySessionMetadata(initialState, {
          configOptions: nextConfigOptions,
          modes: nextModes,
        });
        rememberConfigTemplate(sessionPresetId, nextConfigOptions, nextModes);
      },
    });
    const initialSessionChoices = extractConfigChoicesFromState({
      configOptions: initialState.configOptions,
      modes: initialState.modes ?? undefined,
    });
    if (Object.keys(initialSessionChoices).length > 0) {
      saveSessionConfigChoices(sessionPresetId, result.sessionId, initialSessionChoices);
    }
    const created: AgentSessionInfo = {
      sessionId: result.sessionId,
      cwd: result.cwd,
      title: null,
      updatedAt: new Date().toISOString(),
      presetId: sessionPresetId,
    };
    sessionPresetByIdRef.current.set(result.sessionId, sessionPresetId);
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
      discardedSessionsRef.current.delete(sessionId);
      pendingCompletionNotifyRef.current.delete(sessionId);
      setUnreadSessionIds((current) => markSessionRead(current, sessionId));
      const sessionPresetId =
        sessionPresetByIdRef.current.get(sessionId) ??
        allSessionsRef.current.find((item) => item.sessionId === sessionId)?.presetId ??
        (activeRef.current?.sessionId === sessionId ? activeRef.current.presetId : undefined) ??
        defaultPresetId;
      setSessions((current) => {
        const base = current[sessionId] ?? createSessionState();
        const next = startLocalTurn(base, { id: turnId, blocks });
        writeSessionSentImages(sessionPresetId, sessionId, next);
        return { ...current, [sessionId]: next };
      });

      try {
        const response = await api.prompt({ sessionId, prompt: blocks });
        setSessions((current) => {
          const base = current[sessionId];
          if (!base) return current;
          return { ...current, [sessionId]: finishLocalTurn(base, turnId, { ok: true, response }) };
        });
        if (response.stopReason !== "cancelled") {
          setUnreadSessionIds((current) =>
            markSessionUnread(current, sessionId, activeSessionIdRef.current),
          );
          if (!hasWaitingPrompt(sessionId) && !discardedSessionsRef.current.has(sessionId)) {
            pendingCompletionNotifyRef.current.set(sessionId, {
              turnId,
              outcome: "completed",
            });
          }
        }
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
        setUnreadSessionIds((current) =>
          markSessionUnread(current, sessionId, activeSessionIdRef.current),
        );
        if (
          !isSteeringPrompt(sessionId) &&
          !isCancelledPromptError(err) &&
          !discardedSessionsRef.current.has(sessionId)
        ) {
          pendingCompletionNotifyRef.current.set(sessionId, {
            turnId,
            outcome: "failed",
            error: message,
            isAuthRequired: isAgentAuthRequiredError(err),
          });
        }
        if (isAgentAuthRequiredError(err)) {
          onAuthRequired(message);
        }
        throw err;
      }
    },
    [api, defaultPresetId, hasWaitingPrompt, isSteeringPrompt, onAuthRequired, queryClient],
  );

  useEffect(() => {
    if (pendingCompletionNotifyRef.current.size === 0) return;
    for (const [sessionId, pending] of [...pendingCompletionNotifyRef.current.entries()]) {
      const sessionState = sessions[sessionId];
      const turn = sessionState?.turns.find((item) => item.id === pending.turnId);
      if (!turn || turn.status === "inProgress") continue;
      pendingCompletionNotifyRef.current.delete(sessionId);
      if (!isDesktop) continue;
      const prefs = getPreferences();
      if (!prefs.codingDesktopNotifications) continue;
      const payload = buildTurnNotification({
        sessionId,
        sessionTitle: resolveSessionTitle(sessionId),
        turn,
        outcome: pending.outcome,
        error: pending.error,
        isAuthRequired: pending.isAuthRequired,
        isSessionActiveInUi: isSessionVisibleInUi(sessionId, uiViewRef.current),
        silent: !prefs.codingDesktopNotificationSound,
      });
      if (payload) {
        void showDesktopNotification(payload).catch(() => {});
      }
    }
  }, [resolveSessionTitle, sessions]);

  async function handleSendPrompt(blocks: AgentPromptInput[]): Promise<boolean> {
    let target = active;
    if (!target) {
      if (!draft) return false;
      target = await createSessionForDraft(
        draft.project,
        draft.key,
        draft.presetId,
        draft.modeOverride,
      );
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

  function cleanupLocalSession(target: AgentSessionInfo, options: { clearDraft: boolean }) {
    const targetPresetId = target.presetId ?? defaultPresetId;
    discardedSessionsRef.current.add(target.sessionId);
    pendingCompletionNotifyRef.current.delete(target.sessionId);
    if (isDesktop) {
      void dismissDesktopNotification({ sessionId: target.sessionId }).catch(() => {});
    }
    for (const entry of promptQueue.queue) {
      if (entry.sessionId === target.sessionId) {
        promptQueue.remove(entry.id);
      }
    }
    if (options.clearDraft) {
      clearComposerDraft(composerDraftKey({ sessionId: target.sessionId }));
    }
    removeSessionSnapshot(targetPresetId, target.sessionId);
    removeSessionSentImages(targetPresetId, target.sessionId);
    removeSessionConfigChoices(targetPresetId, target.sessionId);
    sessionPresetByIdRef.current.delete(target.sessionId);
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
  }

  async function archiveSession(target: AgentSessionInfo) {
    const targetPresetId = target.presetId ?? defaultPresetId;
    const state = sessions[target.sessionId];
    if (isSessionRunning(state)) {
      await api.cancel({ sessionId: target.sessionId, presetId: targetPresetId }).catch(() => {});
    }
    await api.archiveSession({
      sessionId: target.sessionId,
      presetId: targetPresetId,
      title: state?.title ?? target.title ?? null,
      cwd: target.cwd,
      updatedAt: state?.updatedAt ?? target.updatedAt ?? null,
    });
    cleanupLocalSession(target, { clearDraft: false });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
    ]);
  }

  async function deleteSession(target: AgentSessionInfo) {
    const targetPresetId = target.presetId ?? defaultPresetId;
    const state = sessions[target.sessionId];
    if (isSessionRunning(state)) {
      await api.cancel({ sessionId: target.sessionId, presetId: targetPresetId }).catch(() => {});
    }
    await api.deleteSession({ sessionId: target.sessionId, presetId: targetPresetId });
    cleanupLocalSession(target, { clearDraft: true });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
    ]);
  }

  // 右侧面板状态派生（与之前完全一致）。
  const currentProject = active ? active.project : draft ? (draft.project ?? undefined) : project;

  const [skills, setSkills] = useState<SkillEntry[]>([]);
  useEffect(() => {
    if (!isDesktop) return;
    let activeLoad = true;
    const reloadSkills = () => {
      void desktop()
        .skills.snapshot()
        .then((snap) => {
          if (activeLoad) setSkills(snap.skills);
        })
        .catch(() => {});
    };
    reloadSkills();
    const off = desktop().skills.onEvent(() => reloadSkills());
    return () => {
      activeLoad = false;
      off();
    };
  }, []);
  const activeLocalSkills = useMemo(() => skills.filter((item) => item.enabled), [skills]);

  // 右侧面板（浏览器报错「发给 AI」、笔记「引用到对话」、文件树「作为上下文附加」）触发时：
  // 如果右侧面板正处于全屏则先退回分栏，如果当前还没有活跃会话或草稿则自动打开新聊天草稿，
  // 返回 false 不截留消息，交由挂载好的 CodingMain 消费并填入输入框。
  const autoDraftContext = useRef({ active, draft, currentProject, openDraft });
  autoDraftContext.current = { active, draft, currentProject, openDraft };
  useEffect(() => {
    const offComposer = composerRequests.subscribe((request) => {
      if (!request.text) return false;
      closePluginsView();
      setRightExpanded(false);
      const ctx = autoDraftContext.current;
      if (!ctx.active && !ctx.draft) {
        ctx.openDraft(request.project ?? ctx.currentProject ?? null);
      }
      return false;
    });
    const offAttachment = attachmentRequests.subscribe((request) => {
      closePluginsView();
      setRightExpanded(false);
      const ctx = autoDraftContext.current;
      if (!ctx.active && !ctx.draft) {
        ctx.openDraft(request.project);
      }
      return false;
    });
    const offMention = mentionRequests.subscribe(() => {
      closePluginsView();
      setRightExpanded(false);
      const ctx = autoDraftContext.current;
      if (!ctx.active && !ctx.draft) {
        ctx.openDraft(ctx.currentProject ?? null);
      }
      return false;
    });
    return () => {
      offComposer();
      offAttachment();
      offMention();
    };
  }, [closePluginsView]);

  const rightPanelVisible = rightPanelOpen && !pluginsView;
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

  function hideRightPanel() {
    setRightPanelOpen(false);
    setRightExpanded(false);
  }

  const pluginsViewRef = useRef(pluginsView);
  pluginsViewRef.current = pluginsView;

  const toggleRightPanel = useCallback(() => {
    if (pluginsViewRef.current) return;
    setRightPanelOpen((open) => {
      if (open) {
        setRightExpanded(false);
        return false;
      }
      return true;
    });
  }, []);

  useEffect(() => {
    registerRightSidebarToggle(toggleRightPanel);
    return () => registerRightSidebarToggle(null);
  }, [registerRightSidebarToggle, toggleRightPanel]);

  function openRightFeature(kind: Exclude<RightTabKind, "blank">, options?: OpenFeatureOptions) {
    closePluginsView();
    setRightPanelOpen(true);
    setRightExpanded(false);
    rightPanelContent.current?.openFeature(kind, options);
  }

  useEffect(() => {
    if (!isDesktop) return;
    return onBrowserControl((event) => {
      if (event.type === "openTab") {
        if (event.activate) {
          setRightPanelOpen(true);
          setRightExpanded(false);
        }
        rightPanelContent.current?.openFeature("browser", {
          id: event.tabId,
          url: event.url,
          activate: event.activate,
        });
      } else if (event.type === "focusTab") {
        setRightPanelOpen(true);
        setRightExpanded(false);
        const focused = rightPanelContent.current?.focusTab(event.tabId);
        if (!focused) {
          rightPanelContent.current?.openFeature("browser", {
            id: event.tabId,
            url: event.url,
            activate: true,
          });
        }
      } else {
        rightPanelContent.current?.closeTab(event.tabId);
      }
    });
  }, []);

  function openLinksInBrowser(event: MouseEvent) {
    if (!isDesktop || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    const link = (event.target as Element).closest?.("a[href]");
    if (!(link instanceof HTMLAnchorElement) || link.closest("#coding-browser")) return;
    if (currentProject) {
      const file = parseFileLink(link.getAttribute("href") ?? "", currentProject);
      if (file !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        if (!file) return;
        fileRequests.send({ project: currentProject, ...file });
        openRightFeature("files", { project: currentProject });
        return;
      }
    }
    if (!/^https?:$/.test(link.protocol) || !readBrowserPrefs().openLinksInBrowser) return;
    event.preventDefault();
    event.stopPropagation();
    openRightFeature("browser", {
      ...(currentProject ? { project: currentProject } : {}),
      url: link.href,
    });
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
    if (!activeTemplate) return undefined;
    const activeChoices = readProjectConfigChoices(draft.project ?? undefined, activeDraftPresetId);
    const mergedChoices = mergeDefaultPermissionChoices(
      activeTemplate,
      activeChoices,
      codingDefaultPermission,
      draft.modeOverride,
    );
    return applyConfigChoicesToTemplate(activeTemplate, mergedChoices);
  }, [
    active,
    codingDefaultPermission,
    defaultPresetId,
    draft,
    draftConfigRevision,
    effectiveTemplatesByPreset,
    enabledAgentById,
  ]);

  const agentOptions = useMemo(
    () => enabledAgents.map((agent) => ({ id: agent.presetId, name: agent.preset.name })),
    [enabledAgents],
  );

  const activeAgentInstance = enabledAgentById.get(activeSessionPresetId);
  const agentDisplayName =
    activeAgentInstance?.preset.name ||
    activeAgentInstance?.agentInfo?.name ||
    connectResult.agentInfo?.name ||
    agentStatus.activePreset.name ||
    "ACP Agent";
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
      {
        key: "context-budget",
        label: "查看上下文占用",
        icon: Gauge,
        onSelect: () => openProjectContextBudget(path),
      },
    ];
    if (current) {
      actions.push(
        {
          key: "files",
          label: "浏览文件",
          icon: FolderOpen,
          onSelect: () => openRightFeature("files", { project: currentProject }),
        },
        {
          key: "terminal",
          label: "在终端中打开",
          icon: Terminal,
          disabled: !isDesktop,
          onSelect: () => openRightFeature("terminal", { project: currentProject }),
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
    actions.push({
      key: "copy-id",
      label: "复制会话 ID",
      icon: Copy,
      onSelect: () =>
        void navigator.clipboard
          .writeText(info.sessionId)
          .catch(() => setError("无法复制会话 ID。")),
    });
    actions.push({
      key: "archive",
      label: "归档",
      icon: Archive,
      separatorBefore: true,
      onSelect: () => void runAction(() => archiveSession(info), "无法归档对话。"),
    });
    actions.push({
      key: "delete",
      label: "删除对话",
      icon: Trash2,
      destructive: true,
      onSelect: () => setDeleteTarget(info),
    });
    return actions;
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
            {!sidebarOpen && !pluginsView && (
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
            {pluginsView ? (
              <>
                {!sidebarOpen && (
                  <Button variant="ghost" size="sm" onClick={closePluginsView}>
                    返回对话
                  </Button>
                )}
                <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
                <span className="flex items-center gap-1.5 text-sm font-medium" data-drag-region>
                  {pluginsContextProject ? (
                    <>
                      <Gauge aria-hidden="true" className="size-4 text-muted-foreground" />
                      上下文占用 · {projectName(pluginsContextProject)}
                    </>
                  ) : (
                    <>
                      <Puzzle aria-hidden="true" className="size-4 text-muted-foreground" />
                      插件
                    </>
                  )}
                </span>
              </>
            ) : (
              activeTitle && (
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
              )
            )}
            {!pluginsView && (
              <>
                <ContentWidthButton
                  value={codingContentWidth}
                  onChange={(width) => {
                    try {
                      setPreferences({ codingContentWidth: width });
                    } catch {
                      toast.error("偏好设置没有保存成功，请检查本地存储权限。");
                    }
                  }}
                  menuLabel="Coding 内容宽度"
                  size="icon"
                  tooltip
                  className="ml-auto shrink-0 hover:bg-foreground/20! data-[state=open]:bg-accent!"
                />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 hover:bg-foreground/20! aria-expanded:bg-accent!"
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
                      aria-label={rightPanelOpen ? "收起右边栏" : "展开右边栏"}
                      aria-expanded={rightPanelOpen}
                      aria-controls={rightPanelOpen ? "coding-right-panel" : undefined}
                      onClick={toggleRightPanel}
                    >
                      <PanelRight />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {rightPanelOpen ? "收起右边栏" : "展开右边栏"}
                    <KbdGroup>
                      <Kbd>⌘</Kbd>
                      <Kbd>]</Kbd>
                    </KbdGroup>
                  </TooltipContent>
                </Tooltip>
              </>
            )}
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
              <header className="flex flex-col gap-1">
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
                  className={`w-full justify-start gap-2 ${
                    pluginsView && !pluginsContextProject
                      ? "bg-accent hover:bg-foreground/25!"
                      : "hover:bg-foreground/20!"
                  }`}
                  aria-current={pluginsView && !pluginsContextProject ? "page" : undefined}
                  onClick={openGlobalPlugins}
                >
                  <Puzzle /> 插件
                </Button>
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
                      unreadSessionIds={unreadSessionIds}
                      activeId={pluginsView ? undefined : active?.sessionId}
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
                        active={!pluginsView && active?.sessionId === info.sessionId}
                        indicator={resolveSessionIndicator({
                          hasPendingApproval: pendingApprovalSessionIds.has(info.sessionId),
                          isRunning: isSessionRunning(sessions[info.sessionId]),
                          isUnread: unreadSessionIds.has(info.sessionId),
                        })}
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
            <div hidden={pluginsView} className="flex min-h-0 min-w-0 flex-1">
              <CodingMain
                key={
                  active && boundDraft?.sessionId === active.sessionId
                    ? boundDraft.key
                    : (active?.sessionId ?? draft?.key ?? project)
                }
                api={api}
                agentName={agentDisplayName}
                agentOptions={agentOptions}
                selectedAgentId={activeSessionPresetId}
                onSelectAgent={(nextPresetId) => {
                  if (!draft || active) return;
                  setDraft((current) =>
                    current
                      ? { ...current, presetId: nextPresetId, modeOverride: undefined }
                      : current,
                  );
                  saveProjectAgentPreset(draft.project ?? undefined, nextPresetId);
                  setDraftConfigRevision((n) => n + 1);
                }}
                onManageAgents={() =>
                  void navigate({
                    to: "/settings/coding/editor",
                    state: { settingsReturnTo: "/" },
                  })
                }
                capabilities={capabilitiesForPreset(activeSessionPresetId)}
                localMcps={extractLocalMcpStatuses(agentStatus)}
                localSkills={activeLocalSkills}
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
                draftAvailableCommands={
                  effectiveTemplatesByPreset[activeSessionPresetId]?.availableCommands
                }
                onDraftConfigChange={(configId, value) => {
                  if (!draft) return;
                  const activeDraftPresetId = enabledAgentById.has(draft.presetId)
                    ? draft.presetId
                    : defaultPresetId;
                  const activeTemplate = effectiveTemplatesByPreset[activeDraftPresetId];
                  const modeOption = activeTemplate?.configOptions.find(
                    (option) =>
                      option.type === "select" &&
                      (option.category === "mode" || option.id === "mode"),
                  );
                  const isModeConfig =
                    configId === "mode" || Boolean(modeOption && configId === modeOption.id);
                  if (isModeConfig && typeof value === "string") {
                    setDraft((current) =>
                      current ? { ...current, modeOverride: value } : current,
                    );
                  }
                  saveProjectConfigChoice(
                    draft.project ?? undefined,
                    configId,
                    value,
                    activeDraftPresetId,
                  );
                  setDraftConfigRevision((n) => n + 1);
                }}
                draftKey={composerDraftKey({
                  sessionId: active?.sessionId,
                  draftProject: !active && draft ? draft.project : undefined,
                })}
                loading={Boolean(
                  active && loadingSessionId === active.sessionId && !previewSnapshot,
                )}
                syncing={isBackgroundSyncing}
                restoring={restoring}
                loadError={loadError}
                onRetryLoad={
                  active
                    ? () => void loadExistingSession(active, activeInfo, { forceReload: true })
                    : undefined
                }
                onDeleteSession={
                  active && activeInfo ? () => setDeleteTarget(activeInfo) : undefined
                }
                error={error}
                approvals={approvals}
                onRespondPermission={respondPermission}
                queuedPrompts={promptQueue.queue.filter(
                  (entry) => entry.sessionId === active?.sessionId,
                )}
                onQueuePrompt={promptQueue.enqueue}
                onSteerPrompt={(entry) =>
                  promptQueue.steer(
                    entry,
                    () => api.cancel({ sessionId: entry.sessionId, presetId: active?.presetId }),
                    executePrompt,
                  )
                }
                onStartEditQueuedPrompt={promptQueue.startEdit}
                onUpdateQueuedPrompt={(id, patch) => {
                  const sid = promptQueue.update(id, patch);
                  if (sid) void promptQueue.drain(sid, executePrompt);
                  return Boolean(sid);
                }}
                onCancelEditQueuedPrompt={(id) => {
                  const sid = promptQueue.cancelEdit(id);
                  if (sid) void promptQueue.drain(sid, executePrompt);
                }}
                onSteerQueuedPrompt={(id, patch) =>
                  promptQueue.steerQueued(
                    id,
                    (sid) =>
                      api.cancel({
                        sessionId: sid,
                        presetId:
                          allSessionsRef.current.find((item) => item.sessionId === sid)?.presetId ??
                          active?.presetId,
                      }),
                    executePrompt,
                    patch,
                  )
                }
                onRemoveQueuedPrompt={(id) => {
                  const sid = promptQueue.remove(id);
                  if (sid) void promptQueue.drain(sid, executePrompt);
                }}
                onRetryQueuedPrompt={(id) => {
                  promptQueue.retry(id);
                  if (active) void promptQueue.drain(active.sessionId, executePrompt);
                }}
                onSendPrompt={handleSendPrompt}
                onConfigOptionsUpdated={(sid, configOptions) => {
                  const ownerPreset = active?.presetId ?? defaultPresetId;
                  rememberConfigTemplate(ownerPreset, configOptions);
                  setSessions((current) => {
                    const nextState = applySessionMetadata(current[sid] ?? createSessionState(), {
                      configOptions,
                    });
                    const choices = extractConfigChoicesFromState({
                      configOptions: nextState.configOptions,
                      modes: nextState.modes ?? undefined,
                    });
                    if (Object.keys(choices).length > 0) {
                      saveSessionConfigChoices(ownerPreset, sid, choices);
                    }
                    return {
                      ...current,
                      [sid]: nextState,
                    };
                  });
                }}
                onModeUpdated={(sid, modeId) =>
                  setSessions((current) => {
                    const prev = current[sid];
                    if (!prev) return current;
                    const ownerPreset = active?.presetId ?? defaultPresetId;
                    const next = applySessionUpdate(prev, {
                      sessionUpdate: "current_mode_update",
                      currentModeId: modeId,
                    });
                    rememberConfigTemplate(ownerPreset, next.configOptions, next.modes);
                    const choices = extractConfigChoicesFromState({
                      configOptions: next.configOptions,
                      modes: next.modes ?? undefined,
                    });
                    if (Object.keys(choices).length > 0) {
                      saveSessionConfigChoices(ownerPreset, sid, choices);
                    }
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
                  else if (action === "diff") {
                    openRightFeature("git", { initialView: "uncommitted" });
                  }
                }}
              />
            </div>
            {pluginsView && (
              <CodingPluginsPage
                projectPath={pluginsContextProject}
                tabRequest={pluginsTabRequest}
                onClearProject={() => setPluginsContextProject(undefined)}
              />
            )}
            {sessionOpen && !pluginsView && (
              <CodingSessionPanel
                className="w-80 shrink-0 border-l border-border"
                project={currentProject}
                sessionId={active?.sessionId}
                sessionState={activeSessionState}
                localMcps={extractLocalMcpStatuses(agentStatus)}
                agentName={agentDisplayName}
                onOpenPlugins={openGlobalPlugins}
                onCompact={
                  active
                    ? () => void handleSendPrompt([{ type: "text", text: "/compact" }])
                    : undefined
                }
                onCancelTurn={
                  active
                    ? () =>
                        api.cancel({
                          sessionId: active.sessionId,
                          presetId: active.presetId,
                        })
                    : undefined
                }
                onAskAgentStopTool={
                  active
                    ? async (item) => {
                        await handleSendPrompt([{ type: "text", text: buildStopToolPrompt(item) }]);
                      }
                    : undefined
                }
                onDismissTool={
                  active
                    ? (toolCallId) =>
                        setSessions((current) => {
                          const prev = current[active.sessionId];
                          if (!prev) return current;
                          const next = dismissToolCall(prev, toolCallId);
                          return next === prev ? current : { ...current, [active.sessionId]: next };
                        })
                    : undefined
                }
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
          <CodingRightPanel
            panelRef={rightPanelContent}
            open={rightPanelVisible}
            expanded={rightExpanded}
            currentProject={currentProject}
            titlebar={dockRightPanelTitlebar ? rightPanelTitlebar : null}
            onToggleExpand={() => setRightExpanded((value) => !value)}
            onClose={hideRightPanel}
            onOpenInTerminal={(targetProject, dir) =>
              openRightFeature("terminal", {
                project: targetProject,
                title: dir.split("/").filter(Boolean).at(-1) ?? "终端",
                command: `cd ${shellQuote(dir)}`,
              })
            }
          />
        </ResizablePanel>
      </ResizablePanelGroup>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除对话？</AlertDialogTitle>
            <AlertDialogDescription>
              「
              {deleteTarget
                ? sessionDisplayTitle(deleteTarget, sessions[deleteTarget.sessionId])
                : ""}
              」将从 SoloLab 中永久移除，此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget) {
                  void runAction(() => deleteSession(deleteTarget), "无法删除对话。");
                }
              }}
            >
              删除对话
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
  unreadSessionIds,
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
  unreadSessionIds: ReadonlySet<string>;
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
            indicator={resolveSessionIndicator({
              hasPendingApproval: pendingApprovalSessionIds.has(info.sessionId),
              isRunning: isSessionRunning(sessions[info.sessionId]),
              isUnread: unreadSessionIds.has(info.sessionId),
            })}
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
  indicator?: SessionIndicator;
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
            ) : indicator === "unread" ? (
              <span
                role="img"
                aria-label="回复完成，未读"
                title="回复完成（未读）"
                className="size-2 shrink-0 rounded-full bg-green-600 dark:bg-green-400"
              />
            ) : null}
            <span
              className={
                indicator === "unread" ? "truncate font-medium text-foreground" : "truncate"
              }
            >
              {title}
            </span>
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
