/**
 * 全局个人记忆中心：用本地 SQLite 存储跨项目、跨对话、跨 Agent 共享的个人偏好与习惯。
 *
 * - 使用 Node 内置 `node:sqlite`（`DatabaseSync`），不引 Electron，单元测试可直接运行。
 * - 每条记忆最长 500 字；常驻记忆最多 50 条，自动注入上下文时控制在 4000 字预算内。
 * - 写入重复内容时自动去重并刷新更新时间，避免越聊越冗余。
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  formatPinnedMemoryPrompt,
  MAX_MEMORY_CONTENT_LENGTH,
  MAX_PINNED_MEMORIES,
  type MemoryCreateInput,
  type MemoryErrorCode,
  type MemoryEvent,
  type MemoryItem,
  type MemorySettings,
  type MemorySource,
  type MemoryUpdateInput,
} from "../shared/memory.ts";
import { mt } from "./i18n/index.ts";

export class MemoryError extends Error {
  readonly code: MemoryErrorCode;
  constructor(code: MemoryErrorCode, message: string) {
    super(message);
    this.name = "MemoryError";
    this.code = code;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memories_pinned_updated ON memories(pinned DESC, updated_at DESC);
CREATE TABLE IF NOT EXISTS memory_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const SETTING_ENABLED_KEY = "enabled";

type MemoryRow = {
  id: string;
  content: string;
  pinned: number;
  source: string;
  created_at: string;
  updated_at: string;
};

function normalizeContent(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    throw new MemoryError("invalid-content", mt("memory.empty"));
  }
  if (normalized.length > MAX_MEMORY_CONTENT_LENGTH) {
    throw new MemoryError(
      "invalid-content",
      mt("memory.tooLong", { max: MAX_MEMORY_CONTENT_LENGTH, current: normalized.length }),
    );
  }
  return normalized;
}

function toMemoryItem(row: MemoryRow): MemoryItem {
  return {
    id: row.id,
    content: row.content,
    pinned: row.pinned !== 0,
    source: row.source === "agent" ? "agent" : "user",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type MemoryRecordOutcome = {
  item: MemoryItem;
  deduplicated: boolean;
  pinnedDemoted: boolean;
};

function requireObject(raw: unknown, message: string): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(message);
  }
  return raw as Record<string, unknown>;
}

function optionalBoolean(raw: unknown): boolean | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "boolean") throw new Error(mt("memory.invalidBool"));
  return raw;
}

/** 校验并归一化 IPC 传入的新增记忆参数，合法来源为 "user" | "agent"（省略默认 "user"）。 */
export function parseMemoryCreateInput(raw: unknown): MemoryCreateInput {
  const obj = requireObject(raw, mt("memory.invalidObject"));
  if (typeof obj.content !== "string") throw new Error(mt("memory.invalidContentType"));
  let source: MemorySource;
  if (obj.source === undefined || obj.source === "user") {
    source = "user";
  } else if (obj.source === "agent") {
    source = "agent";
  } else {
    throw new Error(mt("memory.invalidSource"));
  }
  return {
    content: obj.content,
    pinned: optionalBoolean(obj.pinned),
    source,
  };
}

/** 校验并归一化 IPC 传入的更新记忆参数。 */
export function parseMemoryUpdateInput(raw: unknown): MemoryUpdateInput {
  const obj = requireObject(raw, mt("memory.invalidUpdateObject"));
  if (obj.content !== undefined && obj.content !== null && typeof obj.content !== "string") {
    throw new Error(mt("memory.invalidContentType"));
  }
  return {
    content: typeof obj.content === "string" ? obj.content : undefined,
    pinned: optionalBoolean(obj.pinned),
  };
}

/** 校验并归一化 IPC 传入的记忆设置参数。 */
export function parseMemorySettingsInput(raw: unknown): Partial<MemorySettings> {
  const obj = requireObject(raw, mt("memory.invalidSettingsObject"));
  return {
    enabled: optionalBoolean(obj.enabled),
  };
}

export class MemoryStore {
  readonly #db: DatabaseSync;
  readonly #now: () => Date;
  readonly #listeners = new Set<(event: MemoryEvent) => void>();

  constructor(dir: string, options: { now?: () => Date } = {}) {
    this.#now = options.now ?? (() => new Date());
    mkdirSync(dir, { recursive: true });
    this.#db = new DatabaseSync(join(dir, "memories.db"));
    this.#db.exec("PRAGMA journal_mode = WAL;");
    this.#db.exec(SCHEMA);
  }

  close(): void {
    this.#db.close();
  }

  subscribe(listener: (event: MemoryEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  list(): MemoryItem[] {
    const rows = this.#db
      .prepare(
        "SELECT id, content, pinned, source, created_at, updated_at FROM memories ORDER BY pinned DESC, updated_at DESC, rowid DESC",
      )
      .all() as MemoryRow[];
    return rows.map(toMemoryItem);
  }

  pinned(): MemoryItem[] {
    const rows = this.#db
      .prepare(
        "SELECT id, content, pinned, source, created_at, updated_at FROM memories WHERE pinned = 1 ORDER BY updated_at DESC, rowid DESC",
      )
      .all() as MemoryRow[];
    return rows.map(toMemoryItem);
  }

  search(query: string, limit = 30): MemoryItem[] {
    const capped = Math.max(1, Math.min(100, Math.floor(limit)));
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) {
      return this.list().slice(0, capped);
    }

    const all = this.list();
    const scored: { item: MemoryItem; matchedTerms: number }[] = [];
    for (const item of all) {
      const lower = item.content.toLowerCase();
      let matchedTerms = 0;
      for (const term of terms) {
        if (lower.includes(term)) matchedTerms += 1;
      }
      if (matchedTerms > 0) {
        scored.push({ item, matchedTerms });
      }
    }

    scored.sort((a, b) => {
      if (b.matchedTerms !== a.matchedTerms) return b.matchedTerms - a.matchedTerms;
      if (a.item.pinned !== b.item.pinned) return a.item.pinned ? -1 : 1;
      return b.item.updatedAt.localeCompare(a.item.updatedAt);
    });

    return scored.slice(0, capped).map((entry) => entry.item);
  }

  record(input: MemoryCreateInput): MemoryRecordOutcome {
    const content = normalizeContent(input.content);
    const source: MemorySource = input.source === "agent" ? "agent" : "user";
    const now = this.#now().toISOString();
    const lowerTarget = content.toLowerCase();

    const existing = this.list().find((item) => item.content.toLowerCase() === lowerTarget);
    if (existing) {
      let nextPinned = existing.pinned;
      let pinnedDemoted = false;
      if (input.pinned !== undefined && input.pinned !== existing.pinned) {
        if (input.pinned && this.#pinnedCount() >= MAX_PINNED_MEMORIES) {
          if (source === "agent") {
            pinnedDemoted = true;
          } else {
            throw new MemoryError(
              "pinned-limit",
              mt("memory.pinnedLimit", { max: MAX_PINNED_MEMORIES }),
            );
          }
        } else {
          nextPinned = input.pinned;
        }
      }

      this.#db
        .prepare("UPDATE memories SET pinned = ?, updated_at = ? WHERE id = ?")
        .run(nextPinned ? 1 : 0, now, existing.id);
      const item = this.#readById(existing.id);
      this.#emit({ kind: "changed" });
      return { item, deduplicated: true, pinnedDemoted };
    }

    let pinned = input.pinned ?? true;
    let pinnedDemoted = false;
    if (pinned && this.#pinnedCount() >= MAX_PINNED_MEMORIES) {
      if (source === "agent") {
        pinned = false;
        pinnedDemoted = true;
      } else {
        throw new MemoryError(
          "pinned-limit",
          `常驻记忆最多 ${MAX_PINNED_MEMORIES} 条，请先取消部分常驻记忆。`,
        );
      }
    }

    const id = randomUUID();
    this.#db
      .prepare(
        `INSERT INTO memories (id, content, pinned, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, content, pinned ? 1 : 0, source, now, now);
    const item = this.#readById(id);
    this.#emit({ kind: "changed" });
    return { item, deduplicated: false, pinnedDemoted };
  }

  create(input: MemoryCreateInput): MemoryItem {
    return this.record(input).item;
  }

  update(id: string, input: MemoryUpdateInput): MemoryItem {
    const existing = this.#readById(id);
    const nextContent =
      input.content !== undefined ? normalizeContent(input.content) : existing.content;
    const nextPinned = input.pinned !== undefined ? input.pinned : existing.pinned;

    if (!existing.pinned && nextPinned && this.#pinnedCount() >= MAX_PINNED_MEMORIES) {
      throw new MemoryError(
        "pinned-limit",
        `常驻记忆最多 ${MAX_PINNED_MEMORIES} 条，请先取消部分常驻记忆。`,
      );
    }

    const now = this.#now().toISOString();
    this.#db
      .prepare("UPDATE memories SET content = ?, pinned = ?, updated_at = ? WHERE id = ?")
      .run(nextContent, nextPinned ? 1 : 0, now, id);
    const item = this.#readById(id);
    this.#emit({ kind: "changed" });
    return item;
  }

  remove(id: string): void {
    const result = this.#db.prepare("DELETE FROM memories WHERE id = ?").run(id);
    if (result.changes === 0) {
      throw new MemoryError("not-found", mt("memory.notFound", { id }));
    }
    this.#emit({ kind: "changed" });
  }

  clear(): number {
    const result = this.#db.prepare("DELETE FROM memories").run();
    const deleted = Number(result.changes);
    if (deleted > 0) {
      this.#emit({ kind: "changed" });
    }
    return deleted;
  }

  getSettings(): MemorySettings {
    const row = this.#db
      .prepare("SELECT value FROM memory_settings WHERE key = ?")
      .get(SETTING_ENABLED_KEY) as { value: string } | undefined;
    if (!row) return { enabled: true };
    return { enabled: row.value !== "false" };
  }

  saveSettings(input: Partial<MemorySettings>): MemorySettings {
    const current = this.getSettings();
    const next: MemorySettings = {
      enabled: typeof input.enabled === "boolean" ? input.enabled : current.enabled,
    };
    this.#db
      .prepare(
        `INSERT INTO memory_settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(SETTING_ENABLED_KEY, next.enabled ? "true" : "false");
    if (next.enabled !== current.enabled) {
      this.#emit({ kind: "changed" });
    }
    return next;
  }

  promptContext(): string {
    if (!this.getSettings().enabled) return "";
    return formatPinnedMemoryPrompt(this.pinned());
  }

  #pinnedCount(): number {
    const row = this.#db
      .prepare("SELECT COUNT(*) AS count FROM memories WHERE pinned = 1")
      .get() as {
      count: number;
    };
    return row.count;
  }

  #readById(id: string): MemoryItem {
    const row = this.#db
      .prepare(
        "SELECT id, content, pinned, source, created_at, updated_at FROM memories WHERE id = ?",
      )
      .get(id) as MemoryRow | undefined;
    if (!row) {
      throw new MemoryError("not-found", mt("memory.notFound", { id }));
    }
    return toMemoryItem(row);
  }

  #emit(event: MemoryEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
