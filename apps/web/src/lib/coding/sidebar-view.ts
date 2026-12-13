/**
 * Coding 侧栏统一视图投影引擎（纯函数）。
 *
 * 把「会话」当作唯一的一等公民：无论是活跃会话、已归档会话还是无项目对话，
 * 都在这里按用户选定的 Group By / Sort By / Archived Only / Filters / Pin / Auto Pin
 * 投影成统一的分组列表与元数据，不再把无项目会话和已归档会话拆进割裂的视图。
 */
import type {
  AgentPresetId,
  AgentProject,
  AgentProjectGitMeta,
  AgentSessionInfo,
  AgentSessionMeta,
  ArchivedAgentSession,
} from "@sololab/desktop/api";
import { type MessageKey, t } from "../i18n/index.ts";
import {
  canonicalProjectPath,
  isDiscoverableProjectCwd,
  isProjectlessSession,
  normalizeProjectPath,
  projectDisplayName,
} from "./project-grouping.ts";
import { resolveSessionIndicator, type SessionIndicator } from "./session-unread.ts";

export type SidebarGroupBy = "project" | "repo" | "agent" | "status" | "none";
export type SidebarSortBy = "lastUpdated" | "lastPrompt" | "manual";
export type SidebarLastActivityFilter = "any" | "today" | "7d" | "30d";
export type SidebarStatusKey = "approval" | "running" | "unread" | "pinned" | "other";
export type SidebarGroupKind = "project" | "projectless" | "repo" | "agent" | "status" | "flat";

export type SidebarViewPrefs = {
  groupBy: SidebarGroupBy;
  sortBy: SidebarSortBy;
  archivedOnly: boolean;
  advancedOpen: boolean;
  filters: {
    lastActivity: SidebarLastActivityFilter;
    agent: AgentPresetId | "all";
    showPlugins: boolean;
  };
  subtitle: {
    worktree: boolean;
    agent: boolean;
  };
  decorations: {
    relativeTime: boolean;
    agentBadge: boolean;
  };
  autoPin: boolean;
  manualSessionOrder: string[];
};

const STORAGE_KEY = "sololab.coding.sidebarView";
const MAX_MANUAL_SESSIONS = 500;
const VALID_GROUP_BY = new Set<SidebarGroupBy>(["project", "repo", "agent", "status", "none"]);
const VALID_SORT_BY = new Set<SidebarSortBy>(["lastUpdated", "lastPrompt", "manual"]);
const VALID_LAST_ACTIVITY = new Set<SidebarLastActivityFilter>(["any", "today", "7d", "30d"]);
const VALID_PRESET_IDS = new Set<AgentPresetId>(["agy", "grok", "codex", "claude", "pi", "custom"]);

export const DEFAULT_SIDEBAR_VIEW_PREFS: SidebarViewPrefs = {
  groupBy: "project",
  sortBy: "lastUpdated",
  archivedOnly: false,
  advancedOpen: false,
  filters: {
    lastActivity: "any",
    agent: "all",
    showPlugins: true,
  },
  subtitle: {
    worktree: false,
    agent: false,
  },
  decorations: {
    relativeTime: true,
    agentBadge: false,
  },
  autoPin: false,
  manualSessionOrder: [],
};

function cloneDefaultPrefs(): SidebarViewPrefs {
  return {
    ...DEFAULT_SIDEBAR_VIEW_PREFS,
    filters: { ...DEFAULT_SIDEBAR_VIEW_PREFS.filters },
    subtitle: { ...DEFAULT_SIDEBAR_VIEW_PREFS.subtitle },
    decorations: { ...DEFAULT_SIDEBAR_VIEW_PREFS.decorations },
    manualSessionOrder: [],
  };
}

export function readSidebarViewPrefs(storage?: Storage): SidebarViewPrefs {
  try {
    const store = storage ?? globalThis.localStorage;
    const raw = store?.getItem(STORAGE_KEY);
    if (!raw) return cloneDefaultPrefs();
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return cloneDefaultPrefs();
    }
    const obj = parsed as Record<string, unknown>;
    const filters =
      typeof obj.filters === "object" && obj.filters !== null
        ? (obj.filters as Record<string, unknown>)
        : {};
    const subtitle =
      typeof obj.subtitle === "object" && obj.subtitle !== null
        ? (obj.subtitle as Record<string, unknown>)
        : {};
    const decorations =
      typeof obj.decorations === "object" && obj.decorations !== null
        ? (obj.decorations as Record<string, unknown>)
        : {};
    const manualSessionOrder = Array.isArray(obj.manualSessionOrder)
      ? Array.from(
          new Set(
            obj.manualSessionOrder.filter(
              (item): item is string => typeof item === "string" && item.trim().length > 0,
            ),
          ),
        ).slice(0, MAX_MANUAL_SESSIONS)
      : [];

    return {
      groupBy: VALID_GROUP_BY.has(obj.groupBy as SidebarGroupBy)
        ? (obj.groupBy as SidebarGroupBy)
        : DEFAULT_SIDEBAR_VIEW_PREFS.groupBy,
      sortBy: VALID_SORT_BY.has(obj.sortBy as SidebarSortBy)
        ? (obj.sortBy as SidebarSortBy)
        : DEFAULT_SIDEBAR_VIEW_PREFS.sortBy,
      archivedOnly:
        typeof obj.archivedOnly === "boolean"
          ? obj.archivedOnly
          : DEFAULT_SIDEBAR_VIEW_PREFS.archivedOnly,
      advancedOpen:
        typeof obj.advancedOpen === "boolean"
          ? obj.advancedOpen
          : DEFAULT_SIDEBAR_VIEW_PREFS.advancedOpen,
      filters: {
        lastActivity: VALID_LAST_ACTIVITY.has(filters.lastActivity as SidebarLastActivityFilter)
          ? (filters.lastActivity as SidebarLastActivityFilter)
          : DEFAULT_SIDEBAR_VIEW_PREFS.filters.lastActivity,
        agent:
          filters.agent === "all" || VALID_PRESET_IDS.has(filters.agent as AgentPresetId)
            ? (filters.agent as AgentPresetId | "all")
            : DEFAULT_SIDEBAR_VIEW_PREFS.filters.agent,
        showPlugins:
          typeof filters.showPlugins === "boolean"
            ? filters.showPlugins
            : DEFAULT_SIDEBAR_VIEW_PREFS.filters.showPlugins,
      },
      subtitle: {
        worktree:
          typeof subtitle.worktree === "boolean"
            ? subtitle.worktree
            : DEFAULT_SIDEBAR_VIEW_PREFS.subtitle.worktree,
        agent:
          typeof subtitle.agent === "boolean"
            ? subtitle.agent
            : DEFAULT_SIDEBAR_VIEW_PREFS.subtitle.agent,
      },
      decorations: {
        relativeTime:
          typeof decorations.relativeTime === "boolean"
            ? decorations.relativeTime
            : DEFAULT_SIDEBAR_VIEW_PREFS.decorations.relativeTime,
        agentBadge:
          typeof decorations.agentBadge === "boolean"
            ? decorations.agentBadge
            : DEFAULT_SIDEBAR_VIEW_PREFS.decorations.agentBadge,
      },
      autoPin: typeof obj.autoPin === "boolean" ? obj.autoPin : DEFAULT_SIDEBAR_VIEW_PREFS.autoPin,
      manualSessionOrder,
    };
  } catch {
    return cloneDefaultPrefs();
  }
}

export function writeSidebarViewPrefs(prefs: SidebarViewPrefs, storage?: Storage): void {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) return;
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...prefs,
        manualSessionOrder: prefs.manualSessionOrder.slice(0, MAX_MANUAL_SESSIONS),
      }),
    );
  } catch {
    // 存储不可用时仅在内存中保持视图偏好。
  }
}

/** 删除会话时同步剔除持久化的手动排序残留 ID。 */
export function removeSessionFromManualOrder(sessionId: string, storage?: Storage): void {
  if (!sessionId) return;
  const prefs = readSidebarViewPrefs(storage);
  if (!prefs.manualSessionOrder.includes(sessionId)) return;
  writeSidebarViewPrefs(
    {
      ...prefs,
      manualSessionOrder: prefs.manualSessionOrder.filter((id) => id !== sessionId),
    },
    storage,
  );
}

export function hasActiveSidebarFilters(prefs: SidebarViewPrefs): boolean {
  return (
    prefs.archivedOnly || prefs.filters.lastActivity !== "any" || prefs.filters.agent !== "all"
  );
}

/** 格式化轻量相对时间（例如 刚刚 / 15m / 3h / 2d / 1mo / 1y）。 */
export function formatRelativeTime(
  isoOrMs: string | number | null | undefined,
  nowMs = Date.now(),
): string {
  const ts =
    typeof isoOrMs === "number"
      ? isoOrMs
      : typeof isoOrMs === "string" && isoOrMs.trim()
        ? Date.parse(isoOrMs)
        : Number.NaN;
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffMs = Math.max(0, nowMs - ts);
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return t("coding.sidebar.relativeTime.justNow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (days < 365) return `${months}mo`;
  const years = Math.floor(days / 365);
  return `${years}y`;
}

function parseTs(value?: string | null): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export type SidebarSessionItem = {
  info: AgentSessionInfo;
  archived: boolean;
  archivedAt?: string;
  /** 归属项目路径（无项目对话为 undefined）。 */
  projectPath?: string;
  pinned: boolean;
  pinnedAtMs: number;
  autoPinned: boolean;
  indicator?: SessionIndicator;
  effectiveUpdatedMs: number;
  effectivePromptMs: number;
  relativeTime: string;
  branch?: string;
  isWorktree?: boolean;
  presetId?: AgentPresetId;
};

export type SidebarGroup = {
  id: string;
  kind: SidebarGroupKind;
  label: string;
  projectPath?: string;
  presetId?: AgentPresetId;
  statusKey?: SidebarStatusKey;
  pinned: boolean;
  autoPinned: boolean;
  sessions: SidebarSessionItem[];
};

export type SidebarViewModel = {
  headerTitle: string;
  groups: SidebarGroup[];
  /** 所有可见或匹配后的会话列表，方便按 id 反查归属。 */
  totalSessionCount: number;
};

export type SidebarViewInput = {
  prefs: SidebarViewPrefs;
  savedProjects: readonly AgentProject[];
  pinnedProjects: readonly string[];
  manualProjectOrder: readonly string[];
  activeSessions: readonly AgentSessionInfo[];
  archivedSessions: readonly ArchivedAgentSession[];
  sessionMeta: Readonly<Record<string, AgentSessionMeta>>;
  sessionStates?: Readonly<
    Record<string, { title?: string; updatedAt?: string; isRunning?: boolean }>
  >;
  pendingApprovalSessionIds?: ReadonlySet<string>;
  unreadSessionIds?: ReadonlySet<string>;
  projectGitMeta?: Readonly<Record<string, AgentProjectGitMeta>>;
  agentLabels?: Readonly<Record<string, string>>;
  scratchCwd?: string;
  nowMs?: number;
};

const GROUP_HEADER_TITLE_KEYS: Record<SidebarGroupBy, MessageKey> = {
  project: "coding.sidebar.header.project",
  repo: "coding.sidebar.header.repo",
  agent: "coding.sidebar.header.agent",
  status: "coding.sidebar.header.status",
  none: "coding.sidebar.header.none",
};

const STATUS_LABEL_KEYS: Record<SidebarStatusKey, MessageKey> = {
  approval: "coding.sidebar.status.approval",
  running: "coding.sidebar.status.running",
  unread: "coding.sidebar.status.unread",
  pinned: "coding.sidebar.status.pinned",
  other: "coding.sidebar.status.other",
};

const STATUS_ORDER: SidebarStatusKey[] = ["approval", "running", "unread", "pinned", "other"];

const INDICATOR_WEIGHT: Record<SessionIndicator, number> = {
  approval: 3,
  running: 2,
  unread: 1,
};

function findSessionMeta(
  sessionMeta: Readonly<Record<string, AgentSessionMeta>>,
  session: Pick<AgentSessionInfo, "sessionId" | "presetId">,
): AgentSessionMeta | undefined {
  if (session.presetId) {
    const exact = sessionMeta[`${session.presetId}:${session.sessionId}`];
    if (exact) return exact;
  }
  for (const entry of Object.values(sessionMeta)) {
    if (entry.sessionId === session.sessionId) return entry;
  }
  return undefined;
}

function activityThresholdMs(filter: SidebarLastActivityFilter, nowMs: number): number {
  if (filter === "any") return 0;
  if (filter === "today") {
    const startOfDay = new Date(nowMs);
    startOfDay.setHours(0, 0, 0, 0);
    return startOfDay.getTime();
  }
  const days = filter === "7d" ? 7 : 30;
  return nowMs - days * 86_400_000;
}

function indicatorPriority(indicator?: SessionIndicator): number {
  return indicator ? INDICATOR_WEIGHT[indicator] : 0;
}

function compareSessions(
  a: SidebarSessionItem,
  b: SidebarSessionItem,
  prefs: SidebarViewPrefs,
  manualSessionRank: ReadonlyMap<string, number>,
): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  if (a.pinned && b.pinned && a.pinnedAtMs !== b.pinnedAtMs) {
    return b.pinnedAtMs - a.pinnedAtMs;
  }
  if (prefs.autoPin && a.autoPinned !== b.autoPinned) {
    return a.autoPinned ? -1 : 1;
  }
  if (prefs.autoPin && a.autoPinned && b.autoPinned) {
    const prioDiff = indicatorPriority(b.indicator) - indicatorPriority(a.indicator);
    if (prioDiff !== 0) return prioDiff;
  }
  if (prefs.sortBy === "manual") {
    const rankA = manualSessionRank.get(a.info.sessionId);
    const rankB = manualSessionRank.get(b.info.sessionId);
    if (rankA !== undefined && rankB !== undefined && rankA !== rankB) {
      return rankA - rankB;
    }
    if (rankA !== undefined && rankB === undefined) return -1;
    if (rankA === undefined && rankB !== undefined) return 1;
  }
  if (prefs.sortBy === "lastPrompt") {
    if (a.effectivePromptMs !== b.effectivePromptMs) {
      return b.effectivePromptMs - a.effectivePromptMs;
    }
  }
  if (a.effectiveUpdatedMs !== b.effectiveUpdatedMs) {
    return b.effectiveUpdatedMs - a.effectiveUpdatedMs;
  }
  return a.info.sessionId.localeCompare(b.info.sessionId);
}

/** 精确统计某个规范化项目下的活跃与已归档会话数量（用于删除项目弹窗提示）。 */
export function countProjectSessions(
  projectPath: string,
  activeSessions: readonly AgentSessionInfo[],
  archivedSessions: readonly ArchivedAgentSession[],
): {
  activeCount: number;
  archivedCount: number;
  activeList: AgentSessionInfo[];
} {
  const targetKey = canonicalProjectPath(projectPath);
  if (!targetKey) {
    return { activeCount: 0, archivedCount: 0, activeList: [] };
  }
  const activeList = activeSessions.filter(
    (session) => canonicalProjectPath(session.cwd) === targetKey,
  );
  const archivedCount = archivedSessions.filter(
    (session) => session.cwd && canonicalProjectPath(session.cwd) === targetKey,
  ).length;
  return {
    activeCount: activeList.length,
    archivedCount,
    activeList,
  };
}

/** 对字符串顺序数组执行拖拽重排，保证结果无重复且保留原有未参与的元素。 */
export function reorderList(
  list: readonly string[],
  fromId: string,
  toId: string,
  position: "before" | "after",
): string[] {
  if (!fromId || !toId || fromId === toId) return [...list];
  const next = list.filter((item) => item !== fromId);
  const targetIdx = next.indexOf(toId);
  if (targetIdx === -1) {
    next.push(fromId);
    return next;
  }
  const insertAt = position === "before" ? targetIdx : targetIdx + 1;
  next.splice(insertAt, 0, fromId);
  return next;
}

export function buildSidebarViewModel(input: SidebarViewInput): SidebarViewModel {
  const {
    prefs,
    savedProjects,
    pinnedProjects,
    manualProjectOrder,
    activeSessions,
    archivedSessions,
    sessionMeta,
    sessionStates = {},
    pendingApprovalSessionIds = new Set<string>(),
    unreadSessionIds = new Set<string>(),
    projectGitMeta = {},
    agentLabels = {},
    scratchCwd,
    nowMs = Date.now(),
  } = input;

  const scratchKey = scratchCwd ? canonicalProjectPath(scratchCwd) : undefined;
  const savedKeyToPath = new Map<string, string>();
  const savedAddedAtByKey = new Map<string, number>();
  for (const saved of savedProjects) {
    const key = canonicalProjectPath(saved.path);
    if (!key || (scratchKey && key === scratchKey)) continue;
    if (!savedKeyToPath.has(key)) {
      savedKeyToPath.set(key, normalizeProjectPath(saved.path));
      savedAddedAtByKey.set(key, parseTs(saved.addedAt));
    }
  }

  // 把活跃或已归档会话转成统一的会话条目，便于后面对所有视图做同一套投影计算。
  const sourceSessions: Array<{
    info: AgentSessionInfo;
    archived: boolean;
    archivedAt?: string;
  }> = prefs.archivedOnly
    ? archivedSessions.map((entry) => ({
        info: {
          sessionId: entry.sessionId,
          cwd: entry.cwd ?? scratchCwd ?? "",
          title: entry.title ?? null,
          updatedAt: entry.updatedAt ?? entry.archivedAt,
          presetId: entry.presetId,
        },
        archived: true,
        archivedAt: entry.archivedAt,
      }))
    : activeSessions.map((entry) => ({
        info: entry,
        archived: false,
      }));

  // 汇总已知项目键集合（用于兼容旧版裸家目录无项目聊天的判断）。
  const knownProjectKeys = new Set<string>(savedKeyToPath.keys());
  for (const item of sourceSessions) {
    if (!isDiscoverableProjectCwd(item.info.cwd, scratchCwd)) continue;
    const key = canonicalProjectPath(item.info.cwd);
    if (key) knownProjectKeys.add(key);
  }

  const thresholdMs = activityThresholdMs(prefs.filters.lastActivity, nowMs);
  const manualSessionRank = new Map<string, number>();
  prefs.manualSessionOrder.forEach((sid, idx) => {
    manualSessionRank.set(sid, idx);
  });

  const gitMetaByKey = new Map<string, AgentProjectGitMeta>();
  for (const [rawPath, meta] of Object.entries(projectGitMeta)) {
    const key = canonicalProjectPath(rawPath);
    if (key) gitMetaByKey.set(key, meta);
  }

  // 过滤并构建会话展示条目。
  const items: SidebarSessionItem[] = [];
  for (const { info, archived, archivedAt } of sourceSessions) {
    if (prefs.filters.agent !== "all" && info.presetId !== prefs.filters.agent) {
      continue;
    }
    const liveState = sessionStates[info.sessionId];
    const meta = findSessionMeta(sessionMeta, info);
    const updatedMs = Math.max(
      parseTs(liveState?.updatedAt),
      parseTs(info.updatedAt),
      parseTs(archivedAt),
    );
    if (thresholdMs > 0 && updatedMs < thresholdMs) {
      continue;
    }
    const promptMs = Math.max(parseTs(meta?.lastPromptAt), updatedMs);
    const cwdKey = canonicalProjectPath(info.cwd);
    const projectless = isProjectlessSession(info.cwd, {
      scratchCwd,
      projectKeys: knownProjectKeys,
    });
    let projectPath: string | undefined;
    if (
      !projectless &&
      cwdKey &&
      (savedKeyToPath.has(cwdKey) || isDiscoverableProjectCwd(info.cwd, scratchCwd))
    ) {
      projectPath = savedKeyToPath.get(cwdKey) ?? cwdKey;
    }

    const indicator = archived
      ? undefined
      : resolveSessionIndicator({
          hasPendingApproval: pendingApprovalSessionIds.has(info.sessionId),
          isRunning: Boolean(liveState?.isRunning),
          isUnread: unreadSessionIds.has(info.sessionId),
        });
    const pinned = Boolean(meta?.pinned);
    const autoPinned = Boolean(prefs.autoPin && indicator);
    const gitMeta = projectPath ? gitMetaByKey.get(canonicalProjectPath(projectPath)) : undefined;

    items.push({
      info,
      archived,
      archivedAt,
      projectPath,
      pinned,
      pinnedAtMs: parseTs(meta?.pinnedAt),
      autoPinned,
      indicator,
      effectiveUpdatedMs: updatedMs,
      effectivePromptMs: promptMs,
      relativeTime: formatRelativeTime(updatedMs, nowMs),
      branch: gitMeta?.branch ?? undefined,
      isWorktree: gitMeta?.isWorktree,
      presetId: info.presetId,
    });
  }

  const sortItems = (list: SidebarSessionItem[]) => {
    list.sort((a, b) => compareSessions(a, b, prefs, manualSessionRank));
  };

  const pinnedProjectRank = new Map<string, number>();
  pinnedProjects.forEach((rawPath, idx) => {
    const key = canonicalProjectPath(rawPath);
    if (key && !pinnedProjectRank.has(key)) pinnedProjectRank.set(key, idx);
  });

  const manualProjectRank = new Map<string, number>();
  manualProjectOrder.forEach((rawPath, idx) => {
    const key = canonicalProjectPath(rawPath);
    if (key && !manualProjectRank.has(key)) manualProjectRank.set(key, idx);
  });

  const savedProjectRank = new Map<string, number>();
  let savedIdx = 0;
  for (const key of savedKeyToPath.keys()) {
    savedProjectRank.set(key, savedIdx);
    savedIdx += 1;
  }

  const hasFilterActive = hasActiveSidebarFilters(prefs);
  const headerTitle = t(GROUP_HEADER_TITLE_KEYS[prefs.groupBy]);

  // 5 种分组投影。
  if (prefs.groupBy === "none") {
    const flatSessions = [...items];
    sortItems(flatSessions);
    return {
      headerTitle,
      totalSessionCount: flatSessions.length,
      groups:
        flatSessions.length > 0
          ? [
              {
                id: "flat",
                kind: "flat",
                label: t("coding.sidebar.group.allChats"),
                pinned: false,
                autoPinned: false,
                sessions: flatSessions,
              },
            ]
          : [],
    };
  }

  if (prefs.groupBy === "status") {
    const buckets: Record<SidebarStatusKey, SidebarSessionItem[]> = {
      approval: [],
      running: [],
      unread: [],
      pinned: [],
      other: [],
    };
    for (const item of items) {
      if (item.indicator === "approval") buckets.approval.push(item);
      else if (item.indicator === "running") buckets.running.push(item);
      else if (item.indicator === "unread") buckets.unread.push(item);
      else if (item.pinned) buckets.pinned.push(item);
      else buckets.other.push(item);
    }
    const groups: SidebarGroup[] = [];
    for (const statusKey of STATUS_ORDER) {
      const list = buckets[statusKey];
      if (!list.length) continue;
      sortItems(list);
      groups.push({
        id: `status:${statusKey}`,
        kind: "status",
        label: t(STATUS_LABEL_KEYS[statusKey]),
        statusKey,
        pinned: statusKey === "pinned",
        autoPinned: false,
        sessions: list,
      });
    }
    return {
      headerTitle,
      totalSessionCount: items.length,
      groups,
    };
  }

  if (prefs.groupBy === "agent") {
    const byAgent = new Map<string, { presetId?: AgentPresetId; sessions: SidebarSessionItem[] }>();
    for (const item of items) {
      const id = item.presetId ?? "unknown";
      const bucket = byAgent.get(id) ?? { presetId: item.presetId, sessions: [] };
      bucket.sessions.push(item);
      byAgent.set(id, bucket);
    }
    const groups: SidebarGroup[] = [...byAgent.entries()].map(([id, bucket]) => {
      sortItems(bucket.sessions);
      const label =
        (bucket.presetId && agentLabels[bucket.presetId]) ||
        bucket.presetId ||
        t("coding.sidebar.group.defaultAgent");
      return {
        id: `agent:${id}`,
        kind: "agent",
        label,
        presetId: bucket.presetId,
        pinned: false,
        autoPinned: Boolean(prefs.autoPin && bucket.sessions.some((s) => s.autoPinned)),
        sessions: bucket.sessions,
      };
    });
    groups.sort((a, b) => {
      if (prefs.autoPin && a.autoPinned !== b.autoPinned) return a.autoPinned ? -1 : 1;
      const latestA = a.sessions[0]?.effectiveUpdatedMs ?? 0;
      const latestB = b.sessions[0]?.effectiveUpdatedMs ?? 0;
      if (latestA !== latestB) return latestB - latestA;
      return a.label.localeCompare(b.label);
    });
    return {
      headerTitle,
      totalSessionCount: items.length,
      groups,
    };
  }

  if (prefs.groupBy === "repo") {
    const repoBuckets = new Map<
      string,
      {
        label: string;
        projectPath?: string;
        key: string;
        sessions: SidebarSessionItem[];
      }
    >();
    const projectlessSessions: SidebarSessionItem[] = [];

    for (const item of items) {
      if (!item.projectPath) {
        if (isProjectlessSession(item.info.cwd, { scratchCwd, projectKeys: knownProjectKeys })) {
          projectlessSessions.push(item);
        }
        continue;
      }
      const pKey = canonicalProjectPath(item.projectPath);
      const gitMeta = gitMetaByKey.get(pKey);
      const repoPath = gitMeta?.repoRoot
        ? normalizeProjectPath(gitMeta.repoRoot)
        : item.projectPath;
      const repoKey = canonicalProjectPath(repoPath);
      const existing = repoBuckets.get(repoKey);
      if (existing) {
        existing.sessions.push(item);
      } else {
        repoBuckets.set(repoKey, {
          label: gitMeta?.repoName || projectDisplayName(repoPath),
          projectPath: repoPath,
          key: repoKey,
          sessions: [item],
        });
      }
    }

    const repoGroups: SidebarGroup[] = [...repoBuckets.values()].map((bucket) => {
      sortItems(bucket.sessions);
      return {
        id: `repo:${bucket.key}`,
        kind: "repo",
        label: bucket.label,
        projectPath: bucket.projectPath,
        pinned: pinnedProjectRank.has(bucket.key),
        autoPinned: Boolean(prefs.autoPin && bucket.sessions.some((s) => s.autoPinned)),
        sessions: bucket.sessions,
      };
    });
    sortProjectGroups(repoGroups, {
      prefs,
      pinnedProjectRank,
      manualProjectRank,
      savedProjectRank,
      savedAddedAtByKey,
    });
    if (projectlessSessions.length > 0) {
      sortItems(projectlessSessions);
      repoGroups.push({
        id: "projectless",
        kind: "projectless",
        label: t("coding.sidebar.group.projectless"),
        pinned: false,
        autoPinned: false,
        sessions: projectlessSessions,
      });
    }
    return {
      headerTitle,
      totalSessionCount: items.length,
      groups: repoGroups,
    };
  }

  // 默认模式：Group By Project
  const projectBuckets = new Map<string, { path: string; sessions: SidebarSessionItem[] }>();
  if (!hasFilterActive) {
    for (const [key, path] of savedKeyToPath.entries()) {
      projectBuckets.set(key, { path, sessions: [] });
    }
  }
  const projectlessSessions: SidebarSessionItem[] = [];
  for (const item of items) {
    if (item.projectPath) {
      const key = canonicalProjectPath(item.projectPath);
      const existing = projectBuckets.get(key);
      if (existing) {
        existing.sessions.push(item);
      } else {
        projectBuckets.set(key, { path: item.projectPath, sessions: [item] });
      }
      continue;
    }
    if (isProjectlessSession(item.info.cwd, { scratchCwd, projectKeys: knownProjectKeys })) {
      projectlessSessions.push(item);
    }
  }

  const projectGroups: SidebarGroup[] = [...projectBuckets.entries()].map(([key, bucket]) => {
    sortItems(bucket.sessions);
    return {
      id: `project:${key}`,
      kind: "project",
      label: projectDisplayName(bucket.path),
      projectPath: bucket.path,
      pinned: pinnedProjectRank.has(key),
      autoPinned: Boolean(prefs.autoPin && bucket.sessions.some((s) => s.autoPinned)),
      sessions: bucket.sessions,
    };
  });

  sortProjectGroups(projectGroups, {
    prefs,
    pinnedProjectRank,
    manualProjectRank,
    savedProjectRank,
    savedAddedAtByKey,
  });

  if (projectlessSessions.length > 0) {
    sortItems(projectlessSessions);
    projectGroups.push({
      id: "projectless",
      kind: "projectless",
      label: t("coding.sidebar.group.projectless"),
      pinned: false,
      autoPinned: false,
      sessions: projectlessSessions,
    });
  }

  return {
    headerTitle,
    totalSessionCount: items.length,
    groups: projectGroups,
  };
}

function groupLatestActivityMs(
  group: SidebarGroup,
  mode: "updated" | "prompt",
  savedAddedAtByKey: ReadonlyMap<string, number>,
): number {
  let max = 0;
  for (const session of group.sessions) {
    const val = mode === "prompt" ? session.effectivePromptMs : session.effectiveUpdatedMs;
    if (val > max) max = val;
  }
  if (max > 0) return max;
  if (group.projectPath) {
    return savedAddedAtByKey.get(canonicalProjectPath(group.projectPath)) ?? 0;
  }
  return 0;
}

function sortProjectGroups(
  groups: SidebarGroup[],
  context: {
    prefs: SidebarViewPrefs;
    pinnedProjectRank: ReadonlyMap<string, number>;
    manualProjectRank: ReadonlyMap<string, number>;
    savedProjectRank: ReadonlyMap<string, number>;
    savedAddedAtByKey: ReadonlyMap<string, number>;
  },
): void {
  const { prefs, pinnedProjectRank, manualProjectRank, savedProjectRank, savedAddedAtByKey } =
    context;

  groups.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.pinned && b.pinned) {
      const keyA = a.projectPath ? canonicalProjectPath(a.projectPath) : "";
      const keyB = b.projectPath ? canonicalProjectPath(b.projectPath) : "";
      const rankA = pinnedProjectRank.get(keyA) ?? Number.MAX_SAFE_INTEGER;
      const rankB = pinnedProjectRank.get(keyB) ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
    }
    if (prefs.autoPin && a.autoPinned !== b.autoPinned) {
      return a.autoPinned ? -1 : 1;
    }

    const keyA = a.projectPath ? canonicalProjectPath(a.projectPath) : "";
    const keyB = b.projectPath ? canonicalProjectPath(b.projectPath) : "";

    if (prefs.sortBy === "manual") {
      const mA = manualProjectRank.get(keyA);
      const mB = manualProjectRank.get(keyB);
      if (mA !== undefined && mB !== undefined && mA !== mB) return mA - mB;
      if (mA !== undefined && mB === undefined) return -1;
      if (mA === undefined && mB !== undefined) return 1;

      const sA = savedProjectRank.get(keyA);
      const sB = savedProjectRank.get(keyB);
      if (sA !== undefined && sB !== undefined && sA !== sB) return sA - sB;
      if (sA !== undefined && sB === undefined) return -1;
      if (sA === undefined && sB !== undefined) return 1;
    }

    const mode = prefs.sortBy === "lastPrompt" ? "prompt" : "updated";
    const timeA = groupLatestActivityMs(a, mode, savedAddedAtByKey);
    const timeB = groupLatestActivityMs(b, mode, savedAddedAtByKey);
    if (timeA !== timeB) return timeB - timeA;
    return a.label.localeCompare(b.label);
  });
}
