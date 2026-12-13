import type { AgentPresetId, AgentSessionInfo } from "@sololab/desktop/api";
import {
  Archive,
  ArchiveRestore,
  Columns2,
  EllipsisVertical,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  MessageSquare,
  Pin,
  Plus,
  X,
} from "lucide-react";
import { type DragEvent, useState } from "react";
import { AgentIcon } from "../../components/provider-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { projectDisplayName } from "../../lib/coding/project-grouping.ts";
import type {
  SidebarGroup,
  SidebarSessionItem,
  SidebarViewModel,
  SidebarViewPrefs,
} from "../../lib/coding/sidebar-view.ts";
import { useT } from "../../lib/i18n/index.ts";
import { CodingSidebarViewMenu } from "./coding-sidebar-view-menu.tsx";
import { type RowAction, RowContextMenu, RowMenuButton } from "./row-actions.tsx";

const DEFAULT_VISIBLE_SESSIONS = 6;
const PROJECT_DRAG_MIME = "application/x-sololab-sidebar-project";
const SESSION_ORDER_DRAG_MIME = "application/x-sololab-sidebar-session";

export function CodingSidebarList({
  viewModel,
  prefs,
  onChangePrefs,
  availableAgents,
  agentLabels,
  unreadCount,
  expandedGroups,
  onToggleGroup,
  loadingProjects,
  loadingSessions,
  sessionsError,
  onRetrySessions,
  disabled,
  activeSessionId,
  openInSplitIds,
  resolveSessionTitle,
  onPickProject,
  onOpenSession,
  onNewChatInProject,
  onNewChatDragStart,
  onNewChatDragEnd,
  onDragSessionStart,
  onDragSessionEnd,
  onQuickArchive,
  onQuickUnarchive,
  onReorderProject,
  onReorderSession,
  projectActions,
  sessionActions,
  onMarkAllRead,
  onRefresh,
}: {
  viewModel: SidebarViewModel;
  prefs: SidebarViewPrefs;
  onChangePrefs: (updater: (prev: SidebarViewPrefs) => SidebarViewPrefs) => void;
  availableAgents: ReadonlyArray<{ id: AgentPresetId; label: string }>;
  agentLabels: Readonly<Record<string, string>>;
  unreadCount: number;
  expandedGroups: ReadonlySet<string>;
  onToggleGroup: (groupId: string, projectPath?: string) => void;
  loadingProjects: boolean;
  loadingSessions: boolean;
  sessionsError: boolean;
  onRetrySessions: () => void;
  disabled: boolean;
  activeSessionId?: string;
  openInSplitIds?: ReadonlySet<string>;
  resolveSessionTitle: (item: SidebarSessionItem) => string;
  onPickProject: () => void;
  onOpenSession: (item: SidebarSessionItem) => void;
  onNewChatInProject: (projectPath: string | null) => void;
  onNewChatDragStart?: (projectPath: string | null, event: DragEvent<HTMLElement>) => void;
  onNewChatDragEnd?: () => void;
  onDragSessionStart?: (item: SidebarSessionItem, event: DragEvent<HTMLElement>) => void;
  onDragSessionEnd?: () => void;
  onQuickArchive: (info: AgentSessionInfo) => void;
  onQuickUnarchive: (info: AgentSessionInfo) => void;
  onReorderProject: (fromPath: string, toPath: string, position: "before" | "after") => void;
  onReorderSession: (fromId: string, toId: string, position: "before" | "after") => void;
  projectActions: (path: string) => RowAction[];
  sessionActions: (item: SidebarSessionItem) => RowAction[];
  onMarkAllRead: () => void;
  onRefresh: () => void;
}) {
  const { t } = useT();
  const [expandedMoreGroups, setExpandedMoreGroups] = useState<Set<string>>(() => new Set());
  const [projectDropTarget, setProjectDropTarget] = useState<{
    path: string;
    position: "before" | "after";
  } | null>(null);
  const [sessionDropTarget, setSessionDropTarget] = useState<{
    sessionId: string;
    position: "before" | "after";
  } | null>(null);

  const toggleShowMore = (groupId: string) => {
    setExpandedMoreGroups((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const canReorderProjects = !disabled && (prefs.groupBy === "project" || prefs.groupBy === "repo");
  const canReorderSessions = !disabled && prefs.sortBy === "manual";

  // 除「已归档」与「按状态分组」外，把置顶会话统一提到「项目」分组上方的独立置顶分区，避免藏在折叠项目里或重复高亮。
  const extractPinnedSection = !prefs.archivedOnly && prefs.groupBy !== "status";
  const pinnedSessions: SidebarSessionItem[] = [];
  const pinnedSessionKeys = new Set<string>();
  if (extractPinnedSection) {
    for (const group of viewModel.groups) {
      for (const item of group.sessions) {
        if (!item.pinned && !item.autoPinned) continue;
        const key = `${item.presetId ?? ""}:${item.info.sessionId}`;
        if (pinnedSessionKeys.has(key)) continue;
        pinnedSessionKeys.add(key);
        pinnedSessions.push(item);
      }
    }
    pinnedSessions.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.pinnedAtMs !== b.pinnedAtMs) return b.pinnedAtMs - a.pinnedAtMs;
      return b.effectiveUpdatedMs - a.effectiveUpdatedMs;
    });
  }

  const displayGroups =
    pinnedSessionKeys.size === 0
      ? viewModel.groups
      : viewModel.groups
          .map((group) => ({
            ...group,
            sessions: group.sessions.filter(
              (item) => !pinnedSessionKeys.has(`${item.presetId ?? ""}:${item.info.sessionId}`),
            ),
          }))
          .filter((group) => group.kind === "project" || group.sessions.length > 0);

  return (
    <section aria-label={viewModel.headerTitle} className="flex min-w-0 flex-col gap-1">
      {pinnedSessions.length > 0 && (
        <div className="mb-2 flex min-w-0 flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2 px-2.5 py-1">
            <h2 className="truncate text-[11.5px] font-medium text-text-tertiary">
              {t("coding.sidebar.status.pinned")}
            </h2>
          </div>
          <ul
            aria-label={t("coding.sidebar.status.pinned")}
            className="flex min-w-0 flex-col gap-0.5"
          >
            {pinnedSessions.map((item) => {
              const sActions = sessionActions(item);
              const subtitle = buildSessionSubtitle(item, prefs, agentLabels);
              const sDrop =
                sessionDropTarget?.sessionId === item.info.sessionId
                  ? sessionDropTarget.position
                  : undefined;
              return (
                <SidebarSessionRow
                  key={`pinned:${item.presetId ?? ""}:${item.info.sessionId}`}
                  item={item}
                  title={resolveSessionTitle(item)}
                  subtitle={subtitle}
                  prefs={prefs}
                  active={activeSessionId === item.info.sessionId}
                  openInSplit={Boolean(openInSplitIds?.has(item.info.sessionId))}
                  indent={false}
                  hidePinIcon
                  disabled={disabled}
                  dropPosition={sDrop}
                  actions={sActions}
                  onOpen={() => onOpenSession(item)}
                  onQuickArchive={() => onQuickArchive(item.info)}
                  onQuickUnarchive={() => onQuickUnarchive(item.info)}
                  onDragStart={(event) => {
                    if (canReorderSessions) {
                      event.dataTransfer.setData(SESSION_ORDER_DRAG_MIME, item.info.sessionId);
                    }
                    onDragSessionStart?.(item, event);
                  }}
                  onDragEnd={() => {
                    setSessionDropTarget(null);
                    onDragSessionEnd?.();
                  }}
                  onDragOver={(event) => {
                    if (
                      !canReorderSessions ||
                      !event.dataTransfer.types.includes(SESSION_ORDER_DRAG_MIME)
                    ) {
                      return;
                    }
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    const rect = event.currentTarget.getBoundingClientRect();
                    const position =
                      event.clientY - rect.top < rect.height / 2 ? "before" : "after";
                    setSessionDropTarget({ sessionId: item.info.sessionId, position });
                  }}
                  onDragLeave={() => {
                    if (sessionDropTarget?.sessionId === item.info.sessionId) {
                      setSessionDropTarget(null);
                    }
                  }}
                  onDrop={(event) => {
                    if (
                      !canReorderSessions ||
                      !event.dataTransfer.types.includes(SESSION_ORDER_DRAG_MIME)
                    ) {
                      return;
                    }
                    event.preventDefault();
                    const fromId = event.dataTransfer.getData(SESSION_ORDER_DRAG_MIME);
                    const position = sessionDropTarget?.position ?? "before";
                    setSessionDropTarget(null);
                    onDragSessionEnd?.();
                    if (fromId && fromId !== item.info.sessionId) {
                      onReorderSession(fromId, item.info.sessionId, position);
                    }
                  }}
                />
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-2.5 py-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="truncate text-[11.5px] font-medium text-text-tertiary">
            {viewModel.headerTitle}
          </h2>
          {prefs.archivedOnly && (
            <button
              type="button"
              onClick={() => onChangePrefs((prev) => ({ ...prev, archivedOnly: false }))}
              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-sidebar-accent px-1.5 py-0.5 text-[11px] text-sidebar-foreground hover:text-sidebar-accent-foreground"
              title={t("coding.sidebar.archivedBadgeTitle")}
            >
              {t("coding.sidebar.archivedBadge")}
              <X className="size-3" />
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-text-tertiary hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            aria-label={t("coding.sidebar.addProject")}
            title={t("coding.sidebar.addProject")}
            disabled={disabled}
            onClick={onPickProject}
          >
            <FolderPlus />
          </Button>
          <CodingSidebarViewMenu
            prefs={prefs}
            onChange={onChangePrefs}
            availableAgents={availableAgents}
            unreadCount={unreadCount}
            disabled={disabled}
            onMarkAllRead={onMarkAllRead}
            onRefresh={onRefresh}
          />
        </div>
      </div>

      {loadingProjects && viewModel.groups.length === 0 && (
        <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
          {t("coding.sidebar.loadingProjects")}
        </p>
      )}
      {!loadingProjects && loadingSessions && viewModel.groups.length === 0 && (
        <p role="status" className="px-2.5 py-1 text-sm text-muted-foreground">
          {t("coding.sidebar.loadingSessions")}
        </p>
      )}
      {sessionsError && viewModel.totalSessionCount === 0 && (
        <div className="flex flex-col items-start gap-1 px-2.5 py-1">
          <p role="alert" className="text-sm text-destructive">
            {t("coding.sidebar.loadError")}
          </p>
          <Button size="sm" variant="outline" onClick={onRetrySessions}>
            {t("common.retry")}
          </Button>
        </div>
      )}
      {!loadingProjects && !loadingSessions && !sessionsError && viewModel.groups.length === 0 && (
        <p className="px-2.5 py-1 text-sm text-muted-foreground">
          {prefs.archivedOnly ? t("coding.sidebar.emptyArchived") : t("coding.sidebar.emptyAll")}
        </p>
      )}

      {displayGroups.length > 0 && (
        <ul aria-label={t("coding.sidebar.groupsAria")} className="flex min-w-0 flex-col gap-1">
          {displayGroups.map((group) => {
            const isFlat = group.kind === "flat";
            const isExpanded = isFlat || expandedGroups.has(group.id);
            const isShowingAll = isFlat || expandedMoreGroups.has(group.id);
            const visibleLimit = DEFAULT_VISIBLE_SESSIONS;
            let visibleSessions = isShowingAll
              ? group.sessions
              : group.sessions.slice(0, visibleLimit);
            let hiddenCount = Math.max(0, group.sessions.length - visibleSessions.length);
            if (!isShowingAll && activeSessionId) {
              const activeIndex = group.sessions.findIndex(
                (item) => item.info.sessionId === activeSessionId,
              );
              if (activeIndex >= visibleLimit) {
                visibleSessions = group.sessions;
                hiddenCount = 0;
              }
            }

            const pActions =
              group.kind === "project" && group.projectPath
                ? projectActions(group.projectPath)
                : [];
            const projectPath = group.projectPath;
            const dropIndicator =
              projectPath && projectDropTarget?.path === projectPath
                ? projectDropTarget.position
                : undefined;

            return (
              <li
                key={group.id}
                className="min-w-0"
                onDragOver={(event) => {
                  if (
                    !canReorderProjects ||
                    group.kind !== "project" ||
                    !projectPath ||
                    !event.dataTransfer.types.includes(PROJECT_DRAG_MIME)
                  ) {
                    return;
                  }
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  const rect = event.currentTarget.getBoundingClientRect();
                  const position = event.clientY - rect.top < rect.height / 2 ? "before" : "after";
                  setProjectDropTarget({ path: projectPath, position });
                }}
                onDragLeave={() => {
                  if (projectDropTarget?.path === projectPath) {
                    setProjectDropTarget(null);
                  }
                }}
                onDrop={(event) => {
                  if (!projectPath || !event.dataTransfer.types.includes(PROJECT_DRAG_MIME)) {
                    return;
                  }
                  event.preventDefault();
                  const fromPath = event.dataTransfer.getData(PROJECT_DRAG_MIME);
                  const position = projectDropTarget?.position ?? "before";
                  setProjectDropTarget(null);
                  if (fromPath && fromPath !== projectPath) {
                    onReorderProject(fromPath, projectPath, position);
                  }
                }}
              >
                {!isFlat && (
                  <GroupHeaderRow
                    group={group}
                    expanded={isExpanded}
                    disabled={disabled}
                    actions={pActions}
                    canDrag={Boolean(canReorderProjects && group.kind === "project" && projectPath)}
                    dropPosition={dropIndicator}
                    onToggle={() => onToggleGroup(group.id, projectPath)}
                    onNewChat={
                      group.kind === "project" && projectPath
                        ? () => onNewChatInProject(projectPath)
                        : group.kind === "projectless"
                          ? () => onNewChatInProject(null)
                          : undefined
                    }
                    onNewChatDragStart={
                      group.kind === "project" && projectPath && onNewChatDragStart
                        ? (event) => onNewChatDragStart(projectPath, event)
                        : group.kind === "projectless" && onNewChatDragStart
                          ? (event) => onNewChatDragStart(null, event)
                          : undefined
                    }
                    onNewChatDragEnd={onNewChatDragEnd}
                    onDragStart={(event) => {
                      if (!canReorderProjects || group.kind !== "project" || !projectPath) return;
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData(PROJECT_DRAG_MIME, projectPath);
                    }}
                    onDragEnd={() => setProjectDropTarget(null)}
                  />
                )}

                {isExpanded && (
                  <div className="flex min-w-0 flex-col gap-0.5">
                    {group.sessions.length === 0 ? (
                      <p className="px-2.5 py-1 pl-8 text-xs text-muted-foreground">
                        {t("coding.sidebar.emptyProject")}
                      </p>
                    ) : (
                      <ul
                        aria-label={t("coding.sidebar.groupSessionsAria", { label: group.label })}
                        className="flex min-w-0 flex-col gap-0.5"
                      >
                        {visibleSessions.map((item) => {
                          const sActions = sessionActions(item);
                          const subtitle = buildSessionSubtitle(item, prefs, agentLabels);
                          const sDrop =
                            sessionDropTarget?.sessionId === item.info.sessionId
                              ? sessionDropTarget.position
                              : undefined;
                          return (
                            <SidebarSessionRow
                              key={`${item.archived ? "arch" : "act"}:${item.presetId ?? ""}:${item.info.sessionId}`}
                              item={item}
                              title={resolveSessionTitle(item)}
                              subtitle={subtitle}
                              prefs={prefs}
                              active={activeSessionId === item.info.sessionId}
                              openInSplit={Boolean(openInSplitIds?.has(item.info.sessionId))}
                              indent={!isFlat}
                              disabled={disabled}
                              dropPosition={sDrop}
                              actions={sActions}
                              onOpen={() => onOpenSession(item)}
                              onQuickArchive={() => onQuickArchive(item.info)}
                              onQuickUnarchive={() => onQuickUnarchive(item.info)}
                              onDragStart={(event) => {
                                if (canReorderSessions) {
                                  event.dataTransfer.setData(
                                    SESSION_ORDER_DRAG_MIME,
                                    item.info.sessionId,
                                  );
                                }
                                onDragSessionStart?.(item, event);
                              }}
                              onDragEnd={() => {
                                setSessionDropTarget(null);
                                onDragSessionEnd?.();
                              }}
                              onDragOver={(event) => {
                                if (
                                  !canReorderSessions ||
                                  !event.dataTransfer.types.includes(SESSION_ORDER_DRAG_MIME)
                                ) {
                                  return;
                                }
                                event.preventDefault();
                                event.dataTransfer.dropEffect = "move";
                                const rect = event.currentTarget.getBoundingClientRect();
                                const position =
                                  event.clientY - rect.top < rect.height / 2 ? "before" : "after";
                                setSessionDropTarget({ sessionId: item.info.sessionId, position });
                              }}
                              onDragLeave={() => {
                                if (sessionDropTarget?.sessionId === item.info.sessionId) {
                                  setSessionDropTarget(null);
                                }
                              }}
                              onDrop={(event) => {
                                if (
                                  !canReorderSessions ||
                                  !event.dataTransfer.types.includes(SESSION_ORDER_DRAG_MIME)
                                ) {
                                  return;
                                }
                                event.preventDefault();
                                const fromId = event.dataTransfer.getData(SESSION_ORDER_DRAG_MIME);
                                const position = sessionDropTarget?.position ?? "before";
                                setSessionDropTarget(null);
                                onDragSessionEnd?.();
                                if (fromId && fromId !== item.info.sessionId) {
                                  onReorderSession(fromId, item.info.sessionId, position);
                                }
                              }}
                            />
                          );
                        })}
                      </ul>
                    )}

                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleShowMore(group.id)}
                        className="w-full rounded-lg px-2.5 py-1 pl-8 text-left text-xs text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      >
                        {t("coding.sidebar.showMore", { count: hiddenCount })}
                      </button>
                    )}
                    {isShowingAll &&
                      !isFlat &&
                      group.sessions.length > DEFAULT_VISIBLE_SESSIONS && (
                        <button
                          type="button"
                          onClick={() => toggleShowMore(group.id)}
                          className="w-full rounded-lg px-2.5 py-1 pl-8 text-left text-xs text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                        >
                          {t("coding.sidebar.collapse")}
                        </button>
                      )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function buildSessionSubtitle(
  item: SidebarSessionItem,
  prefs: SidebarViewPrefs,
  agentLabels: Readonly<Record<string, string>>,
): string | undefined {
  const parts: string[] = [];
  if (prefs.groupBy === "none" && item.projectPath) {
    parts.push(projectDisplayName(item.projectPath));
  }
  if (prefs.subtitle.worktree && item.branch) {
    parts.push(item.isWorktree ? `${item.branch} (worktree)` : item.branch);
  }
  if (prefs.subtitle.agent && item.presetId) {
    parts.push(agentLabels[item.presetId] || item.presetId);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function GroupLeadingIcon({ group, expanded }: { group: SidebarGroup; expanded: boolean }) {
  if (group.kind === "project") {
    return expanded ? <FolderOpen /> : <Folder />;
  }
  if (group.kind === "repo") {
    return <GitBranch />;
  }
  if (group.kind === "agent") {
    return <AgentIcon presetId={group.presetId} />;
  }
  if (group.kind === "projectless") {
    return <MessageSquare />;
  }
  if (group.kind === "status") {
    if (group.statusKey === "approval") {
      return <span className="size-2 shrink-0 rounded-full bg-status-warning" />;
    }
    if (group.statusKey === "running") {
      return <span className="size-2 shrink-0 rounded-full bg-status-progress" />;
    }
    if (group.statusKey === "unread") {
      return <span className="size-2 shrink-0 rounded-full bg-status-success" />;
    }
    if (group.statusKey === "pinned") {
      return <Pin />;
    }
    return <MessageSquare />;
  }
  return null;
}

function GroupHeaderRow({
  group,
  expanded,
  disabled,
  actions,
  canDrag,
  dropPosition,
  onToggle,
  onNewChat,
  onNewChatDragStart,
  onNewChatDragEnd,
  onDragStart,
  onDragEnd,
}: {
  group: SidebarGroup;
  expanded: boolean;
  disabled: boolean;
  actions: RowAction[];
  canDrag: boolean;
  dropPosition?: "before" | "after";
  onToggle: () => void;
  onNewChat?: () => void;
  onNewChatDragStart?: (event: DragEvent<HTMLElement>) => void;
  onNewChatDragEnd?: () => void;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
}) {
  const { t } = useT();
  const row = (
    <div
      className={`group/project flex min-w-0 items-center rounded-lg hover:bg-sidebar-accent has-[[data-state=open]]:bg-sidebar-accent ${
        dropPosition === "before"
          ? "border-t-2 border-primary"
          : dropPosition === "after"
            ? "border-b-2 border-primary"
            : ""
      }`}
    >
      <Button
        className="h-8 min-w-0 flex-1 justify-start gap-2.5 px-2.5 text-[13px] font-normal text-sidebar-foreground hover:bg-transparent! hover:text-sidebar-accent-foreground aria-expanded:bg-transparent! [&_svg]:text-text-tertiary"
        variant="ghost"
        aria-expanded={expanded}
        title={group.projectPath ?? group.label}
        disabled={disabled}
        draggable={canDrag}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={onToggle}
      >
        <GroupLeadingIcon group={group} expanded={expanded} />
        <span className="min-w-0 flex-1 truncate text-left">{group.label}</span>
        {group.pinned && (
          <Pin
            aria-label={t("coding.sidebar.pinnedAria")}
            className="size-3 shrink-0 text-text-tertiary"
          />
        )}
      </Button>
      {(actions.length > 0 || onNewChat) && (
        <div className="flex shrink-0 items-center pr-1 opacity-0 group-hover/project:opacity-100 has-[:focus-visible]:opacity-100 has-[[data-state=open]]:opacity-100">
          {actions.length > 0 && (
            <RowMenuButton
              actions={actions}
              label={t("coding.sidebar.projectOptionsAria", { label: group.label })}
              disabled={disabled}
              icon={EllipsisVertical}
            />
          )}
          {onNewChat && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-text-tertiary hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              aria-label={t("coding.sidebar.newChatInGroup", { label: group.label })}
              title={t("coding.sidebar.newChatDragTitle")}
              disabled={disabled}
              draggable={!disabled && Boolean(onNewChatDragStart)}
              onDragStart={onNewChatDragStart}
              onDragEnd={onNewChatDragEnd}
              onClick={onNewChat}
            >
              <Plus />
            </Button>
          )}
        </div>
      )}
    </div>
  );

  if (actions.length === 0) return row;
  return (
    <RowContextMenu actions={actions} disabled={disabled}>
      {row}
    </RowContextMenu>
  );
}

function SidebarSessionRow({
  item,
  title,
  subtitle,
  prefs,
  active,
  openInSplit,
  indent,
  hidePinIcon = false,
  disabled,
  dropPosition,
  actions,
  onOpen,
  onQuickArchive,
  onQuickUnarchive,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  item: SidebarSessionItem;
  title: string;
  subtitle?: string;
  prefs: SidebarViewPrefs;
  active: boolean;
  openInSplit: boolean;
  indent: boolean;
  hidePinIcon?: boolean;
  disabled: boolean;
  dropPosition?: "before" | "after";
  actions: RowAction[];
  onOpen: () => void;
  onQuickArchive: () => void;
  onQuickUnarchive: () => void;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onDragOver?: (event: DragEvent<HTMLElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (event: DragEvent<HTMLElement>) => void;
}) {
  const { t } = useT();
  const indicator = item.indicator;
  return (
    <li
      className={indent ? "min-w-0 pl-4" : "min-w-0"}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <RowContextMenu actions={actions} disabled={disabled}>
        <div
          className={`group/thread flex min-w-0 items-center rounded-lg transition-colors ${
            active
              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
              : openInSplit
                ? "bg-sidebar-accent/55 text-sidebar-accent-foreground hover:bg-sidebar-accent"
                : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          } ${
            dropPosition === "before"
              ? "border-t-2 border-primary"
              : dropPosition === "after"
                ? "border-b-2 border-primary"
                : ""
          }`}
        >
          <Button
            variant="ghost"
            className={`min-w-0 flex-1 justify-start gap-2 px-2.5 text-[13px] hover:bg-transparent! ${
              active ? "font-medium text-sidebar-accent-foreground" : "font-normal"
            } ${subtitle ? "h-auto py-1.5" : "h-8"}`}
            disabled={disabled}
            draggable={!disabled && Boolean(onDragStart)}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            aria-current={active ? "page" : undefined}
            title={title}
            onClick={onOpen}
          >
            {indicator === "approval" ? (
              <span
                role="img"
                aria-label={t("coding.sidebar.indicator.approval")}
                title={t("coding.sidebar.indicator.approval")}
                className="size-1.5 shrink-0 rounded-full bg-status-warning"
              />
            ) : indicator === "running" ? (
              <span
                role="img"
                aria-label={t("coding.sidebar.indicator.running")}
                title={t("coding.sidebar.indicator.running")}
                className="size-1.5 shrink-0 animate-pulse rounded-full bg-status-progress"
              />
            ) : indicator === "unread" ? (
              <span
                role="img"
                aria-label={t("coding.sidebar.indicator.unreadAria")}
                title={t("coding.sidebar.indicator.unreadTitle")}
                className="size-1.5 shrink-0 rounded-full bg-status-success"
              />
            ) : null}

            {item.pinned && !hidePinIcon && (
              <Pin
                aria-label={t("coding.sidebar.pinnedChatAria")}
                className="size-3 shrink-0 text-text-tertiary"
              />
            )}

            <span className="flex min-w-0 flex-1 flex-col text-left">
              <span
                className={
                  indicator === "unread"
                    ? "truncate font-medium text-sidebar-accent-foreground"
                    : "truncate"
                }
              >
                {title}
              </span>
              {subtitle && (
                <span className="truncate text-[11px] leading-tight text-text-tertiary">
                  {subtitle}
                </span>
              )}
            </span>
          </Button>

          {/* 右侧：平时显示装饰/相对时间，hover 或菜单打开时切换为一键归档/恢复 + ⋮ 菜单 */}
          <div className="flex shrink-0 items-center pr-2">
            <div className="flex items-center gap-1.5 group-hover/thread:hidden group-has-[:focus-visible]/thread:hidden group-has-[[data-state=open]]/thread:hidden">
              {prefs.decorations.agentBadge && item.presetId && (
                <AgentIcon presetId={item.presetId} className="size-3 opacity-75" />
              )}
              {openInSplit && !active && (
                <Columns2
                  aria-label={t("coding.sidebar.openInSplitAria")}
                  className="size-3 shrink-0 text-text-tertiary"
                />
              )}
              {prefs.decorations.relativeTime && item.relativeTime && (
                <span className="text-[11px] text-text-tertiary tabular-nums">
                  {item.relativeTime}
                </span>
              )}
            </div>

            <div className="hidden items-center group-hover/thread:flex group-has-[:focus-visible]/thread:flex group-has-[[data-state=open]]/thread:flex">
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-text-tertiary hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                aria-label={
                  item.archived
                    ? t("coding.sidebar.restoreSessionAria", { title })
                    : t("coding.sidebar.archiveSessionAria", { title })
                }
                title={
                  item.archived
                    ? t("coding.sidebar.restoreSessionTitle")
                    : t("coding.sidebar.archiveSessionTitle")
                }
                disabled={disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  if (item.archived) onQuickUnarchive();
                  else onQuickArchive();
                }}
              >
                {item.archived ? <ArchiveRestore /> : <Archive />}
              </Button>
              {actions.length > 0 && (
                <RowMenuButton
                  actions={actions}
                  label={t("coding.sidebar.sessionActionsAria", { title })}
                  disabled={disabled}
                  icon={EllipsisVertical}
                />
              )}
            </div>
          </div>
        </div>
      </RowContextMenu>
    </li>
  );
}
