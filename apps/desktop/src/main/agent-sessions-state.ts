/**
 * Coding 工作台本地会话状态持久化（userData/agent-sessions.json）。
 *
 * 标准 ACP 协议没有 `session/archive` 和 `session/delete`，因此由 SoloLab 主进程统一维护两张本地集合：
 * - `archived`：可逆归档，从 Coding 侧栏移出并在设置页管理，恢复前禁止继续发送消息；
 * - `deleted`：不可逆永久隐藏，删除时尽力调 `session/close` 并记录于此，确保不会死灰复燃。
 *
 * 所有键按 `${presetId}:${sessionId}` 隔离，避免跨 Agent 的会话 ID 碰撞。
 * 写文件采用临时文件原子改名，损坏或缺失时优雅回退为空状态。
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AgentPresetId, ArchivedAgentSession } from "../shared/agent.ts";

const VALID_PRESET_IDS = new Set<AgentPresetId>(["agy", "grok", "codex", "claude", "pi", "custom"]);

type DeletedSessionEntry = {
  presetId: AgentPresetId;
  sessionId: string;
  deletedAt: string;
};

type StoredSessionStates = {
  archived: Record<string, ArchivedAgentSession>;
  deleted: Record<string, DeletedSessionEntry>;
};

export function sessionStateKey(presetId: AgentPresetId, sessionId: string): string {
  return `${presetId}:${sessionId}`;
}

function isPresetId(value: unknown): value is AgentPresetId {
  return typeof value === "string" && VALID_PRESET_IDS.has(value as AgentPresetId);
}

function parseArchived(raw: unknown): Record<string, ArchivedAgentSession> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const result: Record<string, ArchivedAgentSession> = {};
  for (const item of Object.values(raw as Record<string, unknown>)) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (!isPresetId(obj.presetId) || typeof obj.sessionId !== "string" || !obj.sessionId.trim()) {
      continue;
    }
    const sessionId = obj.sessionId.trim();
    const key = sessionStateKey(obj.presetId, sessionId);
    const archivedAt =
      typeof obj.archivedAt === "string" && obj.archivedAt.trim()
        ? obj.archivedAt
        : new Date(0).toISOString();
    const entry: ArchivedAgentSession = {
      presetId: obj.presetId,
      sessionId,
      archivedAt,
    };
    if (typeof obj.title === "string" || obj.title === null) entry.title = obj.title;
    if (typeof obj.cwd === "string" && obj.cwd.trim()) entry.cwd = obj.cwd.trim();
    if (typeof obj.updatedAt === "string" || obj.updatedAt === null) {
      entry.updatedAt = obj.updatedAt;
    }
    result[key] = entry;
  }
  return result;
}

function parseDeleted(raw: unknown): Record<string, DeletedSessionEntry> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const result: Record<string, DeletedSessionEntry> = {};
  for (const item of Object.values(raw as Record<string, unknown>)) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (!isPresetId(obj.presetId) || typeof obj.sessionId !== "string" || !obj.sessionId.trim()) {
      continue;
    }
    const sessionId = obj.sessionId.trim();
    const key = sessionStateKey(obj.presetId, sessionId);
    const deletedAt =
      typeof obj.deletedAt === "string" && obj.deletedAt.trim()
        ? obj.deletedAt
        : new Date(0).toISOString();
    result[key] = { presetId: obj.presetId, sessionId, deletedAt };
  }
  return result;
}

export class AgentSessionsStateStore {
  readonly #file: string;
  #state: Promise<StoredSessionStates> | undefined;
  #writes: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  /** 返回所有已归档会话（按归档时间倒序）。 */
  async listArchived(): Promise<ArchivedAgentSession[]> {
    const state = await this.#load();
    return Object.values(state.archived)
      .map((item) => ({ ...item }))
      .sort((a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt));
  }

  /** 返回在 Coding 活跃侧栏中应隐藏的复合键集合（已归档 + 已删除）。 */
  async getHiddenKeys(): Promise<Set<string>> {
    const state = await this.#load();
    const keys = new Set<string>();
    for (const key of Object.keys(state.archived)) keys.add(key);
    for (const key of Object.keys(state.deleted)) keys.add(key);
    return keys;
  }

  async isArchived(presetId: AgentPresetId, sessionId: string): Promise<boolean> {
    const state = await this.#load();
    return sessionStateKey(presetId, sessionId) in state.archived;
  }

  async isDeleted(presetId: AgentPresetId, sessionId: string): Promise<boolean> {
    const state = await this.#load();
    return sessionStateKey(presetId, sessionId) in state.deleted;
  }

  /** 归档会话（若此前误标为已删除则同时移出 deleted）。 */
  async archive(entry: {
    presetId: AgentPresetId;
    sessionId: string;
    title?: string | null;
    cwd?: string;
    updatedAt?: string | null;
  }): Promise<ArchivedAgentSession> {
    const sessionId = entry.sessionId.trim();
    if (!sessionId) throw new Error("会话 ID 不能为空");
    const key = sessionStateKey(entry.presetId, sessionId);
    const archivedAt = new Date().toISOString();
    let saved: ArchivedAgentSession = {
      presetId: entry.presetId,
      sessionId,
      archivedAt,
      title: entry.title,
      cwd: entry.cwd?.trim() || undefined,
      updatedAt: entry.updatedAt,
    };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      const existing = state.archived[key];
      const next: ArchivedAgentSession = {
        presetId: entry.presetId,
        sessionId,
        archivedAt,
        title: entry.title !== undefined ? entry.title : existing?.title,
        cwd: entry.cwd?.trim() || existing?.cwd,
        updatedAt: entry.updatedAt !== undefined ? entry.updatedAt : existing?.updatedAt,
      };
      state.archived[key] = next;
      delete state.deleted[key];
      await this.#persist(state);
      saved = { ...next };
    });
    this.#writes = run.catch(() => {});
    await run;
    return saved;
  }

  /** 取消归档，返回原本是否处于归档状态。 */
  async unarchive(presetId: AgentPresetId, sessionId: string): Promise<boolean> {
    const trimmed = sessionId.trim();
    if (!trimmed) return false;
    const key = sessionStateKey(presetId, trimmed);
    let removed = false;
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      if (key in state.archived) {
        delete state.archived[key];
        removed = true;
        await this.#persist(state);
      }
    });
    this.#writes = run.catch(() => {});
    await run;
    return removed;
  }

  /** 永久标记为已删除（同时移出 archived）。 */
  async markDeleted(presetId: AgentPresetId, sessionId: string): Promise<void> {
    const trimmed = sessionId.trim();
    if (!trimmed) throw new Error("会话 ID 不能为空");
    const key = sessionStateKey(presetId, trimmed);
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      delete state.archived[key];
      state.deleted[key] = {
        presetId,
        sessionId: trimmed,
        deletedAt: new Date().toISOString(),
      };
      await this.#persist(state);
    });
    this.#writes = run.catch(() => {});
    await run;
  }

  async #persist(state: StoredSessionStates): Promise<void> {
    await mkdir(dirname(this.#file), { recursive: true });
    const temp = `${this.#file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2));
    await rename(temp, this.#file);
  }

  #load(): Promise<StoredSessionStates> {
    this.#state ??= readFile(this.#file, "utf8")
      .then((raw) => {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          return { archived: {}, deleted: {} };
        }
        const obj = parsed as { archived?: unknown; deleted?: unknown };
        const deleted = parseDeleted(obj.deleted);
        const archived = parseArchived(obj.archived);
        // 若同一会话同时在 archived 与 deleted 中，以 deleted 为准。
        for (const key of Object.keys(deleted)) {
          delete archived[key];
        }
        return { archived, deleted };
      })
      .catch(() => ({ archived: {}, deleted: {} }));
    return this.#state;
  }
}
