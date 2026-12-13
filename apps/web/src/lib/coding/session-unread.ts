/**
 * Coding 侧栏会话的未读完成状态与指示点优先级：
 * - 后台会话回复完成（或出错）且当前未停留在它上面时，记为未读；
 * - 切换到该会话，或该会话开始新一轮回复时，清除未读；
 * - 指示点优先级：等待权限审批 > 正在回复 > 回复完成未读。
 */

export type SessionIndicator = "approval" | "running" | "unread";

const STORAGE_KEY = "sololab.coding.unreadSessions";
const MAX_STORED_IDS = 200;

export function resolveSessionIndicator(input: {
  hasPendingApproval: boolean;
  isRunning: boolean;
  isUnread: boolean;
}): SessionIndicator | undefined {
  if (input.hasPendingApproval) return "approval";
  if (input.isRunning) return "running";
  if (input.isUnread) return "unread";
  return undefined;
}

export function markSessionUnread(
  current: ReadonlySet<string>,
  sessionId: string,
  activeOrVisible?: string | ReadonlySet<string>,
): Set<string> {
  const isVisible =
    typeof activeOrVisible === "string"
      ? sessionId === activeOrVisible
      : Boolean(activeOrVisible?.has(sessionId));
  if (!sessionId || isVisible || current.has(sessionId)) {
    return current as Set<string>;
  }
  const next = new Set(current);
  next.add(sessionId);
  return next;
}

export function markSessionRead(current: ReadonlySet<string>, sessionId: string): Set<string> {
  if (!sessionId || !current.has(sessionId)) {
    return current as Set<string>;
  }
  const next = new Set(current);
  next.delete(sessionId);
  return next;
}

/** 用户手动从菜单标为未读（哪怕当前会话正在打开也允许标记）。 */
export function markSessionUnreadManual(
  current: ReadonlySet<string>,
  sessionId: string,
): Set<string> {
  if (!sessionId || current.has(sessionId)) {
    return current as Set<string>;
  }
  const next = new Set(current);
  next.add(sessionId);
  return next;
}

/** 一键把所有未读对话标为已读。 */
export function clearAllUnread(): Set<string> {
  return new Set();
}

export function readUnreadSessionIds(storage?: Storage): Set<string> {
  try {
    const store = storage ?? globalThis.localStorage;
    const raw = store?.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === "string" && item.length > 0),
    );
  } catch {
    return new Set();
  }
}

export function writeUnreadSessionIds(ids: ReadonlySet<string>, storage?: Storage): void {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) return;
    if (ids.size === 0) {
      store.removeItem(STORAGE_KEY);
      return;
    }
    const list = Array.from(ids).slice(-MAX_STORED_IDS);
    store.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 存储不可用时仅在内存中保持未读状态。
  }
}

/** 从持久化的未读集合中移除指定会话 ID（供删除会话时顺手清理残留）。 */
export function removeUnreadSessionIdFromStorage(sessionId: string, storage?: Storage): void {
  if (!sessionId) return;
  const current = readUnreadSessionIds(storage);
  if (!current.has(sessionId)) return;
  current.delete(sessionId);
  writeUnreadSessionIds(current, storage);
}
