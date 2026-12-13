/**
 * Coding 工作台本地会话状态持久化（userData/agent-sessions.json）。
 *
 * 由 SoloLab 主进程统一维护三张本地集合：
 * - `archived`：可逆归档，从 Coding 侧栏移出并在设置页管理，恢复前禁止继续发送消息；
 * - `deleted`：黑名单兜底，仅当底层 Agent 暂不支持物理删除（或删除失败）时记入此处，防止列表死灰复燃；
 * - `meta`：会话本地元数据（重命名、置顶、最后提问时间）。
 *
 * 所有键按 `${presetId}:${sessionId}` 隔离，避免跨 Agent 的会话 ID 碰撞。
 * 写文件采用临时文件原子改名，损坏或缺失时优雅回退为空状态。
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  AgentPresetId,
  AgentSessionMeta,
  ArchivedAgentSession,
  DeletedAgentSession,
} from "../shared/agent.ts";

const VALID_PRESET_IDS = new Set<AgentPresetId>(["agy", "grok", "codex", "claude", "pi", "custom"]);

type StoredSessionStates = {
  archived: Record<string, ArchivedAgentSession>;
  deleted: Record<string, DeletedAgentSession>;
  meta: Record<string, AgentSessionMeta>;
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

function parseDeleted(raw: unknown): Record<string, DeletedAgentSession> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const result: Record<string, DeletedAgentSession> = {};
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

function parseMeta(raw: unknown): Record<string, AgentSessionMeta> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const result: Record<string, AgentSessionMeta> = {};
  for (const item of Object.values(raw as Record<string, unknown>)) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (!isPresetId(obj.presetId) || typeof obj.sessionId !== "string" || !obj.sessionId.trim()) {
      continue;
    }
    const sessionId = obj.sessionId.trim();
    const key = sessionStateKey(obj.presetId, sessionId);
    const entry: AgentSessionMeta = {
      presetId: obj.presetId,
      sessionId,
    };
    if (typeof obj.customTitle === "string" && obj.customTitle.trim()) {
      entry.customTitle = obj.customTitle.trim();
    }
    if (obj.pinned === true) {
      entry.pinned = true;
      if (typeof obj.pinnedAt === "string" && obj.pinnedAt.trim()) {
        entry.pinnedAt = obj.pinnedAt;
      }
    }
    if (typeof obj.lastPromptAt === "string" && Number.isFinite(Date.parse(obj.lastPromptAt))) {
      entry.lastPromptAt = obj.lastPromptAt;
    }
    if (entry.customTitle || entry.pinned || entry.lastPromptAt) {
      result[key] = entry;
    }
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

  /** 返回所有停留在本地隐藏黑名单中的已删除会话（按删除时间倒序）。 */
  async listDeleted(): Promise<DeletedAgentSession[]> {
    const state = await this.#load();
    return Object.values(state.deleted)
      .map((item) => ({ ...item }))
      .sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt));
  }

  /** 按规范化目录路径查询已归档会话，供删除项目时逐条走真删除流程。 */
  async listArchivedByCwd(
    canonicalTargetKey: string,
    canonicalize: (raw: string) => string,
  ): Promise<ArchivedAgentSession[]> {
    const state = await this.#load();
    return Object.values(state.archived)
      .filter((entry) => Boolean(entry.cwd && canonicalize(entry.cwd) === canonicalTargetKey))
      .map((entry) => ({ ...entry }));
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

  /** 永久标记为已删除（同时移出 archived 与 meta；仅当底层不支持真删除时作为黑名单兜底）。 */
  async markDeleted(presetId: AgentPresetId, sessionId: string): Promise<void> {
    const trimmed = sessionId.trim();
    if (!trimmed) throw new Error("会话 ID 不能为空");
    const key = sessionStateKey(presetId, trimmed);
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      delete state.archived[key];
      delete state.meta[key];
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

  /** 彻底从本地状态中抹除该会话（同时清理 archived、deleted 与 meta，不再写入黑名单）。 */
  async purge(presetId: AgentPresetId, sessionId: string): Promise<boolean> {
    const trimmed = sessionId.trim();
    if (!trimmed) return false;
    const key = sessionStateKey(presetId, trimmed);
    let changed = false;
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      if (key in state.archived) {
        delete state.archived[key];
        changed = true;
      }
      if (key in state.deleted) {
        delete state.deleted[key];
        changed = true;
      }
      if (key in state.meta) {
        delete state.meta[key];
        changed = true;
      }
      if (changed) {
        await this.#persist(state);
      }
    });
    this.#writes = run.catch(() => {});
    await run;
    return changed;
  }

  /** 返回所有会话的本地元数据（重命名、置顶、最后提问时间）。 */
  async listMeta(): Promise<Record<string, AgentSessionMeta>> {
    const state = await this.#load();
    const copy: Record<string, AgentSessionMeta> = {};
    for (const [key, item] of Object.entries(state.meta)) {
      copy[key] = { ...item };
    }
    return copy;
  }

  /** 更新单条会话的本地元数据；若无任何有效字段则清理键。 */
  async updateMeta(params: {
    presetId: AgentPresetId;
    sessionId: string;
    customTitle?: string | null;
    pinned?: boolean;
    lastPromptAt?: string;
  }): Promise<AgentSessionMeta> {
    const trimmed = params.sessionId.trim();
    if (!trimmed) throw new Error("会话 ID 不能为空");
    const key = sessionStateKey(params.presetId, trimmed);
    let saved: AgentSessionMeta = { presetId: params.presetId, sessionId: trimmed };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      const prev = state.meta[key];
      const next: AgentSessionMeta = {
        presetId: params.presetId,
        sessionId: trimmed,
        ...(prev?.customTitle ? { customTitle: prev.customTitle } : {}),
        ...(prev?.pinned
          ? { pinned: true, ...(prev.pinnedAt ? { pinnedAt: prev.pinnedAt } : {}) }
          : {}),
        ...(prev?.lastPromptAt ? { lastPromptAt: prev.lastPromptAt } : {}),
      };
      if (params.customTitle !== undefined) {
        const cleaned = params.customTitle?.trim() ?? "";
        if (cleaned) next.customTitle = cleaned;
        else delete next.customTitle;
      }
      if (params.pinned !== undefined) {
        if (params.pinned) {
          next.pinned = true;
          next.pinnedAt = prev?.pinnedAt ?? new Date().toISOString();
        } else {
          delete next.pinned;
          delete next.pinnedAt;
        }
      }
      if (
        typeof params.lastPromptAt === "string" &&
        Number.isFinite(Date.parse(params.lastPromptAt))
      ) {
        next.lastPromptAt = params.lastPromptAt;
      }
      if (next.customTitle || next.pinned || next.lastPromptAt) {
        state.meta[key] = next;
      } else {
        delete state.meta[key];
      }
      await this.#persist(state);
      saved = { ...next };
    });
    this.#writes = run.catch(() => {});
    await run;
    return saved;
  }

  /** 记录用户在该会话最近一次发送 prompt 的时间（供 Last Prompt 排序使用）。 */
  async recordPrompt(
    presetId: AgentPresetId,
    sessionId: string,
    at = new Date().toISOString(),
  ): Promise<void> {
    await this.updateMeta({ presetId, sessionId, lastPromptAt: at });
  }

  /** 批量永久删除属于指定规范化目录的已归档会话，返回删除数量。 */
  async deleteArchivedByCwd(
    canonicalTargetKey: string,
    canonicalize: (raw: string) => string,
  ): Promise<number> {
    let deletedCount = 0;
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      const now = new Date().toISOString();
      for (const [key, entry] of Object.entries(state.archived)) {
        if (!entry.cwd || canonicalize(entry.cwd) !== canonicalTargetKey) continue;
        delete state.archived[key];
        delete state.meta[key];
        state.deleted[key] = {
          presetId: entry.presetId,
          sessionId: entry.sessionId,
          deletedAt: now,
        };
        deletedCount += 1;
      }
      if (deletedCount > 0) {
        await this.#persist(state);
      }
    });
    this.#writes = run.catch(() => {});
    await run;
    return deletedCount;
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
          return { archived: {}, deleted: {}, meta: {} };
        }
        const obj = parsed as { archived?: unknown; deleted?: unknown; meta?: unknown };
        const deleted = parseDeleted(obj.deleted);
        const archived = parseArchived(obj.archived);
        const meta = parseMeta(obj.meta);
        // 若同一会话同时在 archived 与 deleted 中，以 deleted 为准。
        for (const key of Object.keys(deleted)) {
          delete archived[key];
          delete meta[key];
        }
        return { archived, deleted, meta };
      })
      .catch(() => ({ archived: {}, deleted: {}, meta: {} }));
    return this.#state;
  }
}
