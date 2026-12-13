import type {
  AgentPresetId,
  AgentSessionInfo,
  AgentSessionMeta,
  ArchivedAgentSession,
  RequestPermissionOutcome,
} from "@sololab/desktop/api";
import {
  Archive,
  ArchiveRestore,
  Camera,
  Columns2,
  Folder,
  NotebookPen,
  PenTool,
  Pin,
  PinOff,
  Settings,
  SquarePen,
} from "lucide-react";
import { type DragEvent, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable.tsx";
import { projectDisplayName } from "@/lib/coding/project-grouping.ts";
import {
  buildSidebarViewModel,
  DEFAULT_SIDEBAR_VIEW_PREFS,
  reorderList,
  type SidebarSessionItem,
  type SidebarViewPrefs,
} from "@/lib/coding/sidebar-view.ts";
import {
  type ChatPane,
  closePane,
  collapseToSinglePane,
  countPanes,
  createInitialWorkspace,
  type DropZone,
  getFocusedPane,
  getVisibleSessionIds,
  MAX_SPLIT_PANES,
  movePane,
  openDraftInPane,
  openSessionInPane,
  type SplitWorkspaceState,
  setFocusedPane,
  splitPane,
  updateBranchSizes,
  updatePaneDraft,
} from "@/lib/coding/split-layout.ts";
import { CodingSidebarList } from "@/pages/coding/coding-sidebar-list.tsx";
import {
  CHAT_DRAG_MIME,
  type ChatDragPayload,
  CodingSplitView,
  type PaneMeta,
} from "@/pages/coding/coding-split-view.tsx";
import type { RowAction } from "@/pages/coding/row-actions.tsx";
import { CodingPaneView } from "./coding-pane-view.tsx";
import {
  MOCK_ACTIVE_SESSIONS,
  MOCK_AGENT_LABELS,
  MOCK_ARCHIVED_SESSIONS,
  MOCK_AVAILABLE_AGENTS,
  MOCK_PROJECT_GIT_META,
  MOCK_PROJECTS,
  MOCK_SESSION_APPROVALS,
  MOCK_SESSION_META,
  MOCK_SESSION_STATES,
  type RightToolId,
} from "./mock-data.ts";
import { RightPanelView, type RightTab } from "./right-panel-preview.tsx";
import { SidebarLeftIcon, SidebarRightIcon } from "./shell-icons.tsx";
import "./shell.css";

type FrameMode = "fill" | "macos-window";
type MainModule = "coding" | "notes" | "canvas";

/**
 * 1:1 复刻 SoloLab 主窗口外壳，并完整接入 Coding 页面的真实组件：
 * - 左栏：CodingSidebarList（真实项目分组、筛选、排序、归档、置顶、拖拽分屏）
 * - 中栏：CodingSplitView（真实单屏/分屏/拖拽落区）+ CodingPaneView（MessageScroller、CodingTurnNav、CodingTimeline、Composer、Slash/Mention、ContextPopover）
 * - 右栏：CodingPanelHeader（真实标签栏）+ RightPanelLauncher + DiffFileSection + FileTreeRow
 */
export function AppShellPrototype() {
  const idSeq = useRef(10);
  const nextId = (prefix: string) => {
    idSeq.current += 1;
    return `${prefix}-${idSeq.current}`;
  };

  // 外壳控制态
  const [frameMode, setFrameMode] = useState<FrameMode>("fill");
  const [showTrafficLights, setShowTrafficLights] = useState(true);
  const [activeModule, setActiveModule] = useState<MainModule>("coding");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);

  // 左侧栏真实投影引擎状态
  const [sidebarPrefs, setSidebarPrefs] = useState<SidebarViewPrefs>(DEFAULT_SIDEBAR_VIEW_PREFS);
  const [projects] = useState(MOCK_PROJECTS);
  const [pinnedProjects, setPinnedProjects] = useState<string[]>(["/Users/hugo/Developer/sololab"]);
  const [manualProjectOrder, setManualProjectOrder] = useState<string[]>(() =>
    MOCK_PROJECTS.map((item) => item.path),
  );
  const [activeSessions, setActiveSessions] = useState<AgentSessionInfo[]>(MOCK_ACTIVE_SESSIONS);
  const [archivedSessions, setArchivedSessions] =
    useState<ArchivedAgentSession[]>(MOCK_ARCHIVED_SESSIONS);
  const [sessionMeta, setSessionMeta] =
    useState<Record<string, AgentSessionMeta>>(MOCK_SESSION_META);
  const [unreadSessionIds, setUnreadSessionIds] = useState<Set<string>>(
    () => new Set(["sess-markdown"]),
  );
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () =>
      new Set([
        "project:/Users/hugo/Developer/sololab",
        "project:/Users/hugo/Developer/design-kit",
        "repo:/Users/hugo/Developer/sololab",
        "repo:/Users/hugo/Developer/design-kit",
        "agent:agy",
        "agent:codex",
        "agent:claude",
        "status:approval",
        "status:running",
        "status:unread",
        "status:pinned",
        "status:other",
      ]),
  );

  // 中栏真实分屏工作区状态
  const [workspace, setWorkspace] = useState<SplitWorkspaceState>(() =>
    createInitialWorkspace({
      id: "pane-1",
      content: {
        kind: "session",
        sessionId: "sess-shell",
        cwd: "/Users/hugo/Developer/sololab",
        project: "/Users/hugo/Developer/sololab",
        presetId: "agy",
      },
    }),
  );
  const [draggingPayload, setDraggingPayload] = useState<ChatDragPayload | null>(null);
  const [resolvedPermissionIds, setResolvedPermissionIds] = useState<Set<string>>(() => new Set());
  const [sessionStates, setSessionStates] = useState(MOCK_SESSION_STATES);

  // 右侧多标签页状态
  const [rightTabs, setRightTabs] = useState<RightTab[]>([
    { id: "tab-git", kind: "git" },
    { id: "tab-files", kind: "files" },
    { id: "tab-terminal", kind: "terminal" },
  ]);
  const [activeRightTabId, setActiveRightTabId] = useState<string>("tab-git");

  const pendingApprovalSessionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [sessionId, list] of Object.entries(MOCK_SESSION_APPROVALS)) {
      if (list.some((item) => !resolvedPermissionIds.has(item.requestId))) {
        ids.add(sessionId);
      }
    }
    return ids;
  }, [resolvedPermissionIds]);

  const sidebarSessionSummaries = useMemo(() => {
    const map: Record<string, { title?: string; updatedAt?: string; isRunning?: boolean }> = {};
    for (const [sessionId, state] of Object.entries(sessionStates)) {
      const running = state.turns.some((turn) => turn.status === "inProgress");
      map[sessionId] = { isRunning: running };
    }
    return map;
  }, [sessionStates]);

  const viewModel = useMemo(
    () =>
      buildSidebarViewModel({
        prefs: sidebarPrefs,
        savedProjects: projects,
        pinnedProjects,
        manualProjectOrder,
        activeSessions,
        archivedSessions,
        sessionMeta,
        sessionStates: sidebarSessionSummaries,
        pendingApprovalSessionIds,
        unreadSessionIds,
        projectGitMeta: MOCK_PROJECT_GIT_META,
        agentLabels: MOCK_AGENT_LABELS,
      }),
    [
      activeSessions,
      archivedSessions,
      manualProjectOrder,
      pendingApprovalSessionIds,
      pinnedProjects,
      projects,
      sessionMeta,
      sidebarPrefs,
      sidebarSessionSummaries,
      unreadSessionIds,
    ],
  );

  const focusedPane = getFocusedPane(workspace);
  const activeSessionId =
    focusedPane?.content.kind === "session" ? focusedPane.content.sessionId : undefined;
  const openInSplitIds = useMemo(() => getVisibleSessionIds(workspace), [workspace]);
  const paneCount = countPanes(workspace.root);
  const isSplit = paneCount > 1;
  const canSplitDrag = paneCount < MAX_SPLIT_PANES;

  const findSessionInfo = (
    sessionId: string,
  ): { title?: string | null; presetId?: AgentPresetId } | undefined =>
    activeSessions.find((s) => s.sessionId === sessionId) ??
    archivedSessions.find((s) => s.sessionId === sessionId);

  const openSession = (item: SidebarSessionItem) => {
    setActiveModule("coding");
    setUnreadSessionIds((prev) => {
      if (!prev.has(item.info.sessionId)) return prev;
      const next = new Set(prev);
      next.delete(item.info.sessionId);
      return next;
    });
    setWorkspace(
      (prev) =>
        openSessionInPane(prev, prev.focusedPaneId, {
          sessionId: item.info.sessionId,
          cwd: item.info.cwd,
          project: item.projectPath,
          presetId: item.presetId,
        }).state,
    );
  };

  const openNewDraft = (projectPath: string | null) => {
    setActiveModule("coding");
    setWorkspace((prev) =>
      openDraftInPane(prev, prev.focusedPaneId, {
        key: nextId("draft"),
        project: projectPath,
        presetId: "agy",
      }),
    );
  };

  const toggleSplitPreview = () => {
    setActiveModule("coding");
    setWorkspace((prev) => {
      if (countPanes(prev.root) > 1) {
        return collapseToSinglePane(prev, prev.focusedPaneId);
      }
      const secondSession =
        activeSessions.find((s) => s.sessionId !== activeSessionId) ?? activeSessions[0];
      if (!secondSession) return prev;
      return splitPane(
        prev,
        prev.focusedPaneId,
        "right",
        {
          id: nextId("pane"),
          content: {
            kind: "session",
            sessionId: secondSession.sessionId,
            cwd: secondSession.cwd,
            project: secondSession.cwd,
            presetId: secondSession.presetId,
          },
        },
        nextId("split"),
      );
    });
  };

  const handleQuickArchive = (info: AgentSessionInfo) => {
    setActiveSessions((prev) => prev.filter((item) => item.sessionId !== info.sessionId));
    setArchivedSessions((prev) => [
      {
        presetId: info.presetId ?? "agy",
        sessionId: info.sessionId,
        cwd: info.cwd,
        title: info.title ?? undefined,
        updatedAt: info.updatedAt ?? undefined,
        archivedAt: new Date().toISOString(),
      },
      ...prev.filter((item) => item.sessionId !== info.sessionId),
    ]);
  };

  const handleQuickUnarchive = (info: AgentSessionInfo) => {
    setArchivedSessions((prev) => prev.filter((item) => item.sessionId !== info.sessionId));
    setActiveSessions((prev) => [
      info,
      ...prev.filter((item) => item.sessionId !== info.sessionId),
    ]);
  };

  const handleTogglePinSession = (sessionId: string, presetId: AgentPresetId = "agy") => {
    setSessionMeta((prev) => {
      const current = prev[sessionId];
      const nextPinned = !current?.pinned;
      return {
        ...prev,
        [sessionId]: {
          ...current,
          presetId: current?.presetId ?? presetId,
          sessionId,
          pinned: nextPinned,
          pinnedAt: nextPinned ? new Date().toISOString() : undefined,
        },
      };
    });
  };

  const handleStartDrag = (payload: ChatDragPayload, event: DragEvent<HTMLElement>) => {
    event.dataTransfer.setData(CHAT_DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.effectAllowed = "move";
    setDraggingPayload(payload);
  };

  const handleDropOnPane = (targetPaneId: string, zone: DropZone) => {
    const payload = draggingPayload;
    setDraggingPayload(null);
    if (!payload) return;

    setWorkspace((prev) => {
      if (payload.kind === "pane") {
        return movePane(prev, payload.paneId, targetPaneId, zone, nextId("split"));
      }
      if (payload.kind === "sidebar-session") {
        const sessionContent = payload.session;
        if (zone === "center") {
          return openSessionInPane(prev, targetPaneId, sessionContent).state;
        }
        return splitPane(
          prev,
          targetPaneId,
          zone,
          { id: nextId("pane"), content: { kind: "session", ...sessionContent } },
          nextId("split"),
        );
      }
      const draftContent = {
        key: nextId("draft"),
        project: payload.project,
        presetId: "agy" as const,
      };
      if (zone === "center") {
        return openDraftInPane(prev, targetPaneId, draftContent);
      }
      return splitPane(
        prev,
        targetPaneId,
        zone,
        { id: nextId("pane"), content: { kind: "draft", ...draftContent } },
        nextId("split"),
      );
    });
  };

  const getPaneMeta = (pane: ChatPane): PaneMeta => {
    if (pane.content.kind === "draft") {
      return {
        title: "新对话",
        projectLabel: pane.content.project ? projectDisplayName(pane.content.project) : undefined,
        projectPath: pane.content.project ?? undefined,
      };
    }
    if (pane.content.kind === "empty") {
      return { title: "空白窗格" };
    }
    const info = findSessionInfo(pane.content.sessionId);
    const projectPath = pane.content.project ?? pane.content.cwd;
    const isRunning = Boolean(sidebarSessionSummaries[pane.content.sessionId]?.isRunning);
    return {
      title: info?.title ?? pane.content.sessionId,
      projectLabel: projectDisplayName(projectPath),
      projectPath,
      indicator: pendingApprovalSessionIds.has(pane.content.sessionId)
        ? "approval"
        : isRunning
          ? "running"
          : undefined,
    };
  };

  const handleRespondPermission = async (requestId: string, _outcome: RequestPermissionOutcome) => {
    setResolvedPermissionIds((prev) => new Set(prev).add(requestId));
  };

  const handleSendInPane = (pane: ChatPane, text: string) => {
    if (pane.content.kind !== "session") {
      const newSessionId = nextId("sess");
      const cwd =
        pane.content.kind === "draft" && pane.content.project
          ? pane.content.project
          : "/Users/hugo/Developer/sololab";
      const presetId: AgentPresetId = pane.content.kind === "draft" ? pane.content.presetId : "agy";
      const newInfo: AgentSessionInfo = {
        sessionId: newSessionId,
        cwd,
        title: text.slice(0, 28),
        updatedAt: new Date().toISOString(),
        presetId,
      };
      setActiveSessions((prev) => [newInfo, ...prev]);
      setSessionStates((prev) => ({
        ...prev,
        [newSessionId]: {
          turns: [
            {
              id: nextId("turn"),
              status: "completed",
              startedAtMs: Date.now() - 1200,
              completedAtMs: Date.now(),
              items: [
                { type: "userMessage", id: nextId("u"), blocks: [{ type: "text", text }] },
                {
                  type: "agentMessage",
                  id: nextId("m"),
                  text: `已收到你在 UI Lab 里的消息：「${text}」。这里直接渲染的是真实的 \`CodingTimeline\` 与 \`Markdown\` 组件。`,
                  blocks: [],
                },
              ],
            },
          ],
          configOptions: [],
          modes: null,
          tier: null,
          availableCommands: [],
          usage: { used: 12_400, size: 200_000 },
          usageHistory: [{ turnId: "hist-new", used: 12_400, size: 200_000 }],
          nextSeq: 10,
          hydrated: true,
        },
      }));
      setWorkspace(
        (prev) =>
          openSessionInPane(prev, pane.id, {
            sessionId: newSessionId,
            cwd,
            project: cwd,
            presetId,
          }).state,
      );
      return;
    }

    const sessionId = pane.content.sessionId;
    setSessionStates((prev) => {
      const current = prev[sessionId];
      if (!current) return prev;
      return {
        ...prev,
        [sessionId]: {
          ...current,
          turns: [
            ...current.turns,
            {
              id: nextId("turn"),
              status: "completed",
              startedAtMs: Date.now() - 800,
              completedAtMs: Date.now(),
              items: [
                { type: "userMessage", id: nextId("u"), blocks: [{ type: "text", text }] },
                {
                  type: "agentMessage",
                  id: nextId("m"),
                  text: `收到追问：「${text}」。这是 UI Lab 本地模拟的回复，用来验证多轮滚动与右侧 \`CodingTurnNav\` 轮次圆点导航。`,
                  blocks: [],
                },
              ],
            },
          ],
        },
      };
    });
  };

  const focusedMeta = focusedPane ? getPaneMeta(focusedPane) : null;
  const singlePaneHeader = focusedMeta ? (
    <header className="flex h-10 shrink-0 items-center justify-between gap-2 px-3.5 select-none">
      <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
        {focusedMeta.projectLabel && (
          <>
            <Folder className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="shrink-0 font-medium text-muted-foreground">
              {focusedMeta.projectLabel}
            </span>
            <span className="text-muted-foreground/50">/</span>
          </>
        )}
        <span className="truncate font-medium text-foreground">{focusedMeta.title}</span>
      </div>

      <Button
        size="icon-xs"
        variant="ghost"
        onClick={toggleSplitPreview}
        title="左右分屏"
        className="text-muted-foreground hover:text-foreground"
      >
        <Columns2 className="size-3.5" />
      </Button>
    </header>
  ) : null;

  const shellContent = (
    <div
      data-window-shell=""
      className="flex h-full w-full flex-col overflow-hidden bg-sidebar text-sidebar-foreground"
    >
      {/* 1. 顶部全宽 WindowTopBar（h-11 = 44px） */}
      <div
        data-surface="sidebar"
        className="flex h-11 shrink-0 items-center justify-between gap-2 px-2.5 select-none"
      >
        <div className="flex items-center gap-1.5">
          {showTrafficLights && (
            <div className="mr-3 flex items-center gap-2 pl-1.5" aria-hidden="true">
              <span className="size-3 rounded-full bg-[#ff5f57] ring-1 ring-black/10" />
              <span className="size-3 rounded-full bg-[#febc2e] ring-1 ring-black/10" />
              <span className="size-3 rounded-full bg-[#28c840] ring-1 ring-black/10" />
            </div>
          )}

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setSidebarOpen((prev) => !prev)}
            title={sidebarOpen ? "收起左侧栏" : "展开左侧栏"}
          >
            <SidebarLeftIcon className="size-4" />
          </Button>

          {!sidebarOpen && (
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => openNewDraft("/Users/hugo/Developer/sololab")}
              title="新对话"
            >
              <SquarePen className="size-4" />
            </Button>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setRightOpen((prev) => !prev)}
            title={rightOpen ? "收起右侧工具栏" : "展开右侧工具栏"}
          >
            <SidebarRightIcon className="size-4" />
          </Button>
        </div>
      </div>

      {/* 2. 主体三栏 ResizablePanelGroup */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <ResizablePanelGroup orientation="horizontal">
          {/* 左栏：顶部导航 + 真实 CodingSidebarList + 底部 SidebarFooterBar */}
          {sidebarOpen && (
            <>
              <ResizablePanel defaultSize="256px" minSize="220px" maxSize="420px">
                <aside data-surface="sidebar" className="isolate flex h-full min-h-0 flex-col">
                  <header className="shrink-0 space-y-0.5 px-2 pb-2">
                    <Button
                      type="button"
                      variant="ghost"
                      data-active={
                        activeModule === "coding" && focusedPane?.content.kind === "draft"
                          ? "true"
                          : undefined
                      }
                      onClick={() => openNewDraft("/Users/hugo/Developer/sololab")}
                      className="h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:text-text-tertiary"
                    >
                      <SquarePen />
                      <span>新对话</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      data-active={activeModule === "notes" ? "true" : undefined}
                      onClick={() => setActiveModule("notes")}
                      className="h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:text-text-tertiary"
                    >
                      <NotebookPen />
                      <span>笔记</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      data-active={activeModule === "canvas" ? "true" : undefined}
                      onClick={() => setActiveModule("canvas")}
                      className="h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:text-text-tertiary"
                    >
                      <PenTool />
                      <span>画布</span>
                    </Button>
                  </header>

                  {/* 真实 CodingSidebarList（含视图/筛选/排序菜单、右键操作、归档、置顶、拖拽分屏） */}
                  <div className="min-h-0 flex-1 overflow-y-auto px-2">
                    <CodingSidebarList
                      viewModel={viewModel}
                      prefs={sidebarPrefs}
                      onChangePrefs={setSidebarPrefs}
                      availableAgents={MOCK_AVAILABLE_AGENTS}
                      agentLabels={MOCK_AGENT_LABELS}
                      unreadCount={unreadSessionIds.size}
                      expandedGroups={expandedGroups}
                      onToggleGroup={(groupId) =>
                        setExpandedGroups((prev) => {
                          const next = new Set(prev);
                          if (next.has(groupId)) next.delete(groupId);
                          else next.add(groupId);
                          return next;
                        })
                      }
                      loadingProjects={false}
                      loadingSessions={false}
                      sessionsError={false}
                      onRetrySessions={() => {}}
                      disabled={false}
                      activeSessionId={activeModule === "coding" ? activeSessionId : undefined}
                      openInSplitIds={isSplit ? openInSplitIds : undefined}
                      resolveSessionTitle={(item) => item.info.title || item.info.sessionId}
                      onPickProject={() => {}}
                      onOpenSession={openSession}
                      onNewChatInProject={(projectPath) => openNewDraft(projectPath)}
                      onNewChatDragStart={(projectPath, event) =>
                        handleStartDrag(
                          {
                            kind: "sidebar-new-chat",
                            project: projectPath,
                            title: projectPath ? projectDisplayName(projectPath) : "新对话",
                          },
                          event,
                        )
                      }
                      onNewChatDragEnd={() => setDraggingPayload(null)}
                      onDragSessionStart={(item, event) =>
                        handleStartDrag(
                          {
                            kind: "sidebar-session",
                            session: {
                              sessionId: item.info.sessionId,
                              cwd: item.info.cwd,
                              project: item.projectPath,
                              presetId: item.presetId,
                            },
                            info: item.info,
                            title: item.info.title || item.info.sessionId,
                          },
                          event,
                        )
                      }
                      onDragSessionEnd={() => setDraggingPayload(null)}
                      onQuickArchive={handleQuickArchive}
                      onQuickUnarchive={handleQuickUnarchive}
                      onReorderProject={(fromPath, toPath, position) =>
                        setManualProjectOrder((prev) =>
                          reorderList(prev, fromPath, toPath, position),
                        )
                      }
                      onReorderSession={(fromId, toId, position) =>
                        setSidebarPrefs((prev) => ({
                          ...prev,
                          manualSessionOrder: reorderList(
                            prev.manualSessionOrder.length > 0
                              ? prev.manualSessionOrder
                              : activeSessions.map((s) => s.sessionId),
                            fromId,
                            toId,
                            position,
                          ),
                        }))
                      }
                      projectActions={(path): RowAction[] => {
                        const pinned = pinnedProjects.includes(path);
                        return [
                          {
                            key: pinned ? "unpin-project" : "pin-project",
                            label: pinned ? "取消置顶项目" : "置顶项目",
                            icon: pinned ? PinOff : Pin,
                            onSelect: () =>
                              setPinnedProjects((prev) =>
                                pinned ? prev.filter((item) => item !== path) : [path, ...prev],
                              ),
                          },
                        ];
                      }}
                      sessionActions={(item): RowAction[] => [
                        {
                          key: item.pinned ? "unpin-session" : "pin-session",
                          label: item.pinned ? "取消置顶" : "置顶会话",
                          icon: item.pinned ? PinOff : Pin,
                          onSelect: () =>
                            handleTogglePinSession(item.info.sessionId, item.presetId),
                        },
                        item.archived
                          ? {
                              key: "unarchive-session",
                              label: "取消归档",
                              icon: ArchiveRestore,
                              onSelect: () => handleQuickUnarchive(item.info),
                            }
                          : {
                              key: "archive-session",
                              label: "归档会话",
                              icon: Archive,
                              onSelect: () => handleQuickArchive(item.info),
                            },
                      ]}
                      onMarkAllRead={() => setUnreadSessionIds(new Set())}
                      onRefresh={() => {}}
                    />
                  </div>

                  {/* 底部 SidebarFooterBar（h-11 = 44px） */}
                  <div className="flex h-11 shrink-0 items-center justify-between px-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 gap-2 px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    >
                      <Settings className="size-4 text-text-tertiary" />
                      <span>设置</span>
                      <span className="size-1.5 rounded-full bg-green-500" />
                    </Button>
                    <Button size="icon-sm" variant="ghost" title="截屏标注">
                      <Camera className="size-4" />
                    </Button>
                  </div>
                </aside>
              </ResizablePanel>
              <ResizableHandle className="w-1.5 bg-transparent" />
            </>
          )}

          {/* 中栏：真实 CodingSplitView（单屏与多屏各自独立圆角浮卡） */}
          <ResizablePanel minSize="320px">
            <div
              className={`flex h-full min-h-0 flex-col pb-1.5 ${sidebarOpen ? "" : "pl-1.5"} ${
                rightOpen ? "" : "pr-1.5"
              }`}
            >
              {activeModule === "coding" ? (
                <div
                  className={
                    isSplit
                      ? "flex min-h-0 flex-1 overflow-hidden bg-transparent"
                      : "flex min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-background"
                  }
                >
                  <CodingSplitView
                    workspace={workspace}
                    singlePaneHeader={singlePaneHeader}
                    draggingPayload={draggingPayload}
                    canSplitDrag={canSplitDrag}
                    getPaneMeta={getPaneMeta}
                    onFocusPane={(paneId) => setWorkspace((prev) => setFocusedPane(prev, paneId))}
                    onClosePane={(paneId) => setWorkspace((prev) => closePane(prev, paneId))}
                    onSplitNewDraft={(paneId, position) =>
                      setWorkspace((prev) =>
                        splitPane(
                          prev,
                          paneId,
                          position,
                          {
                            id: nextId("pane"),
                            content: {
                              kind: "draft",
                              key: nextId("draft"),
                              project: "/Users/hugo/Developer/sololab",
                              presetId: "agy",
                            },
                          },
                          nextId("split"),
                        ),
                      )
                    }
                    onBranchResize={(splitId, sizes) =>
                      setWorkspace((prev) => updateBranchSizes(prev, splitId, sizes))
                    }
                    onStartPaneDrag={(pane, event) =>
                      handleStartDrag(
                        { kind: "pane", paneId: pane.id, title: getPaneMeta(pane).title },
                        event,
                      )
                    }
                    onEndDrag={() => setDraggingPayload(null)}
                    onDropOnPane={handleDropOnPane}
                    renderPane={(pane) => {
                      const sessionId =
                        pane.content.kind === "session" ? pane.content.sessionId : undefined;
                      const rawApprovals = sessionId
                        ? (MOCK_SESSION_APPROVALS[sessionId] ?? [])
                        : [];
                      const visibleApprovals = rawApprovals.filter(
                        (item) => !resolvedPermissionIds.has(item.requestId),
                      );
                      return (
                        <CodingPaneView
                          pane={pane}
                          sessionState={sessionId ? sessionStates[sessionId] : undefined}
                          approvals={visibleApprovals}
                          onRespondPermission={handleRespondPermission}
                          onSendMessage={(text) => handleSendInPane(pane, text)}
                          onChangeDraftProject={(project) =>
                            setWorkspace((prev) =>
                              updatePaneDraft(prev, pane.id, (draft) => ({ ...draft, project })),
                            )
                          }
                          onChangeDraftAgent={(presetId) =>
                            setWorkspace((prev) =>
                              updatePaneDraft(prev, pane.id, (draft) => ({ ...draft, presetId })),
                            )
                          }
                        />
                      );
                    }}
                  />
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-border bg-background p-8 text-center">
                  <div className="text-sm font-medium text-foreground">
                    {activeModule === "notes"
                      ? "本地笔记主视图（占位）"
                      : "Excalidraw 画布主视图（占位）"}
                  </div>
                  <p className="max-w-md text-xs text-muted-foreground">
                    这个占位用来核对切换主模块时外框留白、圆角与顶栏过渡。
                  </p>
                  <Button size="xs" variant="outline" onClick={() => setActiveModule("coding")}>
                    返回 Coding 工作台
                  </Button>
                </div>
              )}
            </div>
          </ResizablePanel>

          {/* 右栏：圆角浮卡 + 真实 CodingPanelHeader / 标签栏 / 启动页 / Diff / 文件树 */}
          {rightOpen && (
            <>
              <ResizableHandle variant="gap" />
              <ResizablePanel defaultSize="380px" minSize="260px" maxSize="65%">
                <div className="flex h-full min-h-0 pr-1.5 pb-1.5">
                  <div className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background">
                    <RightPanelView
                      tabs={rightTabs}
                      activeTabId={activeRightTabId}
                      onSelectTab={setActiveRightTabId}
                      onCloseTab={(id) => {
                        setRightTabs((prev) => {
                          const next = prev.filter((item) => item.id !== id);
                          if (next.length === 0) {
                            setRightOpen(false);
                            const fallback: RightTab = { id: nextId("tab"), kind: "blank" };
                            setActiveRightTabId(fallback.id);
                            return [fallback];
                          }
                          if (activeRightTabId === id) {
                            setActiveRightTabId(next[next.length - 1]?.id ?? next[0]?.id ?? "");
                          }
                          return next;
                        });
                      }}
                      onAddBlankTab={() => {
                        const tab: RightTab = { id: nextId("tab"), kind: "blank" };
                        setRightTabs((prev) => [...prev, tab]);
                        setActiveRightTabId(tab.id);
                      }}
                      onReplaceTabKind={(id, kind: Exclude<RightToolId, "blank">) => {
                        setRightTabs((prev) =>
                          prev.map((tab) => (tab.id === id ? { ...tab, kind } : tab)),
                        );
                      }}
                    />
                  </div>
                </div>
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
    </div>
  );

  return (
    <div className="ui-lab-shell-stage flex h-full min-h-0 flex-col">
      {/* 原型局部控制条 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card/50 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant={frameMode === "fill" ? "default" : "outline"}
            onClick={() => setFrameMode("fill")}
          >
            铺满画布
          </Button>
          <Button
            size="xs"
            variant={frameMode === "macos-window" ? "default" : "outline"}
            onClick={() => setFrameMode("macos-window")}
          >
            拟真桌面窗口
          </Button>
          <span className="mx-1 h-3.5 w-px bg-border" />
          <Button
            size="xs"
            variant={sidebarOpen ? "secondary" : "outline"}
            onClick={() => setSidebarOpen((prev) => !prev)}
          >
            左栏：{sidebarOpen ? "开" : "关"}
          </Button>
          <Button
            size="xs"
            variant={rightOpen ? "secondary" : "outline"}
            onClick={() => setRightOpen((prev) => !prev)}
          >
            右栏：{rightOpen ? "开" : "关"}
          </Button>
          <Button
            size="xs"
            variant={isSplit ? "secondary" : "outline"}
            onClick={toggleSplitPreview}
          >
            中栏：{isSplit ? `分屏 (${paneCount})` : "单屏"}
          </Button>
          <Button
            size="xs"
            variant={showTrafficLights ? "secondary" : "outline"}
            onClick={() => setShowTrafficLights((prev) => !prev)}
          >
            红绿灯：{showTrafficLights ? "显示" : "隐藏"}
          </Button>
        </div>

        <span className="font-mono text-[11px] text-muted-foreground">
          apps/ui-lab/src/prototypes/app-shell
        </span>
      </div>

      {/* 预览舞台 */}
      {frameMode === "macos-window" ? (
        <div className="ui-lab-wallpaper-frame flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          <div className="h-full max-h-[840px] w-full max-w-[1400px] overflow-hidden rounded-2xl border border-black/15 shadow-2xl dark:border-white/15">
            {shellContent}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden">{shellContent}</div>
      )}
    </div>
  );
}
