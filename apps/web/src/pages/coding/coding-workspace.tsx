import {
  type AgentApi,
  type AgentConnectResult,
  type AgentInstanceStatus,
  type AgentPresetId,
  type AgentPromptInput,
  type AgentSessionInfo,
  type AgentSessionMeta,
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
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  Copy,
  Folder,
  FolderOpen,
  Gauge,
  Mail,
  MailOpen,
  NotebookText,
  Pencil,
  PenTool,
  Pin,
  PinOff,
  SquarePen,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  type DragEvent,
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
import type { Layout, LayoutChangedMeta, PanelImperativeHandle } from "react-resizable-panels";
import { toast } from "sonner";
import { SidebarToggleIcon } from "../../components/sidebar-toggle-icons.tsx";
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
  browserRequests,
  composerRequests,
  fileRequests,
  mentionRequests,
  sessionFocusRequests,
} from "../../lib/coding/panel-requests.ts";
import { resolveFileLinkTarget } from "../../lib/coding/project-files.ts";
import {
  canonicalProjectPath,
  fetchAllAgentSessions,
  groupProjectsAndSessions,
  projectDisplayName as projectName,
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
  finishLocalTurn,
  finishSessionReplay,
  preserveReplayTimings,
  resetSessionTimeline,
  restoreSessionSentImages,
  startLocalTurn,
} from "../../lib/coding/session-reducer.ts";
import {
  clearAllUnread,
  markSessionRead,
  markSessionUnread,
  markSessionUnreadManual,
  readUnreadSessionIds,
  resolveSessionIndicator,
  writeUnreadSessionIds,
} from "../../lib/coding/session-unread.ts";
import {
  buildSidebarViewModel,
  countProjectSessions,
  readSidebarViewPrefs,
  reorderList,
  type SidebarSessionItem,
  type SidebarViewPrefs,
  writeSidebarViewPrefs,
} from "../../lib/coding/sidebar-view.ts";
import {
  bindDraftToSession,
  type ChatPane,
  type ChatPaneDraftContent,
  type ChatPaneSessionContent,
  closePane,
  collectPaneIds,
  countPanes,
  createInitialWorkspace,
  type DropZone,
  deserializeSplitLayout,
  findPaneBySessionId,
  getFocusedPane,
  getVisibleSessionIds,
  MAX_SPLIT_PANES,
  movePane,
  openDraftInPane,
  openSessionInPane,
  type SplitLayoutNode,
  type SplitPosition,
  type SplitWorkspaceState,
  setEmptyInPane,
  setFocusedPane,
  splitPane,
  updateBranchSizes,
  updatePaneDraft,
} from "../../lib/coding/split-layout.ts";
import { isAgentAuthRequiredError } from "../../lib/coding/use-agent.tsx";
import {
  dismissDesktopNotification,
  fileReveal,
  onBrowserControl,
  pickProject as pickProjectFolder,
  showDesktopNotification,
} from "../../lib/desktop.ts";
import { t, useT } from "../../lib/i18n/index.ts";
import { isCodingWorkspaceInitialLoadReady } from "../../lib/launch-splash.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { getPreferences, isImeKey, usePreferences } from "../../lib/preferences.ts";
import { SidebarFooterBar, useShell } from "../app-shell.tsx";
import { useAgentApprovals } from "./coding-approval.tsx";
import { CodingMain } from "./coding-main.tsx";
import { CodingPanelTrailingContext } from "./coding-panel-header.tsx";
import {
  CodingRightPanel,
  type CodingRightPanelHandle,
  type OpenFeatureOptions,
  type RightTabKind,
} from "./coding-right-panel.tsx";
import {
  DeleteProjectDialog,
  type DeleteProjectTarget,
  RenameSessionDialog,
} from "./coding-sidebar-dialogs.tsx";
import { CodingSidebarList } from "./coding-sidebar-list.tsx";
import { CHAT_DRAG_MIME, type ChatDragPayload, CodingSplitView } from "./coding-split-view.tsx";
import { type RowAction, RowDropdownMenu } from "./row-actions.tsx";

const SIDEBAR_WIDTH_KEY = "sololab.coding.sidebarWidth";
const SIDEBAR_WIDTH = { default: 256, min: 220, max: 480 };
const MAIN_MIN_WIDTH = "320px";

/** 找到分屏树最左上角的窗格 ID，用于左栏收起时承接红绿灯避让与左栏开关按钮。 */
function findTopLeftPaneId(node: SplitLayoutNode): string {
  if (node.type === "leaf") return node.paneId;
  return findTopLeftPaneId(node.children[0]);
}

/** 找到分屏树最右上角的窗格 ID，用于放置右侧栏开关按钮。 */
function findTopRightPaneId(node: SplitLayoutNode): string {
  if (node.type === "leaf") return node.paneId;
  return findTopRightPaneId(node.direction === "horizontal" ? node.children[1] : node.children[0]);
}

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
  meta?: AgentSessionMeta,
): string {
  const fromMeta = meta?.customTitle?.trim();
  if (fromMeta) return fromMeta;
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
  return t("coding.workspace.newSession");
}

export function CodingWorkspace({
  api,
  connectResult,
  agentStatus,
  restoreSession,
  restoreLayout,
  defaultDraftProject,
  onSessionChange,
  onLayoutChange,
  onAuthRequired,
  onInitialLoadReady,
}: {
  api: AgentApi;
  connectResult: AgentConnectResult;
  agentStatus: AgentStatus;
  restoreSession?: CodingSessionSelection;
  restoreLayout?: unknown;
  defaultDraftProject?: string;
  onSessionChange: (selection?: CodingSessionSelection) => void;
  onLayoutChange?: (layout: SplitWorkspaceState) => void;
  onAuthRequired: (message: string) => void;
  /** 首次挂载时本机项目、会话列表与上次对话恢复全部就绪后的回调，用来通知冷启动动画淡出。 */
  onInitialLoadReady?: () => void;
}) {
  const { t } = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { sidebarOpen, setSidebarOpen, registerRightSidebarToggle } = useShell();

  const [initialSidebarWidth] = useState(readSidebarWidth);
  const sidebarWidth = useRef(initialSidebarWidth);
  const sidebarPanel = useRef<PanelImperativeHandle>(null);
  const rightPanel = useRef<PanelImperativeHandle>(null);
  const [initialSidebarOpen] = useState(sidebarOpen);

  // 项目列表、置顶与手动排序由主进程 agent-projects.json 作为唯一数据源。
  const savedProjectsQuery = useQuery({
    queryKey: ["agent", "projects"],
    queryFn: () => api.listProjects(),
    retry: false,
  });

  const archivedSessionsQuery = useQuery({
    queryKey: ["agent", "archived-sessions"],
    queryFn: () => api.listArchivedSessions(),
    staleTime: 15_000,
    retry: false,
  });

  const sessionMetaQuery = useQuery({
    queryKey: ["agent", "session-meta"],
    queryFn: () => api.listSessionMeta(),
    staleTime: 15_000,
    retry: false,
  });

  const [sidebarViewPrefs, setSidebarViewPrefs] = useState<SidebarViewPrefs>(readSidebarViewPrefs);
  const updateSidebarViewPrefs = useCallback(
    (updater: (prev: SidebarViewPrefs) => SidebarViewPrefs) => {
      setSidebarViewPrefs((prev) => {
        const next = updater(prev);
        writeSidebarViewPrefs(next);
        return next;
      });
    },
    [],
  );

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

  const [initialBoot] = useState(() => {
    const validPresetIds = new Set(enabledAgents.map((agent) => agent.presetId));
    const restored =
      restoreLayout !== undefined
        ? deserializeSplitLayout(restoreLayout, {
            validPresetIds,
            defaultPresetId,
            resolveDraftPresetId,
            createDraftKey: () => `draft-${crypto.randomUUID()}`,
            createSplitId: () => `split-${crypto.randomUUID()}`,
          })
        : null;

    let initialWorkspace: SplitWorkspaceState;
    if (restored) {
      initialWorkspace = restored;
    } else if (restoreSession) {
      const presetId = (restoreSession.presetId as AgentPresetId | undefined) ?? defaultPresetId;
      initialWorkspace = createInitialWorkspace({
        id: `pane-${crypto.randomUUID()}`,
        content: {
          kind: "session",
          sessionId: restoreSession.sessionId,
          cwd: restoreSession.cwd,
          ...(restoreSession.project ? { project: restoreSession.project } : {}),
          presetId,
        },
      });
    } else {
      initialWorkspace = createInitialWorkspace({
        id: `pane-${crypto.randomUUID()}`,
        content: {
          kind: "draft",
          key: `draft-${crypto.randomUUID()}`,
          project: defaultDraftProject ?? null,
          presetId: resolveDraftPresetId(defaultDraftProject ?? null),
        },
      });
    }

    const snapshots: Record<string, AgentSessionState> = {};
    let hasUnseededSession = false;
    for (const paneId of collectPaneIds(initialWorkspace.root)) {
      const content = initialWorkspace.panes[paneId]?.content;
      if (content?.kind !== "session") continue;
      const presetId = content.presetId ?? defaultPresetId;
      const snapshot = readSessionSnapshot(presetId, content.sessionId);
      if (snapshot) {
        snapshots[content.sessionId] = snapshot;
      } else {
        hasUnseededSession = true;
      }
    }

    const focused = getFocusedPane(initialWorkspace);
    const initialProject =
      focused?.content.kind === "session"
        ? focused.content.project
        : focused?.content.kind === "draft"
          ? (focused.content.project ?? undefined)
          : defaultDraftProject;

    return {
      workspace: initialWorkspace,
      snapshots,
      restoring: hasUnseededSession,
      initialProject,
    };
  });

  const [sessions, setSessions] = useState<Record<string, AgentSessionState>>({});
  const [previewSnapshots, setPreviewSnapshots] = useState<Record<string, AgentSessionState>>(
    () => initialBoot.snapshots,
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
  const [workspace, setWorkspace] = useState<SplitWorkspaceState>(() => initialBoot.workspace);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const paneOrder = useMemo(() => collectPaneIds(workspace.root), [workspace.root]);
  const paneCount = paneOrder.length;
  const canSplitMore = paneCount < MAX_SPLIT_PANES;
  const focusedPane =
    workspace.panes[workspace.focusedPaneId] ?? workspace.panes[paneOrder[0] ?? ""];
  const active: ActiveSession | undefined =
    focusedPane?.content.kind === "session" ? focusedPane.content : undefined;
  const draft = focusedPane?.content.kind === "draft" ? focusedPane.content : undefined;
  const visibleSessionIds = useMemo(() => getVisibleSessionIds(workspace), [workspace]);
  const visibleSessionIdsRef = useRef(visibleSessionIds);
  visibleSessionIdsRef.current = visibleSessionIds;
  const openInSplitSessionIds = useMemo(() => {
    const next = new Set(visibleSessionIds);
    if (active?.sessionId) next.delete(active.sessionId);
    return next;
  }, [active?.sessionId, visibleSessionIds]);

  const [unreadSessionIds, setUnreadSessionIds] = useState<Set<string>>(() =>
    readUnreadSessionIds(),
  );

  useEffect(() => {
    writeUnreadSessionIds(unreadSessionIds);
  }, [unreadSessionIds]);

  const prevVisibleSessionIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const newlyVisible: string[] = [];
    for (const sid of visibleSessionIds) {
      if (!prevVisibleSessionIdsRef.current.has(sid)) {
        newlyVisible.push(sid);
      }
    }
    prevVisibleSessionIdsRef.current = new Set(visibleSessionIds);
    if (newlyVisible.length === 0) return;
    setUnreadSessionIds((current) => {
      let next = current;
      for (const sid of newlyVisible) {
        next = markSessionRead(next, sid);
      }
      return next;
    });
  }, [visibleSessionIds]);

  const layoutSyncMountedRef = useRef(false);
  useEffect(() => {
    if (!layoutSyncMountedRef.current) {
      layoutSyncMountedRef.current = true;
      return;
    }
    onLayoutChange?.(workspace);
  }, [onLayoutChange, workspace]);

  const selectionSignature = active
    ? JSON.stringify([
        active.sessionId,
        active.cwd,
        active.project ?? null,
        active.presetId ?? null,
      ])
    : "";
  const lastReportedSelectionRef = useRef(selectionSignature);
  useEffect(() => {
    if (lastReportedSelectionRef.current === selectionSignature) return;
    lastReportedSelectionRef.current = selectionSignature;
    onSessionChange(
      active
        ? {
            sessionId: active.sessionId,
            cwd: active.cwd,
            ...(active.project ? { project: active.project } : {}),
            ...(active.presetId ? { presetId: active.presetId } : {}),
          }
        : undefined,
    );
  }, [active, onSessionChange, selectionSignature]);

  const { codingDefaultPermission } = usePreferences();
  const [project, setProject] = useState<string | undefined>(() => initialBoot.initialProject);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    return initialBoot.initialProject
      ? new Set([`project:${canonicalProjectPath(initialBoot.initialProject)}`])
      : new Set();
  });

  const [loadingSessionIds, setLoadingSessionIds] = useState<Set<string>>(() => new Set());
  const [loadErrorsBySession, setLoadErrorsBySession] = useState<Record<string, string>>({});
  const loadErrorsRef = useRef(loadErrorsBySession);
  loadErrorsRef.current = loadErrorsBySession;
  const [restoring, setRestoring] = useState(initialBoot.restoring);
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
  const [error, setError] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<AgentSessionInfo>();
  const [deleteProjectTarget, setDeleteProjectTarget] = useState<DeleteProjectTarget>();
  const [renameTarget, setRenameTarget] = useState<AgentSessionInfo>();
  const [inlineRename, setInlineRename] = useState<{
    info: AgentSessionInfo;
    draft: string;
    initial: string;
  } | null>(null);
  const inlineRenameInputRef = useRef<HTMLInputElement>(null);
  const inlineRenameCommittedRef = useRef(false);
  const preventTitleMenuCloseFocusRef = useRef(false);
  const [draggingPayload, setDraggingPayload] = useState<ChatDragPayload | null>(null);
  const clearDrag = useCallback(() => setDraggingPayload(null), []);
  useEffect(() => {
    if (!draggingPayload) return;
    window.addEventListener("dragend", clearDrag);
    window.addEventListener("drop", clearDrag);
    return () => {
      window.removeEventListener("dragend", clearDrag);
      window.removeEventListener("drop", clearDrag);
    };
  }, [clearDrag, draggingPayload]);
  // 从项目右键菜单或会话上下文圆环跳转到「设置 → 上下文占用」，并带上项目路径。
  const openProjectContextBudget = useCallback(
    (path?: string) => {
      void navigate({
        to: "/settings/context",
        state: { settingsReturnTo: "/", contextProjectPath: path },
      });
    },
    [navigate],
  );

  // 右侧面板状态。
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [_activeRightTabKind, setActiveRightTabKind] = useState<RightTabKind>("blank");
  const rightPanelContent = useRef<CodingRightPanelHandle>(null);
  const rightPanelWidth = useRef(0);

  const inFlight = useRef(false);
  const loadingPromisesRef = useRef(new Map<string, Promise<void>>());
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeRef = useRef(active);
  activeRef.current = active;
  const pathname = useLocation({ select: (location) => location.pathname });
  const uiViewRef = useRef({
    pathname,
    activeSessionId: active?.sessionId,
    visibleSessionIds,
  });
  uiViewRef.current = {
    pathname,
    activeSessionId: active?.sessionId,
    visibleSessionIds,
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

  const { allApprovals, respond: respondPermission } = useAgentApprovals(
    api,
    connectResult.pendingPermissions,
    active?.sessionId,
  );
  // 维护子智能体会话到父会话的反向索引，把子会话的权限审批归属到父会话展示与提示。
  const subagentParentByChildId = useMemo(() => {
    const map = new Map<string, string>();
    for (const [parentId, state] of Object.entries(sessions)) {
      if (!state.subagents) continue;
      for (const childId of Object.keys(state.subagents)) {
        if (childId && childId !== parentId) map.set(childId, parentId);
      }
    }
    return map;
  }, [sessions]);

  const resolveRootSessionId = useCallback(
    (sessionId: string): string => {
      const visited = new Set<string>();
      let current = sessionId;
      while (!visited.has(current)) {
        visited.add(current);
        const parent = subagentParentByChildId.get(current);
        if (!parent) return current;
        current = parent;
      }
      return current;
    },
    [subagentParentByChildId],
  );

  const pickChildSessions = useCallback(
    (state: AgentSessionState | undefined): Record<string, AgentSessionState> | undefined => {
      const ids = state?.subagents ? Object.keys(state.subagents) : [];
      if (ids.length === 0) return undefined;
      let result: Record<string, AgentSessionState> | undefined;
      for (const childId of ids) {
        const child = sessions[childId];
        if (!child) continue;
        result ??= {};
        result[childId] = child;
      }
      return result;
    },
    [sessions],
  );

  const pendingApprovalSessionIds = useMemo(() => {
    const set = new Set<string>();
    for (const entry of allApprovals) {
      set.add(entry.sessionId);
      set.add(resolveRootSessionId(entry.sessionId));
    }
    return set;
  }, [allApprovals, resolveRootSessionId]);
  const promptQueue = useAgentPromptQueue();
  const { hasWaiting: hasWaitingPrompt, isSteering: isSteeringPrompt } = promptQueue;

  const resolveSessionTitle = useCallback((sessionId: string) => {
    const info = allSessionsRef.current.find((item) => item.sessionId === sessionId);
    const metaMap = sessionMetaRef.current;
    const meta = info?.presetId
      ? metaMap[`${info.presetId}:${sessionId}`]
      : Object.values(metaMap).find((item) => item.sessionId === sessionId);
    return sessionDisplayTitle(
      info ?? { sessionId, title: null },
      sessionsRef.current[sessionId],
      meta,
    );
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

  // 订阅 ACP session/update 批量事件流，同时捕捉权限审批请求发出桌面通知，并同步移动端远程发起的提问与会话变更。
  useEffect(
    () =>
      api.onEvents((events) => {
        let shouldInvalidateSessions = false;
        for (const event of events) {
          if (event.kind === "permissionRequested") {
            notifyPermission(event.permission);
          } else if (event.kind === "sessionCreated" && event.origin === "remote") {
            shouldInvalidateSessions = true;
          }
        }
        if (shouldInvalidateSessions) {
          void queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
        }

        const hasTimelineEvents = events.some(
          (event) =>
            event.kind === "sessionUpdate" ||
            (event.kind === "sessionLoadStarted" && event.origin === "remote") ||
            (event.kind === "sessionLoadFinished" && event.origin === "remote") ||
            (event.kind === "promptStarted" && event.origin === "remote") ||
            (event.kind === "promptFinished" && event.origin === "remote"),
        );
        if (!hasTimelineEvents) return;

        const now = Date.now();
        setSessions((current) => {
          let next = current;
          const ensureCloned = () => {
            if (next === current) next = { ...current };
          };

          for (const event of events) {
            if (event.kind === "sessionLoadStarted" && event.origin === "remote") {
              const existing = next[event.sessionId];
              if (existing) {
                ensureCloned();
                next[event.sessionId] = resetSessionTimeline(existing);
              }
              continue;
            }
            if (event.kind === "sessionLoadFinished" && event.origin === "remote") {
              const existing = next[event.sessionId];
              if (existing) {
                ensureCloned();
                next[event.sessionId] = finishSessionReplay(
                  applySessionMetadata(existing, {
                    configOptions: event.configOptions ?? undefined,
                    modes: event.modes,
                  }),
                );
              }
              continue;
            }
            if (event.kind === "promptStarted" && event.origin === "remote") {
              const base = next[event.sessionId] ?? createSessionState();
              ensureCloned();
              next[event.sessionId] = startLocalTurn(base, {
                id: event.turnId,
                blocks: [{ type: "text", text: event.text }],
              });
              continue;
            }
            if (event.kind === "promptFinished" && event.origin === "remote") {
              const base = next[event.sessionId];
              if (base) {
                ensureCloned();
                next[event.sessionId] = finishLocalTurn(
                  base,
                  event.turnId,
                  event.ok
                    ? {
                        ok: true,
                        response: { stopReason: event.stopReason ?? "end_turn" },
                      }
                    : {
                        ok: false,
                        error: event.error ?? "Remote prompt failed",
                        cancelled: event.cancelled,
                      },
                );
              }
              void queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
              continue;
            }
            if (event.kind !== "sessionUpdate") continue;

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
              ensureCloned();
              next[sid] = updated;
            }
          }
          return next;
        });
      }),
    [api, defaultPresetId, notifyPermission, queryClient, rememberConfigTemplate],
  );

  // 统一计算项目分组、每个项目下的会话（严格按 cwd 匹配并倒序）以及侧栏投影视图。
  const savedProjects = savedProjectsQuery.data?.projects ?? [];
  const savedProjectsRef = useRef(savedProjects);
  savedProjectsRef.current = savedProjects;
  const pinnedProjects = savedProjectsQuery.data?.pinnedProjects ?? [];
  const manualProjectOrder = savedProjectsQuery.data?.manualOrder ?? [];
  const listedSessions = allSessionsQuery.data ?? [];
  const archivedSessions = archivedSessionsQuery.data ?? [];
  const sessionMetaMap = sessionMetaQuery.data ?? {};
  const sessionMetaRef = useRef(sessionMetaMap);
  sessionMetaRef.current = sessionMetaMap;
  const scratchCwd = connectResult.scratchCwd ?? agentStatus.scratchCwd;

  const { projects, allSessions } = useMemo(
    () =>
      groupProjectsAndSessions({
        savedProjects,
        listedSessions,
        createdSessions,
        scratchCwd,
        sessionStates: sessions,
      }),
    [savedProjects, listedSessions, createdSessions, scratchCwd, sessions],
  );
  allSessionsRef.current = allSessions;

  const projectPathsKey = useMemo(() => projects.join("\n"), [projects]);
  const needGitMeta = sidebarViewPrefs.groupBy === "repo" || sidebarViewPrefs.subtitle.worktree;
  const projectGitMetaQuery = useQuery({
    queryKey: ["agent", "project-git-meta", projectPathsKey],
    enabled: isDesktop && needGitMeta && projects.length > 0,
    queryFn: () => api.projectGitMeta(projects),
    staleTime: 60_000,
    retry: false,
  });
  const projectGitMeta = projectGitMetaQuery.data ?? {};

  const agentLabels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const agent of enabledAgents) {
      map[agent.presetId] = agent.preset.name || agent.agentInfo?.name || agent.presetId;
    }
    return map;
  }, [enabledAgents]);

  const availableAgentsForMenu = useMemo(
    () =>
      enabledAgents.map((agent) => ({
        id: agent.presetId,
        label: agent.preset.name || agent.agentInfo?.name || agent.presetId,
      })),
    [enabledAgents],
  );

  const sessionStatesForSidebar = useMemo(() => {
    const map: Record<string, { title?: string; updatedAt?: string; isRunning?: boolean }> = {};
    for (const [sid, state] of Object.entries(sessions)) {
      map[sid] = {
        title: state.title,
        updatedAt: state.updatedAt,
        isRunning: isSessionRunning(state),
      };
    }
    return map;
  }, [sessions]);

  const sidebarViewModel = useMemo(
    () =>
      buildSidebarViewModel({
        prefs: sidebarViewPrefs,
        savedProjects,
        pinnedProjects,
        manualProjectOrder,
        activeSessions: allSessions,
        archivedSessions,
        sessionMeta: sessionMetaMap,
        sessionStates: sessionStatesForSidebar,
        pendingApprovalSessionIds,
        unreadSessionIds,
        projectGitMeta,
        agentLabels,
        scratchCwd,
      }),
    [
      sidebarViewPrefs,
      savedProjects,
      pinnedProjects,
      manualProjectOrder,
      allSessions,
      archivedSessions,
      sessionMetaMap,
      sessionStatesForSidebar,
      pendingApprovalSessionIds,
      unreadSessionIds,
      projectGitMeta,
      agentLabels,
      scratchCwd,
    ],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: 首次拿到项目列表时自动展开第一个项目。
  useEffect(() => {
    if (!project && projects[0]) {
      setProject(projects[0]);
      setExpandedGroups((current) =>
        current.size
          ? current
          : new Set([`project:${canonicalProjectPath(projects[0] as string)}`]),
      );
    }
  }, [projects]);

  const projectPathByKey = useMemo(
    () => new Map(projects.map((path) => [canonicalProjectPath(path), path])),
    [projects],
  );
  projectPathByKeyRef.current = projectPathByKey;

  function syncSidebarWidth(width: number) {
    sidebarWidth.current = width;
  }

  const expandProject = useCallback((path: string) => {
    setProject(path);
    const key = canonicalProjectPath(path);
    setExpandedGroups((groups) => {
      const next = new Set(groups);
      next.add(`project:${key}`);
      next.add(`repo:${key}`);
      return next;
    });
  }, []);

  function toggleGroup(groupId: string, projectPath?: string) {
    setExpandedGroups((groups) => {
      const next = new Set(groups);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
        if (projectPath) setProject(projectPath);
      }
      return next;
    });
  }

  const ensureSessionLoaded = useCallback(
    async (
      target: CodingSessionSelection,
      info?: AgentSessionInfo,
      options?: { forceReload?: boolean },
    ) => {
      const forceReload = options?.forceReload ?? false;
      const targetPresetId: AgentPresetId =
        info?.presetId ?? (target.presetId as AgentPresetId | undefined) ?? defaultPresetId;
      const targetCanLoad = Boolean(capabilitiesForPreset(targetPresetId)?.loadSession);
      const existing = sessionsRef.current[target.sessionId];
      const needsServerLoad = shouldLoadSessionFromServer(existing, {
        canLoadSession: targetCanLoad,
        forceReload,
      });

      if (!needsServerLoad) {
        setLoadErrorsBySession((current) => {
          if (!(target.sessionId in current)) return current;
          const next = { ...current };
          delete next[target.sessionId];
          return next;
        });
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

      const existingLoad = !forceReload
        ? loadingPromisesRef.current.get(target.sessionId)
        : undefined;
      if (existingLoad) {
        await existingLoad;
        return;
      }

      setLoadErrorsBySession((current) => {
        if (!(target.sessionId in current)) return current;
        const next = { ...current };
        delete next[target.sessionId];
        return next;
      });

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
      setLoadingSessionIds((current) => {
        const next = new Set(current);
        next.add(target.sessionId);
        return next;
      });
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
          if (isAgentAuthRequiredError(err)) {
            onAuthRequired(err instanceof Error ? err.message : t("coding.main.cliSignInRequired"));
            return;
          }
          setLoadErrorsBySession((current) => ({
            ...current,
            [target.sessionId]: formatSessionLoadError(err),
          }));
        } finally {
          setLoadingSessionIds((current) => {
            if (!current.has(target.sessionId)) return current;
            const next = new Set(current);
            next.delete(target.sessionId);
            return next;
          });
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
    [api, capabilitiesForPreset, defaultPresetId, onAuthRequired, rememberConfigTemplate, t],
  );

  const openSessionInTargetPane = useCallback(
    async (
      paneId: string,
      target: CodingSessionSelection,
      info?: AgentSessionInfo,
      options?: { forceReload?: boolean },
    ) => {
      const targetPresetId: AgentPresetId =
        info?.presetId ?? (target.presetId as AgentPresetId | undefined) ?? defaultPresetId;
      setError(undefined);
      setWorkspace(
        (current) =>
          openSessionInPane(current, paneId, {
            sessionId: target.sessionId,
            cwd: target.cwd,
            ...(target.project ? { project: target.project } : {}),
            presetId: targetPresetId,
          }).state,
      );
      if (target.project) {
        expandProject(target.project);
      }
      await ensureSessionLoaded({ ...target, presetId: targetPresetId }, info, options);
    },
    [defaultPresetId, ensureSessionLoaded, expandProject],
  );

  const splitWithSession = useCallback(
    async (
      targetPaneId: string,
      position: SplitPosition,
      target: CodingSessionSelection,
      info?: AgentSessionInfo,
    ) => {
      const targetPresetId: AgentPresetId =
        info?.presetId ?? (target.presetId as AgentPresetId | undefined) ?? defaultPresetId;
      setError(undefined);
      const newPane: ChatPane = {
        id: `pane-${crypto.randomUUID()}`,
        content: {
          kind: "session",
          sessionId: target.sessionId,
          cwd: target.cwd,
          ...(target.project ? { project: target.project } : {}),
          presetId: targetPresetId,
        },
      };
      setWorkspace((current) =>
        splitPane(current, targetPaneId, position, newPane, `split-${crypto.randomUUID()}`),
      );
      if (target.project) {
        expandProject(target.project);
      }
      await ensureSessionLoaded({ ...target, presetId: targetPresetId }, info);
    },
    [defaultPresetId, ensureSessionLoaded, expandProject],
  );

  const loadExistingSession = useCallback(
    (
      target: CodingSessionSelection,
      info?: AgentSessionInfo,
      options?: { forceReload?: boolean },
    ) => openSessionInTargetPane(workspaceRef.current.focusedPaneId, target, info, options),
    [openSessionInTargetPane],
  );

  const jumpToSession = useCallback(
    (targetSessionId: string): boolean => {
      setUnreadSessionIds((current) => markSessionRead(current, targetSessionId));
      const existingPane = findPaneBySessionId(workspaceRef.current, targetSessionId);
      if (existingPane) {
        pendingJumpSessionIdRef.current = undefined;
        setWorkspace((current) => setFocusedPane(current, existingPane.id));
        return true;
      }
      const info = allSessionsRef.current.find((item) => item.sessionId === targetSessionId);
      if (!info) return false;
      pendingJumpSessionIdRef.current = undefined;
      const targetProject = projectPathByKeyRef.current.get(canonicalProjectPath(info.cwd));
      void openSessionInTargetPane(
        workspaceRef.current.focusedPaneId,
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
    [openSessionInTargetPane],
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

  useEffect(() => {
    if (!isDesktop || pathname !== "/" || visibleSessionIds.size === 0) return;
    for (const sid of visibleSessionIds) {
      void dismissDesktopNotification({ sessionId: sid }).catch(() => {});
    }
  }, [pathname, visibleSessionIds]);

  useEffect(() => {
    if (!isDesktop) return;
    const onFocus = () => {
      for (const sid of visibleSessionIdsRef.current) {
        if (isSessionVisibleInUi(sid, uiViewRef.current)) {
          void dismissDesktopNotification({ sessionId: sid }).catch(() => {});
        }
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // 首次挂载尝试恢复上次打开的所有分屏会话。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 仅在挂载时恢复一次。
  useEffect(() => {
    const initialSessions = collectPaneIds(workspaceRef.current.root)
      .map((id) => workspaceRef.current.panes[id]?.content)
      .filter((content): content is ChatPaneSessionContent => content?.kind === "session");
    if (initialSessions.length === 0) {
      setRestoring(false);
      return;
    }
    let cancelled = false;
    void Promise.allSettled(initialSessions.map((session) => ensureSessionLoaded(session))).finally(
      () => {
        if (!cancelled) setRestoring(false);
      },
    );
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
        onAuthRequired(err instanceof Error ? err.message : t("coding.main.cliSignInRequired"));
        return;
      }
      setError(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function pickProject() {
    const path = await pickProjectFolder();
    if (path) {
      const snapshot = await api.addProject(path);
      queryClient.setQueryData(["agent", "projects"], snapshot);
      const key = canonicalProjectPath(path);
      const normalized =
        snapshot.projects.find((item) => canonicalProjectPath(item.path) === key)?.path ?? key;
      expandProject(normalized);
      return normalized;
    }
    return path;
  }

  function requestDeleteProject(path: string) {
    const { activeCount, archivedCount } = countProjectSessions(
      path,
      allSessions,
      archivedSessions,
    );
    setDeleteProjectTarget({ path, activeCount, archivedCount });
  }

  async function confirmDeleteProject(path: string) {
    const { activeList } = countProjectSessions(path, allSessions, archivedSessions);
    for (const s of activeList) {
      const targetPresetId = s.presetId ?? defaultPresetId;
      if (isSessionRunning(sessions[s.sessionId])) {
        await api.cancel({ sessionId: s.sessionId, presetId: targetPresetId }).catch(() => {});
      }
    }
    const result = await api.deleteProject({
      path,
      sessions: activeList.map((s) => ({
        sessionId: s.sessionId,
        presetId: s.presetId ?? defaultPresetId,
      })),
    });
    for (const s of activeList) {
      cleanupLocalSession(s, { clearDraft: true });
    }
    const deletedKey = canonicalProjectPath(path);
    setWorkspace((current) => {
      let next = current;
      for (const paneId of Object.keys(current.panes)) {
        const pane = current.panes[paneId];
        if (
          pane?.content.kind === "draft" &&
          pane.content.project &&
          canonicalProjectPath(pane.content.project) === deletedKey
        ) {
          next = updatePaneDraft(next, paneId, (prev) => ({ ...prev, project: null }));
        }
      }
      return next;
    });
    queryClient.setQueryData(["agent", "projects"], result.snapshot);
    setExpandedGroups((groups) => {
      const next = new Set(groups);
      next.delete(`project:${deletedKey}`);
      next.delete(`repo:${deletedKey}`);
      return next;
    });
    if (project && canonicalProjectPath(project) === deletedKey) {
      const remaining = projects.filter((item) => canonicalProjectPath(item) !== deletedKey);
      setProject(remaining[0]);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["agent", "session-meta"] }),
    ]);
    setDeleteProjectTarget(undefined);
  }

  async function togglePinProject(path: string) {
    const key = canonicalProjectPath(path);
    const currentlyPinned = pinnedProjects.some((item) => canonicalProjectPath(item) === key);
    const snapshot = await api.pinProject(path, !currentlyPinned);
    queryClient.setQueryData(["agent", "projects"], snapshot);
  }

  function handleReorderProject(fromPath: string, toPath: string, position: "before" | "after") {
    const baseOrder =
      manualProjectOrder.length > 0
        ? [...manualProjectOrder]
        : sidebarViewModel.groups
            .filter((g) => g.kind === "project" && g.projectPath)
            .map((g) => g.projectPath as string);
    for (const g of sidebarViewModel.groups) {
      if (g.kind === "project" && g.projectPath && !baseOrder.includes(g.projectPath)) {
        baseOrder.push(g.projectPath);
      }
    }
    const nextOrder = reorderList(baseOrder, fromPath, toPath, position);
    if (sidebarViewPrefs.sortBy !== "manual") {
      updateSidebarViewPrefs((prev) => ({ ...prev, sortBy: "manual" }));
    }
    void api
      .reorderProjects(nextOrder)
      .then((snapshot) => queryClient.setQueryData(["agent", "projects"], snapshot))
      .catch(() => {});
  }

  function handleReorderSession(fromId: string, toId: string, position: "before" | "after") {
    updateSidebarViewPrefs((prev) => {
      const seed =
        prev.manualSessionOrder.length > 0
          ? prev.manualSessionOrder
          : sidebarViewModel.groups.flatMap((g) => g.sessions.map((s) => s.info.sessionId));
      const fullSeed = [...seed];
      for (const g of sidebarViewModel.groups) {
        for (const s of g.sessions) {
          if (!fullSeed.includes(s.info.sessionId)) fullSeed.push(s.info.sessionId);
        }
      }
      return {
        ...prev,
        manualSessionOrder: reorderList(fullSeed, fromId, toId, position),
      };
    });
  }

  async function togglePinSession(info: AgentSessionInfo) {
    const targetPresetId = info.presetId ?? defaultPresetId;
    const key = `${targetPresetId}:${info.sessionId}`;
    const existing =
      sessionMetaMap[key] ??
      Object.values(sessionMetaMap).find((item) => item.sessionId === info.sessionId);
    const updated = await api.updateSessionMeta({
      sessionId: info.sessionId,
      presetId: targetPresetId,
      pinned: !existing?.pinned,
    });
    queryClient.setQueryData<Record<string, AgentSessionMeta>>(
      ["agent", "session-meta"],
      (prev) => {
        const next = { ...(prev ?? {}) };
        if (updated.customTitle || updated.pinned || updated.lastPromptAt) {
          next[key] = updated;
        } else {
          delete next[key];
        }
        return next;
      },
    );
  }

  async function renameSession(info: AgentSessionInfo, title: string) {
    const targetPresetId = info.presetId ?? defaultPresetId;
    const key = `${targetPresetId}:${info.sessionId}`;
    const updated = await api.updateSessionMeta({
      sessionId: info.sessionId,
      presetId: targetPresetId,
      customTitle: title.trim() || null,
    });
    queryClient.setQueryData<Record<string, AgentSessionMeta>>(
      ["agent", "session-meta"],
      (prev) => {
        const next = { ...(prev ?? {}) };
        if (updated.customTitle || updated.pinned || updated.lastPromptAt) {
          next[key] = updated;
        } else {
          delete next[key];
        }
        return next;
      },
    );
  }

  async function unarchiveSession(target: AgentSessionInfo) {
    const targetPresetId = target.presetId ?? defaultPresetId;
    await api.unarchiveSession({ sessionId: target.sessionId, presetId: targetPresetId });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
    ]);
    toast.success(t("coding.workspace.unarchivedToast"));
  }

  const ensureSavedProject = useCallback(
    (path: string) => {
      const key = canonicalProjectPath(path);
      const alreadySaved = savedProjectsRef.current.some(
        (entry) => canonicalProjectPath(entry.path) === key,
      );
      if (alreadySaved) return;
      void api
        .addProject(path)
        .then((snapshot) => queryClient.setQueryData(["agent", "projects"], snapshot))
        .catch(() => {});
    },
    [api, queryClient],
  );

  const openDraftInTargetPane = useCallback(
    (paneId: string, path: string | null) => {
      setError(undefined);
      setWorkspace((current) =>
        openDraftInPane(current, paneId, {
          key: `draft-${crypto.randomUUID()}`,
          project: path,
          presetId: resolveDraftPresetId(path),
        }),
      );
      if (path) {
        ensureSavedProject(path);
        expandProject(path);
      }
    },
    [ensureSavedProject, expandProject, resolveDraftPresetId],
  );

  const openDraft = useCallback(
    (path: string | null) => {
      openDraftInTargetPane(workspaceRef.current.focusedPaneId, path);
    },
    [openDraftInTargetPane],
  );

  const splitWithNewDraft = useCallback(
    (targetPaneId: string, position: SplitPosition, path: string | null) => {
      setError(undefined);
      const newPane: ChatPane = {
        id: `pane-${crypto.randomUUID()}`,
        content: {
          kind: "draft",
          key: `draft-${crypto.randomUUID()}`,
          project: path,
          presetId: resolveDraftPresetId(path),
        },
      };
      setWorkspace((current) =>
        splitPane(current, targetPaneId, position, newPane, `split-${crypto.randomUUID()}`),
      );
      if (path) {
        ensureSavedProject(path);
        expandProject(path);
      }
    },
    [ensureSavedProject, expandProject, resolveDraftPresetId],
  );

  function selectProjectInPane(paneId: string, path: string | null) {
    const pane = workspaceRef.current.panes[paneId];
    if (pane?.content.kind === "draft") {
      setWorkspace((current) =>
        updatePaneDraft(current, paneId, (prev) => ({
          ...prev,
          project: path,
        })),
      );
      if (path) {
        ensureSavedProject(path);
        expandProject(path);
      }
      return;
    }
    openDraftInTargetPane(paneId, path);
  }

  async function createSessionForDraft(
    paneId: string,
    draftContent: ChatPaneDraftContent,
  ): Promise<ActiveSession> {
    const targetPresetId = draftContent.presetId ?? defaultPresetId;
    const projectPath = draftContent.project;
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
      draftContent.modeOverride,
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
    const nextActive: ActiveSession = {
      sessionId: result.sessionId,
      cwd: result.cwd,
      project: projectPath ?? undefined,
      presetId: sessionPresetId,
    };
    if (projectPath) {
      ensureSavedProject(projectPath);
      expandProject(projectPath);
    }
    setWorkspace((current) => bindDraftToSession(current, paneId, nextActive, draftContent.key));
    void queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
    return nextActive;
  }

  const executePrompt = useCallback(
    async (sessionId: string, blocks: AgentPromptInput[]): Promise<boolean> => {
      const turnId = crypto.randomUUID();
      discardedSessionsRef.current.delete(sessionId);
      pendingCompletionNotifyRef.current.delete(sessionId);
      setUnreadSessionIds((current) => markSessionRead(current, sessionId));
      const openPane = findPaneBySessionId(workspaceRef.current, sessionId);
      const openPanePresetId =
        openPane?.content.kind === "session" ? openPane.content.presetId : undefined;
      const sessionPresetId =
        sessionPresetByIdRef.current.get(sessionId) ??
        allSessionsRef.current.find((item) => item.sessionId === sessionId)?.presetId ??
        openPanePresetId ??
        defaultPresetId;
      setSessions((current) => {
        const base = current[sessionId] ?? createSessionState();
        const next = startLocalTurn(base, { id: turnId, blocks });
        writeSessionSentImages(sessionPresetId, sessionId, next);
        return { ...current, [sessionId]: next };
      });

      try {
        const response = await api.prompt({ sessionId, prompt: blocks });
        const promptNow = new Date().toISOString();
        queryClient.setQueryData<Record<string, AgentSessionMeta>>(
          ["agent", "session-meta"],
          (prev) => {
            const key = `${sessionPresetId}:${sessionId}`;
            const cur = prev?.[key];
            return {
              ...(prev ?? {}),
              [key]: {
                presetId: cur?.presetId ?? sessionPresetId,
                sessionId,
                ...(cur?.customTitle ? { customTitle: cur.customTitle } : {}),
                ...(cur?.pinned
                  ? { pinned: true, ...(cur.pinnedAt ? { pinnedAt: cur.pinnedAt } : {}) }
                  : {}),
                lastPromptAt: promptNow,
              },
            };
          },
        );
        setSessions((current) => {
          const base = current[sessionId];
          if (!base) return current;
          return { ...current, [sessionId]: finishLocalTurn(base, turnId, { ok: true, response }) };
        });
        if (response.stopReason !== "cancelled") {
          setUnreadSessionIds((current) =>
            markSessionUnread(current, sessionId, visibleSessionIdsRef.current),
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
          markSessionUnread(current, sessionId, visibleSessionIdsRef.current),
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

  async function handleSendPromptForPane(
    paneId: string,
    blocks: AgentPromptInput[],
  ): Promise<boolean> {
    const pane = workspaceRef.current.panes[paneId];
    if (!pane) return false;
    let target: ActiveSession;
    if (pane.content.kind === "draft") {
      target = await createSessionForDraft(paneId, pane.content);
    } else if (pane.content.kind === "session") {
      target = pane.content;
      // 若该会话正通过本地快照秒开并在后台同步 session/load，先等同步结束再发消息，避免撞车。
      const pendingLoad = loadingPromisesRef.current.get(target.sessionId);
      if (pendingLoad) await pendingLoad;
      if (loadErrorsRef.current[target.sessionId]) return false;
    } else {
      return false;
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
      setUnreadSessionIds((current) => markSessionRead(current, target.sessionId));
      setSidebarViewPrefs((prev) => {
        if (!prev.manualSessionOrder.includes(target.sessionId)) return prev;
        const next = {
          ...prev,
          manualSessionOrder: prev.manualSessionOrder.filter((id) => id !== target.sessionId),
        };
        writeSidebarViewPrefs(next);
        return next;
      });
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
    setLoadErrorsBySession((current) => {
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
    setWorkspace((current) => {
      const openedPane = findPaneBySessionId(current, target.sessionId);
      if (!openedPane) return current;
      if (countPanes(current.root) > 1) {
        return closePane(current, openedPane.id);
      }
      return setEmptyInPane(current, openedPane.id);
    });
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
    const result = await api.deleteSession({
      sessionId: target.sessionId,
      presetId: targetPresetId,
    });
    cleanupLocalSession(target, { clearDraft: true });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["agent", "deleted-sessions"] }),
    ]);
    if (result?.mode === "hidden") {
      toast.info(t("coding.workspace.deleteSessionHiddenToast"));
    }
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
  // 如果右侧面板正处于全屏则先退回分栏；优先匹配焦点窗格，若指定了 project 且焦点窗格不匹配则聚焦对应的已开窗格；
  // 焦点窗格处于 empty 时自动打开新聊天草稿，最后交由聚焦中的 CodingMain 消费填入输入框。
  const autoDraftContext = useRef({ currentProject, openDraftInTargetPane });
  autoDraftContext.current = { currentProject, openDraftInTargetPane };
  useEffect(() => {
    const alignTargetPane = (targetProject?: string | null) => {
      const ws = workspaceRef.current;
      const focused = getFocusedPane(ws);
      if (!focused) return;
      if (focused.content.kind === "empty") {
        autoDraftContext.current.openDraftInTargetPane(
          focused.id,
          targetProject ?? autoDraftContext.current.currentProject ?? null,
        );
        return;
      }
      if (targetProject === undefined || targetProject === null) return;
      const focusedProject =
        focused.content.kind === "session" ? focused.content.project : focused.content.project;
      if (focusedProject === targetProject) return;
      for (const paneId of collectPaneIds(ws.root)) {
        const candidate = ws.panes[paneId];
        if (!candidate) continue;
        const candidateProject =
          candidate.content.kind === "session"
            ? candidate.content.project
            : candidate.content.kind === "draft"
              ? candidate.content.project
              : undefined;
        if (candidateProject === targetProject) {
          setWorkspace((current) => setFocusedPane(current, paneId));
          return;
        }
      }
    };

    const offComposer = composerRequests.subscribe((request) => {
      if (!request.text && !request.attachments?.length) return false;
      alignTargetPane(request.project);
      return false;
    });
    const offAttachment = attachmentRequests.subscribe((request) => {
      alignTargetPane(request.project);
      return false;
    });
    const offMention = mentionRequests.subscribe(() => {
      alignTargetPane(null);
      return false;
    });
    return () => {
      offComposer();
      offAttachment();
      offMention();
    };
  }, []);

  const rightPanelVisible = rightPanelOpen;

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
    if (rightPanelVisible && layout["coding-right-sidebar"] === 0) {
      rightApplied.current = false;
      setRightPanelOpen(false);
    }
  }

  const toggleRightPanel = useCallback(() => {
    setRightPanelOpen((open) => !open);
  }, []);

  useEffect(() => {
    registerRightSidebarToggle(toggleRightPanel);
    return () => registerRightSidebarToggle(null);
  }, [registerRightSidebarToggle, toggleRightPanel]);

  function openRightFeature(kind: Exclude<RightTabKind, "blank">, options?: OpenFeatureOptions) {
    setRightPanelOpen(true);
    rightPanelContent.current?.openFeature(kind, options);
  }

  useEffect(() => {
    if (!isDesktop) return;
    return onBrowserControl((event) => {
      if (event.type === "openTab") {
        if (event.activate) {
          setRightPanelOpen(true);
        }
        rightPanelContent.current?.openFeature("browser", {
          id: event.tabId,
          url: event.url,
          activate: event.activate,
        });
      } else if (event.type === "focusTab") {
        setRightPanelOpen(true);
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

  useEffect(() => {
    if (!isDesktop) return;
    return browserRequests.subscribe((request) => {
      setRightPanelOpen(true);
      rightPanelContent.current?.openFeature("browser", {
        url: request.url,
        ...(request.project ? { project: request.project } : {}),
      });
      return true;
    });
  }, []);

  function openLinksInBrowser(event: MouseEvent) {
    if (!isDesktop || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    const link = (event.target as Element).closest?.("a[href]");
    if (
      !(link instanceof HTMLAnchorElement) ||
      link.closest("[data-coding-browser], #coding-browser, [data-surface='sidebar']") ||
      // BlockNote 正文链接已在 mouseup 阶段由 NoteEditor.links.onClick 统一接管，避免 click 阶段再次触发打开。
      link.matches('a[data-inline-content-type="link"]')
    )
      return;
    const rawHref = link.getAttribute("href") ?? "";
    // 放行应用内路由跳转（设置、笔记、画布等），避免被当成外链或本地文件路径拦进内置浏览器。
    if (
      rawHref === "/" ||
      rawHref.startsWith("/settings") ||
      rawHref.startsWith("/notes") ||
      rawHref.startsWith("/canvas")
    ) {
      return;
    }
    const paneProjectAttr = (event.target as Element)
      .closest?.("[data-pane-project]")
      ?.getAttribute("data-pane-project");
    const linkProject = paneProjectAttr || currentProject;
    const target = resolveFileLinkTarget(rawHref, linkProject, projects);
    if (target !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopPropagation();
      if (!target) return;
      fileRequests.send(target);
      openRightFeature("files", { project: target.project });
      return;
    }
    if (!/^https?:$/.test(link.protocol) || !readBrowserPrefs().openLinksInBrowser) return;
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopPropagation();
    openRightFeature("browser", {
      ...(linkProject ? { project: linkProject } : {}),
      url: link.href,
    });
  }

  const liveSessionState = active ? sessions[active.sessionId] : undefined;
  const previewSnapshot = active ? previewSnapshots[active.sessionId] : undefined;
  const isBackgroundSyncing = Boolean(
    active && loadingSessionIds.has(active.sessionId) && previewSnapshot,
  );
  const activeSessionState = isBackgroundSyncing ? previewSnapshot : liveSessionState;

  // 所有已打开分屏会话完成同步且不在生成中时，更新本地快照供下次秒开。
  useEffect(() => {
    for (const paneId of paneOrder) {
      const content = workspace.panes[paneId]?.content;
      if (content?.kind !== "session") continue;
      const liveState = sessions[content.sessionId];
      if (!liveState?.hydrated || isSessionRunning(liveState)) continue;
      writeSessionSnapshot(content.presetId ?? defaultPresetId, content.sessionId, liveState);
    }
  }, [defaultPresetId, paneOrder, sessions, workspace.panes]);

  // 切换焦点窗格时同步左侧项目高亮与展开态。
  useEffect(() => {
    const targetProject = active?.project ?? draft?.project ?? undefined;
    if (!targetProject) return;
    expandProject(targetProject);
  }, [active?.project, draft?.project, expandProject]);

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
  const resolveDraftConfig = useCallback(
    (draftContent: ChatPaneDraftContent) => {
      const activeDraftPresetId = enabledAgentById.has(draftContent.presetId)
        ? draftContent.presetId
        : defaultPresetId;
      const activeTemplate = effectiveTemplatesByPreset[activeDraftPresetId];
      if (!activeTemplate) return undefined;
      const activeChoices = readProjectConfigChoices(
        draftContent.project ?? undefined,
        activeDraftPresetId,
      );
      const mergedChoices = mergeDefaultPermissionChoices(
        activeTemplate,
        activeChoices,
        codingDefaultPermission,
        draftContent.modeOverride,
      );
      return applyConfigChoicesToTemplate(activeTemplate, mergedChoices);
    },
    [
      codingDefaultPermission,
      defaultPresetId,
      draftConfigRevision,
      effectiveTemplatesByPreset,
      enabledAgentById,
    ],
  );

  const firstDraftPaneIdByProject = useMemo(() => {
    const map = new Map<string, string>();
    for (const paneId of paneOrder) {
      const content = workspace.panes[paneId]?.content;
      if (content?.kind !== "draft") continue;
      const key = content.project ?? "__projectless__";
      if (!map.has(key)) map.set(key, paneId);
    }
    return map;
  }, [paneOrder, workspace.panes]);

  const agentOptions = useMemo(
    () => enabledAgents.map((agent) => ({ id: agent.presetId, name: agent.preset.name })),
    [enabledAgents],
  );

  const agentDisplayNameForPreset = useCallback(
    (presetId: AgentPresetId) => {
      const instance = enabledAgentById.get(presetId);
      return (
        instance?.preset.name ||
        instance?.agentInfo?.name ||
        connectResult.agentInfo?.name ||
        agentStatus.activePreset.name ||
        "ACP Agent"
      );
    },
    [agentStatus.activePreset.name, connectResult.agentInfo?.name, enabledAgentById],
  );

  const findSessionMeta = useCallback(
    (info: Pick<AgentSessionInfo, "sessionId" | "presetId">): AgentSessionMeta | undefined => {
      if (info.presetId) {
        const exact = sessionMetaMap[`${info.presetId}:${info.sessionId}`];
        if (exact) return exact;
      }
      return Object.values(sessionMetaMap).find((item) => item.sessionId === info.sessionId);
    },
    [sessionMetaMap],
  );

  const activeInfo = active ? allSessions.find((s) => s.sessionId === active.sessionId) : undefined;
  const activeTitle = active
    ? sessionDisplayTitle(
        activeInfo ?? { sessionId: active.sessionId, title: null },
        activeSessionState,
        findSessionMeta({ sessionId: active.sessionId, presetId: active.presetId }),
      )
    : undefined;

  function projectActions(path: string): RowAction[] {
    const key = canonicalProjectPath(path);
    const isPinned = pinnedProjects.some((item) => canonicalProjectPath(item) === key);
    const actions: RowAction[] = [
      {
        key: "pin",
        label: isPinned ? t("coding.workspace.unpin") : t("coding.workspace.pinProject"),
        icon: isPinned ? PinOff : Pin,
        onSelect: () =>
          void runAction(() => togglePinProject(path), t("coding.workspace.pinProjectError")),
      },
      {
        key: "copy",
        label: t("coding.workspace.copy"),
        icon: Copy,
        children: [
          {
            key: "copy-name",
            label: t("coding.workspace.copyProjectName"),
            onSelect: () =>
              void navigator.clipboard
                .writeText(projectName(path))
                .catch(() => setError(t("coding.workspace.copyProjectNameError"))),
          },
          {
            key: "copy-path",
            label: t("coding.workspace.copyFullPath"),
            onSelect: () =>
              void navigator.clipboard
                .writeText(path)
                .catch(() => setError(t("coding.workspace.copyFullPathError"))),
          },
        ],
      },
      {
        key: "settings",
        label: t("coding.workspace.projectSettings"),
        icon: Gauge,
        children: [
          {
            key: "context-budget",
            label: t("coding.workspace.viewContextBudget"),
            icon: Gauge,
            onSelect: () => openProjectContextBudget(path),
          },
          {
            key: "files",
            label: t("coding.workspace.browseFiles"),
            icon: FolderOpen,
            onSelect: () => openRightFeature("files", { project: path }),
          },
          {
            key: "terminal",
            label: t("coding.workspace.openInTerminal"),
            icon: Terminal,
            disabled: !isDesktop,
            onSelect: () => openRightFeature("terminal", { project: path }),
          },
        ],
      },
      {
        key: "reveal",
        label: t("coding.workspace.revealInFinder"),
        icon: Folder,
        disabled: !isDesktop,
        onSelect: () =>
          void fileReveal(path).catch(() => setError(t("coding.workspace.revealInFinderError"))),
      },
      {
        key: "delete",
        label: t("coding.workspace.deleteProject"),
        icon: Trash2,
        destructive: true,
        separatorBefore: true,
        onSelect: () => requestDeleteProject(path),
      },
    ];
    return actions;
  }

  function sessionActions(item: SidebarSessionItem): RowAction[] {
    const { info, archived, projectPath, pinned } = item;
    const title = sessionDisplayTitle(info, sessions[info.sessionId], findSessionMeta(info));
    const isUnread = unreadSessionIds.has(info.sessionId);
    const projectPinned =
      Boolean(projectPath) &&
      pinnedProjects.some(
        (p) => canonicalProjectPath(p) === canonicalProjectPath(projectPath ?? ""),
      );

    const actions: RowAction[] = [
      {
        key: "rename",
        label: t("coding.workspace.rename"),
        icon: Pencil,
        onSelect: () => {
          if (!isSplit && active?.sessionId === info.sessionId) {
            preventTitleMenuCloseFocusRef.current = true;
            inlineRenameCommittedRef.current = false;
            setInlineRename({ info, draft: title, initial: title });
          } else {
            setRenameTarget(info);
          }
        },
      },
      {
        key: "pin-session",
        label: pinned ? t("coding.workspace.unpin") : t("coding.workspace.pinSession"),
        icon: pinned ? PinOff : Pin,
        onSelect: () =>
          void runAction(() => togglePinSession(info), t("coding.workspace.pinSessionError")),
      },
    ];

    if (projectPath) {
      actions.push({
        key: "pin-project",
        label: projectPinned
          ? t("coding.workspace.unpinWholeProject")
          : t("coding.workspace.pinWholeProject"),
        icon: projectPinned ? PinOff : Pin,
        onSelect: () =>
          void runAction(
            () => togglePinProject(projectPath),
            t("coding.workspace.pinProjectError"),
          ),
      });
    }

    if (!archived) {
      actions.push({
        key: "unread",
        label: isUnread ? t("coding.workspace.markRead") : t("coding.workspace.markUnread"),
        icon: isUnread ? MailOpen : Mail,
        onSelect: () =>
          setUnreadSessionIds((current) =>
            isUnread
              ? markSessionRead(current, info.sessionId)
              : markSessionUnreadManual(current, info.sessionId),
          ),
      });
    }

    actions.push({
      key: "copy",
      label: t("coding.workspace.copy"),
      icon: Copy,
      separatorBefore: true,
      children: [
        {
          key: "copy-title",
          label: t("coding.workspace.copyTitle"),
          onSelect: () =>
            void navigator.clipboard
              .writeText(title)
              .catch(() => setError(t("coding.workspace.copyTitleError"))),
        },
        {
          key: "copy-id",
          label: t("coding.workspace.copySessionId"),
          onSelect: () =>
            void navigator.clipboard
              .writeText(info.sessionId)
              .catch(() => setError(t("coding.workspace.copySessionIdError"))),
        },
        ...(info.cwd
          ? [
              {
                key: "copy-cwd",
                label: t("coding.workspace.copyCwd"),
                onSelect: () =>
                  void navigator.clipboard
                    .writeText(info.cwd)
                    .catch(() => setError(t("coding.workspace.copyCwdError"))),
              },
            ]
          : []),
      ],
    });

    actions.push(
      {
        key: archived ? "unarchive" : "archive",
        label: archived ? t("coding.workspace.restoreSession") : t("coding.workspace.archive"),
        icon: archived ? ArchiveRestore : Archive,
        separatorBefore: true,
        onSelect: () =>
          void runAction(
            () => (archived ? unarchiveSession(info) : archiveSession(info)),
            archived
              ? t("coding.workspace.restoreSessionError")
              : t("coding.workspace.archiveSessionError"),
          ),
      },
      {
        key: "delete",
        label: t("coding.workspace.delete"),
        icon: Trash2,
        destructive: true,
        onSelect: () => setDeleteTarget(info),
      },
    );

    return actions;
  }

  const startSidebarSessionDrag = useCallback(
    (info: AgentSessionInfo, projectPath: string | undefined, event: DragEvent<HTMLElement>) => {
      if (busy) {
        event.preventDefault();
        return;
      }
      const title = sessionDisplayTitle(
        info,
        sessionsRef.current[info.sessionId],
        sessionMetaRef.current[`${info.presetId ?? defaultPresetId}:${info.sessionId}`] ??
          Object.values(sessionMetaRef.current).find((item) => item.sessionId === info.sessionId),
      );
      event.dataTransfer.effectAllowed = "copyMove";
      event.dataTransfer.setData(CHAT_DRAG_MIME, info.sessionId);
      setDraggingPayload({
        kind: "sidebar-session",
        session: {
          sessionId: info.sessionId,
          cwd: info.cwd,
          project: projectPath,
          presetId: info.presetId,
        },
        info,
        title,
      });
    },
    [busy, defaultPresetId],
  );

  const startSidebarNewChatDrag = useCallback(
    (projectPath: string | null, event: DragEvent<HTMLElement>) => {
      if (busy) {
        event.preventDefault();
        return;
      }
      event.dataTransfer.effectAllowed = "copyMove";
      event.dataTransfer.setData(CHAT_DRAG_MIME, projectPath ?? "new-chat");
      setDraggingPayload({
        kind: "sidebar-new-chat",
        project: projectPath,
        title: t("coding.workspace.newChat"),
      });
    },
    [busy, t],
  );

  const getPaneMeta = useCallback(
    (pane: ChatPane) => {
      if (pane.content.kind === "session") {
        const sid = pane.content.sessionId;
        const info = allSessionsRef.current.find((item) => item.sessionId === sid);
        return {
          title: sessionDisplayTitle(
            info ?? { sessionId: sid, title: null },
            sessions[sid],
            findSessionMeta({ sessionId: sid, presetId: pane.content.presetId }),
          ),
          projectLabel: pane.content.project ? projectName(pane.content.project) : undefined,
          projectPath: pane.content.project,
          indicator: resolveSessionIndicator({
            hasPendingApproval: pendingApprovalSessionIds.has(sid),
            isRunning: isSessionRunning(sessions[sid]),
            isUnread: unreadSessionIds.has(sid),
          }),
        };
      }
      if (pane.content.kind === "draft") {
        return {
          title: t("coding.workspace.newChat"),
          projectLabel: pane.content.project ? projectName(pane.content.project) : undefined,
          projectPath: pane.content.project ?? undefined,
        };
      }
      return { title: t("coding.workspace.noOpenSession") };
    },
    [findSessionMeta, pendingApprovalSessionIds, sessions, t, unreadSessionIds],
  );

  const handleStartPaneDrag = useCallback(
    (pane: ChatPane, event: DragEvent<HTMLElement>) => {
      const meta = getPaneMeta(pane);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(CHAT_DRAG_MIME, pane.id);
      setDraggingPayload({
        kind: "pane",
        paneId: pane.id,
        title: meta.title,
      });
    },
    [getPaneMeta],
  );

  const handleDropOnPane = useCallback(
    (targetPaneId: string, zone: DropZone) => {
      const payload = draggingPayload;
      if (!payload) return;

      if (payload.kind === "pane") {
        setWorkspace((current) =>
          movePane(current, payload.paneId, targetPaneId, zone, `split-${crypto.randomUUID()}`),
        );
        return;
      }

      if (payload.kind === "sidebar-session") {
        if (zone === "center") {
          void openSessionInTargetPane(targetPaneId, payload.session, payload.info);
        } else {
          void splitWithSession(targetPaneId, zone, payload.session, payload.info);
        }
        return;
      }

      if (zone === "center") {
        openDraftInTargetPane(targetPaneId, payload.project);
      } else {
        splitWithNewDraft(targetPaneId, zone, payload.project);
      }
    },
    [
      draggingPayload,
      openDraftInTargetPane,
      openSessionInTargetPane,
      splitWithNewDraft,
      splitWithSession,
    ],
  );

  const canSplitDrag = useMemo(() => {
    if (!draggingPayload) return false;
    if (draggingPayload.kind === "pane") return true;
    if (
      draggingPayload.kind === "sidebar-session" &&
      findPaneBySessionId(workspace, draggingPayload.session.sessionId)
    ) {
      return true;
    }
    return canSplitMore;
  }, [canSplitMore, draggingPayload, workspace]);

  const presetIdForSession = useCallback(
    (sid: string): AgentPresetId => {
      const openPane = findPaneBySessionId(workspaceRef.current, sid);
      const openPreset =
        openPane?.content.kind === "session" ? openPane.content.presetId : undefined;
      return (
        openPreset ??
        sessionPresetByIdRef.current.get(sid) ??
        allSessionsRef.current.find((item) => item.sessionId === sid)?.presetId ??
        defaultPresetId
      );
    },
    [defaultPresetId],
  );

  const renderChatPane = (pane: ChatPane, { isFocused }: { isFocused: boolean }) => {
    const paneSession = pane.content.kind === "session" ? pane.content : undefined;
    const paneDraft = pane.content.kind === "draft" ? pane.content : undefined;
    const panePresetId: AgentPresetId =
      paneSession?.presetId ?? paneDraft?.presetId ?? defaultPresetId;
    const paneProject = paneSession
      ? paneSession.project
      : paneDraft
        ? (paneDraft.project ?? undefined)
        : project;
    const paneLiveState = paneSession ? sessions[paneSession.sessionId] : undefined;
    const panePreviewSnapshot = paneSession ? previewSnapshots[paneSession.sessionId] : undefined;
    const paneSyncing = Boolean(
      paneSession && loadingSessionIds.has(paneSession.sessionId) && panePreviewSnapshot,
    );
    const paneSessionState = paneSyncing ? panePreviewSnapshot : paneLiveState;
    const paneDraftConfig = paneDraft ? resolveDraftConfig(paneDraft) : undefined;
    const paneInfo = paneSession
      ? allSessions.find((s) => s.sessionId === paneSession.sessionId)
      : undefined;
    const paneKey = paneSession
      ? pane.boundDraft?.sessionId === paneSession.sessionId
        ? pane.boundDraft.key
        : paneSession.sessionId
      : (paneDraft?.key ?? pane.id);
    const firstMatchingDraftId = paneDraft
      ? firstDraftPaneIdByProject.get(paneDraft.project ?? "__projectless__")
      : undefined;
    const paneDraftKey = composerDraftKey({
      sessionId: paneSession?.sessionId,
      draftProject: paneDraft ? paneDraft.project : undefined,
      ...(paneDraft && firstMatchingDraftId && firstMatchingDraftId !== pane.id
        ? { draftId: paneDraft.key }
        : {}),
    });

    return (
      <CodingMain
        key={paneKey}
        api={api}
        agentName={agentDisplayNameForPreset(panePresetId)}
        agentOptions={agentOptions}
        selectedAgentId={panePresetId}
        onSelectAgent={(nextPresetId) => {
          if (!paneDraft) return;
          setWorkspace((current) =>
            updatePaneDraft(current, pane.id, (prev) => ({
              ...prev,
              presetId: nextPresetId,
              modeOverride: undefined,
            })),
          );
          saveProjectAgentPreset(paneDraft.project ?? undefined, nextPresetId);
          setDraftConfigRevision((n) => n + 1);
        }}
        onManageAgents={() =>
          void navigate({
            to: "/settings/coding/editor",
            state: { settingsReturnTo: "/" },
          })
        }
        capabilities={capabilitiesForPreset(panePresetId)}
        localMcps={extractLocalMcpStatuses(agentStatus)}
        localSkills={activeLocalSkills}
        project={paneProject}
        projectMenuDisabled={busy}
        projects={projects}
        onSelectProject={(path) => selectProjectInPane(pane.id, path)}
        onChooseProject={() =>
          void runAction(async () => {
            const path = await pickProject();
            if (path) selectProjectInPane(pane.id, path);
          }, t("coding.workspace.pickProjectError"))
        }
        sessionId={paneSession?.sessionId}
        sessionPresetId={paneSession?.presetId}
        sessionState={paneSessionState}
        childSessions={pickChildSessions(paneSessionState)}
        onCancelSubagent={
          paneSession
            ? (childSessionId) =>
                api.cancel({
                  sessionId: childSessionId,
                  presetId: paneSession.presetId,
                })
            : undefined
        }
        draftConfigOptions={paneDraftConfig?.configOptions}
        draftModes={paneDraftConfig?.modes}
        draftAvailableCommands={effectiveTemplatesByPreset[panePresetId]?.availableCommands}
        onDraftConfigChange={(configId, value) => {
          if (!paneDraft) return;
          const activeDraftPresetId = enabledAgentById.has(paneDraft.presetId)
            ? paneDraft.presetId
            : defaultPresetId;
          const activeTemplate = effectiveTemplatesByPreset[activeDraftPresetId];
          const modeOption = activeTemplate?.configOptions.find(
            (option) =>
              option.type === "select" && (option.category === "mode" || option.id === "mode"),
          );
          const isModeConfig =
            configId === "mode" || Boolean(modeOption && configId === modeOption.id);
          if (isModeConfig && typeof value === "string") {
            setWorkspace((current) =>
              updatePaneDraft(current, pane.id, (prev) => ({
                ...prev,
                modeOverride: value,
              })),
            );
          }
          saveProjectConfigChoice(
            paneDraft.project ?? undefined,
            configId,
            value,
            activeDraftPresetId,
          );
          setDraftConfigRevision((n) => n + 1);
        }}
        draftKey={paneDraftKey}
        loading={Boolean(
          paneSession && loadingSessionIds.has(paneSession.sessionId) && !panePreviewSnapshot,
        )}
        syncing={paneSyncing}
        restoring={restoring}
        loadError={paneSession ? loadErrorsBySession[paneSession.sessionId] : undefined}
        onRetryLoad={
          paneSession
            ? () =>
                void openSessionInTargetPane(pane.id, paneSession, paneInfo, { forceReload: true })
            : undefined
        }
        onDeleteSession={paneSession && paneInfo ? () => setDeleteTarget(paneInfo) : undefined}
        error={isFocused ? error : undefined}
        approvals={
          paneSession
            ? allApprovals.filter(
                (entry) =>
                  entry.sessionId === paneSession.sessionId ||
                  resolveRootSessionId(entry.sessionId) === paneSession.sessionId,
              )
            : []
        }
        onRespondPermission={respondPermission}
        queuedPrompts={
          paneSession
            ? promptQueue.queue.filter((entry) => entry.sessionId === paneSession.sessionId)
            : []
        }
        onQueuePrompt={promptQueue.enqueue}
        onSteerPrompt={(entry) =>
          promptQueue.steer(
            entry,
            () =>
              api.cancel({
                sessionId: entry.sessionId,
                presetId: presetIdForSession(entry.sessionId),
              }),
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
                presetId: presetIdForSession(sid),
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
          if (paneSession) void promptQueue.drain(paneSession.sessionId, executePrompt);
        }}
        onSendPrompt={(blocks) => handleSendPromptForPane(pane.id, blocks)}
        onConfigOptionsUpdated={(sid, configOptions) => {
          const ownerPreset = presetIdForSession(sid);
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
            const ownerPreset = presetIdForSession(sid);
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
        canCreateDraft={Boolean(paneDraft)}
        isFocused={isFocused}
        onOpenGitCommit={() => openRightFeature("git", { initialView: "uncommitted" })}
        onOpenWorktreeProject={(path) => selectProjectInPane(pane.id, path)}
        onOpenContextBudget={() => openProjectContextBudget(paneProject)}
        onSlashAction={async (action) => {
          if (action === "new") openDraftInTargetPane(pane.id, paneProject ?? null);
          else if (action === "diff") {
            openRightFeature("git", { initialView: "uncommitted" });
          }
        }}
      />
    );
  };

  const isSplit = countPanes(workspace.root) > 1;
  const topLeftPaneId = findTopLeftPaneId(workspace.root);
  const topRightPaneId = findTopRightPaneId(workspace.root);
  // 卡片顶边位于 y = 7px（6px 外边距 + 1px 边框），40px 顶栏垂直居中时圆心落在 y = 27px，
  // 既给标签页与按钮留出 6~7px 顶部呼吸间距，又与红绿灯（y=21, 圆心 27px）和展开态左栏开关齐平
  const cardHeaderHeightClass = "h-10";
  const singleCardSurfaceClass = "rounded-xl border border-border";

  const inlineRenameSessionId = inlineRename?.info.sessionId;
  useEffect(() => {
    if (!inlineRenameSessionId) return;
    const focusInput = () => {
      const input = inlineRenameInputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    };
    focusInput();
    const raf = window.requestAnimationFrame(focusInput);
    return () => window.cancelAnimationFrame(raf);
  }, [inlineRenameSessionId]);

  useEffect(() => {
    if (!inlineRenameSessionId) return;
    if (isSplit || active?.sessionId !== inlineRenameSessionId) {
      setInlineRename(null);
    }
  }, [active?.sessionId, inlineRenameSessionId, isSplit]);

  const commitInlineRename = () => {
    if (inlineRenameCommittedRef.current || !inlineRename) return;
    inlineRenameCommittedRef.current = true;
    const { info, draft, initial } = inlineRename;
    setInlineRename(null);
    if (draft.trim() === initial.trim()) return;
    void runAction(() => renameSession(info, draft), t("coding.workspace.renameSessionError"));
  };

  const cancelInlineRename = () => {
    inlineRenameCommittedRef.current = true;
    setInlineRename(null);
  };

  const activeSessionItem = useMemo((): SidebarSessionItem | undefined => {
    if (!active) return undefined;
    for (const group of sidebarViewModel.groups) {
      const matched = group.sessions.find((item) => item.info.sessionId === active.sessionId);
      if (matched) return matched;
    }
    const archivedEntry = archivedSessions.find((s) => s.sessionId === active.sessionId);
    const meta = findSessionMeta({ sessionId: active.sessionId, presetId: active.presetId });
    const info: AgentSessionInfo = activeInfo ?? {
      sessionId: active.sessionId,
      cwd: active.cwd,
      title: archivedEntry?.title ?? null,
      updatedAt: archivedEntry?.updatedAt ?? null,
      presetId: active.presetId,
    };
    return {
      info,
      archived: Boolean(archivedEntry),
      archivedAt: archivedEntry?.archivedAt,
      projectPath: currentProject,
      pinned: Boolean(meta?.pinned),
      pinnedAtMs: meta?.pinnedAt ? Date.parse(meta.pinnedAt) || 0 : 0,
      autoPinned: false,
      effectiveUpdatedMs: info.updatedAt ? Date.parse(info.updatedAt) || 0 : 0,
      effectivePromptMs: 0,
      relativeTime: "",
      presetId: active.presetId,
    };
  }, [active, activeInfo, archivedSessions, currentProject, findSessionMeta, sidebarViewModel]);

  const activeSessionActions = activeSessionItem ? sessionActions(activeSessionItem) : [];

  const leftSidebarToggleButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")}
          className="text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          <SidebarToggleIcon side="left" open={sidebarOpen} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")}
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>[</Kbd>
        </KbdGroup>
      </TooltipContent>
    </Tooltip>
  );

  const collapsedNewChatButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={t("coding.workspace.newChat")}
          disabled={busy}
          onClick={() => openDraft(null)}
        >
          <SquarePen />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("coding.workspace.newChat")}</TooltipContent>
    </Tooltip>
  );

  const rightSidebarToggleButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={
            rightPanelVisible ? t("shell.collapseRightSidebar") : t("shell.expandRightSidebar")
          }
          className="text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={toggleRightPanel}
        >
          <SidebarToggleIcon side="right" open={rightPanelVisible} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {rightPanelVisible ? t("shell.collapseRightSidebar") : t("shell.expandRightSidebar")}
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>]</Kbd>
        </KbdGroup>
      </TooltipContent>
    </Tooltip>
  );

  return (
    <div
      className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      onClickCapture={openLinksInBrowser}
    >
      <ResizablePanelGroup
        orientation="horizontal"
        className="min-h-0 min-w-0 flex-1"
        onLayoutChanged={syncCollapsedByDrag}
      >
        <CodingSidebarPanel
          panelRef={sidebarPanel}
          defaultWidth={initialSidebarOpen ? initialSidebarWidth : 0}
          onWidthChange={syncSidebarWidth}
        >
          <aside
            inert={!sidebarOpen}
            aria-label={t("coding.workspace.sidebarAria")}
            data-surface="sidebar"
            className="isolate flex h-full min-h-0 flex-col"
          >
            {/* 左栏顶部窗口拖拽区：pt-1.5 补齐卡片顶部 6px 外边距，使左栏开关圆心落在 (82px, 27px)，与红绿灯和收起态完全齐平 */}
            <div
              data-drag-region
              className={`flex h-12 shrink-0 items-center pt-1.5 select-none ${
                isDesktop ? "pl-[82px]" : "pl-2.5"
              }`}
            >
              <div className="flex shrink-0 items-center gap-1" data-no-drag>
                {leftSidebarToggleButton}
              </div>
            </div>
            <header className="flex shrink-0 flex-col gap-0.5 pt-0.5 pr-1 pb-2.5 pl-2.5">
              <Button
                variant="ghost"
                className="h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:text-text-tertiary"
                disabled={busy}
                draggable={!busy}
                onDragStart={(event) => startSidebarNewChatDrag(null, event)}
                onDragEnd={clearDrag}
                onClick={() => openDraft(null)}
              >
                <SquarePen /> {t("coding.workspace.newChat")}
              </Button>
              <Button
                variant="ghost"
                className="h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:text-text-tertiary"
                asChild
              >
                <Link to="/notes">
                  <NotebookText /> {t("shell.nav.notes")}
                </Link>
              </Button>
              <Button
                variant="ghost"
                className="h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:text-text-tertiary"
                asChild
              >
                <Link to="/canvas">
                  <PenTool /> {t("shell.nav.canvas")}
                </Link>
              </Button>
            </header>
            <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-auto overscroll-y-contain pt-1 pr-1 pb-2.5 pl-2.5">
              <CodingSidebarList
                viewModel={sidebarViewModel}
                prefs={sidebarViewPrefs}
                onChangePrefs={updateSidebarViewPrefs}
                availableAgents={availableAgentsForMenu}
                agentLabels={agentLabels}
                unreadCount={unreadSessionIds.size}
                expandedGroups={expandedGroups}
                onToggleGroup={toggleGroup}
                loadingProjects={savedProjectsQuery.isPending}
                loadingSessions={
                  sidebarViewPrefs.archivedOnly
                    ? archivedSessionsQuery.isPending
                    : canListSessions && allSessionsQuery.isPending
                }
                sessionsError={
                  sidebarViewPrefs.archivedOnly
                    ? archivedSessionsQuery.isError
                    : canListSessions && allSessionsQuery.isError
                }
                onRetrySessions={() => {
                  if (sidebarViewPrefs.archivedOnly) {
                    void archivedSessionsQuery.refetch();
                  } else {
                    void allSessionsQuery.refetch();
                  }
                }}
                disabled={busy}
                activeSessionId={active?.sessionId}
                openInSplitIds={openInSplitSessionIds}
                resolveSessionTitle={(item) =>
                  sessionDisplayTitle(
                    item.info,
                    sessions[item.info.sessionId],
                    findSessionMeta(item.info),
                  )
                }
                onPickProject={() =>
                  void runAction(async () => {
                    await pickProject();
                  }, t("coding.workspace.pickProjectError"))
                }
                onOpenSession={(item) => {
                  if (item.archived) {
                    toast.info(t("coding.workspace.archivedInfoToast"));
                    return;
                  }
                  void loadExistingSession(
                    {
                      sessionId: item.info.sessionId,
                      cwd: item.info.cwd,
                      project: item.projectPath,
                      presetId: item.info.presetId,
                    },
                    item.info,
                  );
                }}
                onNewChatInProject={(targetPath) => openDraft(targetPath)}
                onNewChatDragStart={startSidebarNewChatDrag}
                onNewChatDragEnd={clearDrag}
                onDragSessionStart={(item, event) => {
                  if (item.archived) {
                    event.preventDefault();
                    return;
                  }
                  startSidebarSessionDrag(item.info, item.projectPath, event);
                }}
                onDragSessionEnd={clearDrag}
                onQuickArchive={(info) =>
                  void runAction(
                    () => archiveSession(info),
                    t("coding.workspace.archiveSessionError"),
                  )
                }
                onQuickUnarchive={(info) =>
                  void runAction(
                    () => unarchiveSession(info),
                    t("coding.workspace.restoreSessionError"),
                  )
                }
                onReorderProject={handleReorderProject}
                onReorderSession={handleReorderSession}
                projectActions={projectActions}
                sessionActions={sessionActions}
                onMarkAllRead={() => setUnreadSessionIds(clearAllUnread())}
                onRefresh={() => {
                  void queryClient.invalidateQueries({ queryKey: ["agent", "projects"] });
                  void queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] });
                  void queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] });
                  void queryClient.invalidateQueries({ queryKey: ["agent", "session-meta"] });
                  if (needGitMeta) {
                    void queryClient.invalidateQueries({ queryKey: ["agent", "project-git-meta"] });
                  }
                }}
              />
            </div>
            <SidebarFooterBar />
          </aside>
        </CodingSidebarPanel>

        <ResizableHandle
          aria-label={t("coding.workspace.resizeLeftAria")}
          disabled={!sidebarOpen}
          className={sidebarOpen ? "w-1.5 cursor-col-resize bg-transparent" : "invisible w-0"}
        />

        <ResizablePanel
          id="coding-main"
          minSize={MAIN_MIN_WIDTH}
          className={`isolate flex min-w-0 bg-transparent text-foreground ${
            sidebarOpen
              ? rightPanelVisible
                ? "py-1.5"
                : "py-1.5 pr-1.5"
              : rightPanelVisible
                ? "py-1.5 pl-1.5"
                : "p-1.5"
          }`}
        >
          <div className="relative flex min-h-0 min-w-0 flex-1">
            <div
              className={
                isSplit
                  ? "flex min-h-0 min-w-0 flex-1"
                  : `flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground ${singleCardSurfaceClass}`
              }
            >
              <CodingSplitView
                workspace={workspace}
                compactHeader
                singlePaneHeader={
                  <header
                    data-drag-region
                    className={`flex ${cardHeaderHeightClass} shrink-0 items-center gap-2 pr-2.5 select-none ${
                      !sidebarOpen ? (isDesktop ? "pl-[75px]" : "pl-2.5") : "pl-3.5"
                    }`}
                  >
                    {!sidebarOpen && (
                      <div className="flex shrink-0 items-center gap-1" data-no-drag>
                        {leftSidebarToggleButton}
                        {collapsedNewChatButton}
                      </div>
                    )}
                    {inlineRename && inlineRename.info.sessionId === active?.sessionId ? (
                      <input
                        ref={inlineRenameInputRef}
                        type="text"
                        data-no-drag
                        data-inline-rename-input="true"
                        value={inlineRename.draft}
                        aria-label={t("coding.workspace.rename")}
                        placeholder={t("coding.workspace.rename")}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setInlineRename((prev) => (prev ? { ...prev, draft: nextValue } : prev));
                        }}
                        onKeyDown={(event) => {
                          if (isImeKey(event.nativeEvent)) return;
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitInlineRename();
                          } else if (event.key === "Escape") {
                            event.preventDefault();
                            cancelInlineRename();
                          }
                        }}
                        onBlur={commitInlineRename}
                        className="h-7 w-72 max-w-[min(420px,60vw)] min-w-0 rounded-md border border-ring/60 bg-background px-2 text-[13px] font-medium text-foreground ring-2 ring-ring/20 outline-none"
                      />
                    ) : (
                      activeTitle &&
                      (activeSessionActions.length > 0 ? (
                        <RowDropdownMenu
                          actions={activeSessionActions}
                          align="start"
                          onCloseAutoFocus={(event) => {
                            if (preventTitleMenuCloseFocusRef.current) {
                              preventTitleMenuCloseFocusRef.current = false;
                              event.preventDefault();
                            }
                          }}
                        >
                          <button
                            type="button"
                            data-no-drag
                            className="inline-flex h-7 min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-md px-1.5 text-[13px] font-medium text-foreground transition-colors hover:bg-accent aria-expanded:bg-accent"
                          >
                            <span className="truncate">{activeTitle}</span>
                            <ChevronDown
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-text-tertiary"
                            />
                          </button>
                        </RowDropdownMenu>
                      ) : (
                        <span className="truncate px-1.5 text-[13px] font-medium text-foreground">
                          {activeTitle}
                        </span>
                      ))
                    )}
                    {!rightPanelVisible && (
                      <div className="ml-auto flex shrink-0 items-center gap-0.5" data-no-drag>
                        {rightSidebarToggleButton}
                      </div>
                    )}
                  </header>
                }
                renderPaneHeaderLead={(pane) =>
                  !sidebarOpen && pane.id === topLeftPaneId ? (
                    <div
                      className={`flex shrink-0 items-center gap-1 ${isDesktop ? "pl-[63px]" : ""}`}
                      data-no-drag
                    >
                      {leftSidebarToggleButton}
                      {collapsedNewChatButton}
                    </div>
                  ) : null
                }
                renderPaneHeaderActions={(pane) =>
                  !rightPanelVisible && pane.id === topRightPaneId ? rightSidebarToggleButton : null
                }
                draggingPayload={draggingPayload}
                canSplitDrag={canSplitDrag}
                getPaneMeta={getPaneMeta}
                renderPane={renderChatPane}
                onFocusPane={(paneId) => setWorkspace((current) => setFocusedPane(current, paneId))}
                onClosePane={(paneId) => setWorkspace((current) => closePane(current, paneId))}
                onSplitNewDraft={(paneId, position) => {
                  const target = workspaceRef.current.panes[paneId];
                  const targetProject =
                    target?.content.kind === "session"
                      ? (target.content.project ?? null)
                      : target?.content.kind === "draft"
                        ? target.content.project
                        : (currentProject ?? null);
                  splitWithNewDraft(paneId, position, targetProject);
                }}
                onBranchResize={(splitId, sizes) =>
                  setWorkspace((current) => updateBranchSizes(current, splitId, sizes))
                }
                onStartPaneDrag={handleStartPaneDrag}
                onEndDrag={clearDrag}
                onDropOnPane={handleDropOnPane}
              />
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle
          variant="gap"
          aria-label={t("coding.workspace.resizeRightAria")}
          disabled={!rightPanelVisible}
          className={rightPanelVisible ? undefined : "invisible w-0"}
        />

        <ResizablePanel
          id="coding-right-sidebar"
          panelRef={rightPanel}
          inert={!rightPanelVisible}
          className={
            rightPanelVisible
              ? "my-1.5 mr-1.5 overflow-hidden rounded-xl border border-border bg-background text-foreground"
              : "invisible"
          }
          collapsible
          collapsedSize={0}
          defaultSize={0}
          minSize="240px"
          maxSize="75%"
          onResize={({ inPixels }) => {
            if (!inPixels) return;
            rightPanelWidth.current = inPixels;
          }}
        >
          <CodingPanelTrailingContext value={rightSidebarToggleButton}>
            <CodingRightPanel
              panelRef={rightPanelContent}
              open={rightPanelVisible}
              currentProject={currentProject}
              titlebar={null}
              onActiveTabKindChange={setActiveRightTabKind}
              onOpenInTerminal={(targetProject, dir) =>
                openRightFeature("terminal", {
                  project: targetProject,
                  title: dir.split("/").filter(Boolean).at(-1) ?? t("coding.workspace.terminal"),
                  command: `cd ${shellQuote(dir)}`,
                })
              }
            />
          </CodingPanelTrailingContext>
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
            <AlertDialogTitle>{t("coding.workspace.deleteDialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("coding.workspace.deleteDialogDesc", {
                title: deleteTarget
                  ? sessionDisplayTitle(
                      deleteTarget,
                      sessions[deleteTarget.sessionId],
                      findSessionMeta(deleteTarget),
                    )
                  : "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget) {
                  void runAction(
                    () => deleteSession(deleteTarget),
                    t("coding.workspace.deleteSessionError"),
                  );
                }
              }}
            >
              {t("coding.main.deleteSession")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DeleteProjectDialog
        target={deleteProjectTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteProjectTarget(undefined);
        }}
        onConfirm={(path) => {
          void runAction(
            () => confirmDeleteProject(path),
            t("coding.workspace.deleteProjectError"),
          );
        }}
      />

      <RenameSessionDialog
        open={Boolean(renameTarget)}
        initialTitle={
          renameTarget
            ? sessionDisplayTitle(
                renameTarget,
                sessions[renameTarget.sessionId],
                findSessionMeta(renameTarget),
              )
            : ""
        }
        onOpenChange={(open) => {
          if (!open) setRenameTarget(undefined);
        }}
        onSave={(title) => {
          if (renameTarget) {
            void runAction(
              () => renameSession(renameTarget, title),
              t("coding.workspace.renameSessionError"),
            );
          }
        }}
      />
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
