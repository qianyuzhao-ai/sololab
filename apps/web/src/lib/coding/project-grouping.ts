/**
 * Coding 侧栏「项目分组」与「最近（无项目对话）」的纯函数归类引擎。
 *
 * 解决几个关键问题：
 * 1. 部分 ACP 服务端（实测 agy acp 1.5.23）的 session/list 会忽略 cwd 参数返回全量会话，
 *    因此统一只拉一次全量分页会话，在前端按归一化后的 cwd 严格分组；
 * 2. 用主进程提供的专属 scratchCwd 精准识别「无项目新聊天」，不再让 /Users/<name> 冒充成项目；
 * 3. 被用户显式移除（hidden）的项目以及系统临时目录、worktrees 不会倒灌进「最近」分区，
 *    也不会污染项目列表（但用户手动添加的目录不受自动发现过滤限制）；
 * 4. 所有分组内会话严格按 updatedAt 倒序排列，并兼容 URL 编码路径（如 %E6%A1%88%E4%BE%8B）。
 */
import type { AgentApi, AgentProject, AgentSessionInfo } from "@sololab/desktop/api";

const MAX_SESSION_PAGES = 20;

const HOME_DIR_RE = /^\/(?:Users|home)\/[^/]+$/;
const NOISE_PREFIXES = ["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"];
const NOISE_SEGMENTS = [
  "/.gemini/",
  "/.codex/",
  "/.claude/",
  "/.pi/",
  "/worktrees/",
  "/Library/Caches/",
  "/Library/Application Support/",
];

/** 去掉末尾多余斜杠（保留根路径 "/"）。 */
export function normalizeProjectPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "/") return "/";
  return trimmed.replace(/\/+$/, "");
}

/** 安全解码路径里的百分号编码（如 %E6%A1%88%E4%BE%8B -> 案例），失败则原样返回。 */
export function safeDecodePath(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 用于比较两个目录是否指向同一项目（去尾斜杠 + 解码百分号编码）。 */
export function canonicalProjectPath(raw: string): string {
  return normalizeProjectPath(safeDecodePath(raw));
}

/** 展示用项目名：取路径最后一段并安全解码中文百分号编码。 */
export function projectDisplayName(raw: string): string {
  const normalized = canonicalProjectPath(raw);
  return normalized.split("/").filter(Boolean).at(-1) ?? normalized;
}

/** 判断一个路径是否属于明显不该自动发现成项目的系统/临时/内部目录或裸家目录。 */
export function isNoiseProjectPath(raw: string): boolean {
  const normalized = canonicalProjectPath(raw);
  if (!normalized.startsWith("/") || normalized === "/") return true;
  if (HOME_DIR_RE.test(normalized)) return true;
  for (const prefix of NOISE_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) return true;
  }
  const padded = `${normalized}/`;
  for (const segment of NOISE_SEGMENTS) {
    if (padded.includes(segment)) return true;
  }
  return false;
}

/** 判断一个历史会话的 cwd 是否值得自动发现展示在「项目」列表里。 */
export function isDiscoverableProjectCwd(raw: string, scratchCwd?: string): boolean {
  const normalized = canonicalProjectPath(raw);
  if (!normalized) return false;
  if (scratchCwd && normalized === canonicalProjectPath(scratchCwd)) return false;
  return !isNoiseProjectPath(normalized);
}

/**
 * 判断一个会话是否属于「最近（无项目对话）」：
 * - 优先匹配主进程专属的 scratchCwd；
 * - 兼容旧版未设 scratchCwd 时落在裸家目录（/Users/<name>）的无项目聊天（前提是家目录未被当成显式项目或已隐藏）。
 * 绝不把被隐藏的普通项目或临时测试目录的会话归进「最近」。
 */
export function isProjectlessSession(
  cwd: string,
  options: {
    scratchCwd?: string;
    projectKeys: ReadonlySet<string>;
    hiddenKeys: ReadonlySet<string>;
  },
): boolean {
  const key = canonicalProjectPath(cwd);
  if (!key) return true;
  if (options.scratchCwd && key === canonicalProjectPath(options.scratchCwd)) {
    return true;
  }
  if (HOME_DIR_RE.test(key) && !options.projectKeys.has(key) && !options.hiddenKeys.has(key)) {
    return true;
  }
  return false;
}

function parseTimestamp(value?: string | null): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

function effectiveSessionTime(
  session: AgentSessionInfo,
  sessionStates?: Record<string, { updatedAt?: string }>,
): number {
  const fromState = parseTimestamp(sessionStates?.[session.sessionId]?.updatedAt);
  const fromInfo = parseTimestamp(session.updatedAt);
  return Math.max(fromState, fromInfo);
}

/** 全量分页拉取 ACP 会话列表（防游标死循环，自动去重并保留来源 presetId）。 */
export async function fetchAllAgentSessions(
  api: Pick<AgentApi, "listSessions">,
  maxPages = MAX_SESSION_PAGES,
): Promise<AgentSessionInfo[]> {
  const byId = new Map<string, AgentSessionInfo>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;

  for (let page = 0; page < maxPages; page += 1) {
    const response = await api.listSessions(cursor ? { cursor } : {});
    for (const entry of response.sessions ?? []) {
      const key = `${entry.presetId ?? ""}:${entry.sessionId}`;
      if (!byId.has(key)) {
        byId.set(key, entry);
      }
    }
    const next = response.nextCursor?.trim();
    if (!next || seenCursors.has(next)) break;
    seenCursors.add(next);
    cursor = next;
  }

  return [...byId.values()];
}

export type ProjectGroupingInput = {
  savedProjects: readonly AgentProject[];
  hiddenProjects: readonly string[];
  /** 每个被隐藏目录对应的移除时间（ISO 字符串）；若该项目之后产生了更新的会话则自动恢复显示。 */
  hiddenAt?: Readonly<Record<string, string>>;
  listedSessions: readonly AgentSessionInfo[];
  createdSessions: readonly AgentSessionInfo[];
  scratchCwd?: string;
  sessionStates?: Record<string, { updatedAt?: string }>;
};

export type ProjectGroupingResult = {
  /** 左栏「项目」分区要展示的规范化项目路径列表。 */
  projects: string[];
  /** 每个项目路径对应的会话列表（严格按归一化 cwd 匹配，按 updatedAt 倒序）。 */
  sessionsByProject: Record<string, AgentSessionInfo[]>;
  /** 左栏「最近」分区的无项目对话列表（按 updatedAt 倒序，不含隐藏项目的会话）。 */
  recentSessions: AgentSessionInfo[];
  /** 合并去重后的全部已知会话（方便按 sessionId 查元数据）。 */
  allSessions: AgentSessionInfo[];
};

export function groupProjectsAndSessions(input: ProjectGroupingInput): ProjectGroupingResult {
  const {
    savedProjects,
    hiddenProjects,
    hiddenAt,
    listedSessions,
    createdSessions,
    scratchCwd,
    sessionStates,
  } = input;

  // 1. 合并远端列表与本轮刚新建的会话：若服务端已返回同 sessionId，以服务端为主（保留更新的 updatedAt/title）。
  const sessionMap = new Map<string, AgentSessionInfo>();
  for (const entry of listedSessions) {
    sessionMap.set(entry.sessionId, entry);
  }
  const createdSessionIds = new Set<string>();
  for (const entry of createdSessions) {
    createdSessionIds.add(entry.sessionId);
    const existing = sessionMap.get(entry.sessionId);
    if (!existing) {
      sessionMap.set(entry.sessionId, entry);
    } else if (parseTimestamp(entry.updatedAt) > parseTimestamp(existing.updatedAt)) {
      sessionMap.set(entry.sessionId, {
        ...existing,
        presetId: existing.presetId ?? entry.presetId,
        title: existing.title ?? entry.title,
        updatedAt: entry.updatedAt,
      });
    }
  }
  const allSessions = [...sessionMap.values()];

  const hiddenAtByKey = new Map<string, number>();
  if (hiddenAt) {
    for (const [rawPath, iso] of Object.entries(hiddenAt)) {
      const key = canonicalProjectPath(rawPath);
      const ms = parseTimestamp(iso);
      if (key && ms > 0) {
        hiddenAtByKey.set(key, ms);
      }
    }
  }

  const hiddenKeys = new Set(hiddenProjects.map(canonicalProjectPath).filter(Boolean));
  // 若被移除的项目之后又新建了会话（本轮新建，或会话活跃时间晚于移除时间），自动恢复显示该目录。
  for (const session of allSessions) {
    if (!isDiscoverableProjectCwd(session.cwd, scratchCwd)) continue;
    const key = canonicalProjectPath(session.cwd);
    if (!key || !hiddenKeys.has(key)) continue;
    const hiddenMs = hiddenAtByKey.get(key) ?? 0;
    const sessionMs = effectiveSessionTime(session, sessionStates);
    if (createdSessionIds.has(session.sessionId) || (hiddenMs > 0 && sessionMs > hiddenMs)) {
      hiddenKeys.delete(key);
    }
  }
  const scratchKey = scratchCwd ? canonicalProjectPath(scratchCwd) : undefined;

  // 2. 先放入用户显式保存的项目（未隐藏的），保留用户添加顺序，不受噪声路径过滤限制。
  const projectKeyToPath = new Map<string, string>();
  const savedOrderedKeys: string[] = [];
  for (const saved of savedProjects) {
    const key = canonicalProjectPath(saved.path);
    if (!key || hiddenKeys.has(key) || (scratchKey && key === scratchKey)) continue;
    if (!projectKeyToPath.has(key)) {
      projectKeyToPath.set(key, normalizeProjectPath(saved.path));
      savedOrderedKeys.push(key);
    }
  }

  // 3. 按会话统计每个可发现项目的最新活跃时间，把未隐藏的新项目按最近活跃倒序追加。
  const discoveredLatest = new Map<string, { path: string; latestMs: number }>();
  for (const session of allSessions) {
    if (!isDiscoverableProjectCwd(session.cwd, scratchCwd)) continue;
    const key = canonicalProjectPath(session.cwd);
    if (!key || hiddenKeys.has(key) || projectKeyToPath.has(key)) continue;
    const ms = effectiveSessionTime(session, sessionStates);
    const prev = discoveredLatest.get(key);
    if (!prev || ms > prev.latestMs) {
      discoveredLatest.set(key, { path: key, latestMs: ms });
    }
  }

  const discoveredOrderedKeys = [...discoveredLatest.entries()]
    .sort((a, b) => b[1].latestMs - a[1].latestMs || a[0].localeCompare(b[0]))
    .map(([key, info]) => {
      projectKeyToPath.set(key, info.path);
      return key;
    });

  const orderedKeys = [...savedOrderedKeys, ...discoveredOrderedKeys];
  const projectKeys = new Set(orderedKeys);
  const projects = orderedKeys.map((key) => projectKeyToPath.get(key) ?? key);

  // 4. 严格按归一化 cwd 把会话分桶到对应项目，并单独筛出无项目会话。
  const sessionsByProject: Record<string, AgentSessionInfo[]> = {};
  for (const path of projects) {
    sessionsByProject[path] = [];
  }
  const recentSessions: AgentSessionInfo[] = [];

  for (const session of allSessions) {
    const key = canonicalProjectPath(session.cwd);
    const projectPath = projectKeyToPath.get(key);
    if (projectPath && sessionsByProject[projectPath]) {
      sessionsByProject[projectPath].push(session);
      continue;
    }
    if (isProjectlessSession(session.cwd, { scratchCwd, projectKeys, hiddenKeys })) {
      recentSessions.push(session);
    }
  }

  const sortByRecent = (a: AgentSessionInfo, b: AgentSessionInfo) => {
    const diff = effectiveSessionTime(b, sessionStates) - effectiveSessionTime(a, sessionStates);
    if (diff !== 0) return diff;
    return a.sessionId.localeCompare(b.sessionId);
  };

  for (const path of projects) {
    sessionsByProject[path]?.sort(sortByRecent);
  }
  recentSessions.sort(sortByRecent);

  return {
    projects,
    sessionsByProject,
    recentSessions,
    allSessions,
  };
}
