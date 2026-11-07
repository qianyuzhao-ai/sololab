/**
 * 对话消息的存取，跑在 AgentDO 里。SQL 执行函数从外面传进来，测试里用 node:sqlite。
 *
 * 一个 agent 有好几个会话（session_id）：跟用户的主对话是 main，每个委派任务一个（用 task id）。
 * 一个 ChatStore 只管一个会话；seq 是整个 agent 共用的自增主键，所以同一个会话里的 seq 会跳号，没关系。
 *
 * 消息内容存在 parts_json（一串片段）。text 列是正文片段拼起来的纯文字，只给预览和以后搜索用。
 */
import {
  type ChatError,
  type ChatMessage,
  type ChatRole,
  type ChatStatus,
  MAIN_SESSION_ID,
  type MessagePart,
  partsText,
} from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";
import { normalizeUsage } from "./usage.ts";

interface MessageRow {
  seq: number;
  id: string;
  role: ChatRole;
  text: string;
  parts_json: string | null;
  status: ChatStatus;
  error_json: string | null;
  model: string | null;
  usage_json: string | null;
  created_at: number;
  session_id: string;
}

function toMessage(r: MessageRow): ChatMessage {
  return {
    id: r.id,
    seq: r.seq,
    sessionId: r.session_id,
    role: r.role,
    parts: r.parts_json ? (JSON.parse(r.parts_json) as MessagePart[]) : textParts(r.text),
    status: r.status,
    error: r.error_json ? (JSON.parse(r.error_json) as ChatError) : null,
    model: r.model,
    createdAt: r.created_at,
    usage: normalizeUsage(r.usage_json ? JSON.parse(r.usage_json) : null),
  };
}

/** 一段纯文字 → 片段。空文字就是没有片段。 */
function textParts(text: string): MessagePart[] {
  return text ? [{ type: "text", text }] : [];
}

/** 主对话的会话 id。 */
export const MAIN_SESSION = MAIN_SESSION_ID;

export class ChatStore {
  private migrated = false;
  private readonly sql: Sql;
  private readonly now: () => number;
  private readonly newId: () => string;
  readonly session: string;

  constructor(
    sql: Sql,
    now: () => number = Date.now,
    newId: () => string = () => crypto.randomUUID(),
    session: string = MAIN_SESSION,
  ) {
    this.sql = sql;
    this.now = now;
    this.newId = newId;
    this.session = session;
  }

  private migrate(): void {
    if (this.migrated) return;
    this.sql`CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      error_json TEXT,
      model TEXT,
      usage_json TEXT,
      created_at INTEGER NOT NULL
    )`;
    // P1 加的列：老表没有就补上，再把老消息的 text 转成片段。跑几次都一样。
    const columns = this.sql<{ name: string }>`PRAGMA table_info(messages)`;
    if (!columns.some((c) => c.name === "parts_json")) {
      this.sql`ALTER TABLE messages ADD COLUMN parts_json TEXT`;
    }
    // P1 第 3 块加的列：老消息都属于主对话。
    if (!columns.some((c) => c.name === "session_id")) {
      this.sql`ALTER TABLE messages ADD COLUMN session_id TEXT NOT NULL DEFAULT 'main'`;
    }
    this.sql`CREATE INDEX IF NOT EXISTS messages_session_seq ON messages(session_id, seq)`;
    for (const r of this.sql<{ id: string; text: string }>`
      SELECT id, text FROM messages WHERE parts_json IS NULL`) {
      this.sql`UPDATE messages SET parts_json = ${JSON.stringify(textParts(r.text))}
        WHERE id = ${r.id}`;
    }
    this.migrated = true;
  }

  get(id: string): ChatMessage | null {
    this.migrate();
    const row = this.sql<MessageRow>`SELECT * FROM messages
      WHERE id = ${id} AND session_id = ${this.session}`[0];
    return row ? toMessage(row) : null;
  }

  /** seq 大于 afterSeq 的消息，最多 limit 条（从最新往回数），按 seq 从小到大返回。 */
  after(afterSeq: number, limit = 200): ChatMessage[] {
    this.migrate();
    return this.sql<MessageRow>`SELECT * FROM (
        SELECT * FROM messages WHERE seq > ${afterSeq} AND session_id = ${this.session}
        ORDER BY seq DESC LIMIT ${limit}
      ) ORDER BY seq`.map(toMessage);
  }

  /**
   * 所有会话里 seq 大于 afterSeq 的消息（工作 agent 的对话窗口要同时看主对话和任务会话）。
   * 最多 limit 条（从最新往回数），按 seq 从小到大返回。
   */
  allSessionsAfter(afterSeq: number, limit = 200): ChatMessage[] {
    this.migrate();
    return this.sql<MessageRow>`SELECT * FROM (
        SELECT * FROM messages WHERE seq > ${afterSeq} ORDER BY seq DESC LIMIT ${limit}
      ) ORDER BY seq`.map(toMessage);
  }

  /** 从游标向后逐页读完任务，不受近期聊天的 200 条上限影响。 */
  page(afterSeq: number, limit = 100): { messages: ChatMessage[]; hasMore: boolean } {
    this.migrate();
    const rows = this.sql<MessageRow>`SELECT * FROM messages
      WHERE session_id = ${this.session} AND seq > ${afterSeq}
      ORDER BY seq LIMIT ${limit + 1}`;
    return { messages: rows.slice(0, limit).map(toMessage), hasMore: rows.length > limit };
  }

  /** 按索引从新到旧分批读，避免为一次回复读取整个会话。 */
  *newest(afterSeq: number, beforeSeq: number): Iterable<ChatMessage> {
    this.migrate();
    let cursor = beforeSeq;
    while (cursor > afterSeq) {
      const rows = this.sql<MessageRow>`SELECT * FROM messages
        WHERE session_id = ${this.session} AND seq > ${afterSeq} AND seq < ${cursor}
        ORDER BY seq DESC LIMIT 32`;
      for (const row of rows) {
        cursor = row.seq;
        yield toMessage(row);
      }
      if (rows.length < 32) break;
    }
  }

  last(): ChatMessage | null {
    this.migrate();
    const row = this.sql<MessageRow>`SELECT * FROM messages WHERE session_id = ${this.session}
      ORDER BY seq DESC LIMIT 1`[0];
    return row ? toMessage(row) : null;
  }

  /** 最近一条有文字的消息（侧栏预览用）。 */
  lastWithText(): ChatMessage | null {
    this.migrate();
    const row = this
      .sql<MessageRow>`SELECT * FROM messages WHERE text != '' AND session_id = ${this.session}
        ORDER BY seq DESC LIMIT 1`[0];
    return row ? toMessage(row) : null;
  }

  addUser(text: string): ChatMessage {
    return this.insert("user", textParts(text), "done", null);
  }

  /** 系统插进对话的通知（比如任务完成了）。 */
  addEvent(parts: MessagePart[]): ChatMessage {
    return this.insert("event", parts, "done", null);
  }

  /** 新建一条「正在生成」的回复。 */
  startAssistant(model: string | null): ChatMessage {
    return this.insert("assistant", [], "streaming", model);
  }

  /** 生成过程中把已经生成的片段落库，中途刷新也能看到进度。 */
  saveProgress(id: string, parts: MessagePart[]): void {
    this.migrate();
    this.sql`UPDATE messages SET parts_json = ${JSON.stringify(parts)}, text = ${partsText(parts)}
      WHERE id = ${id} AND status = 'streaming' AND session_id = ${this.session}`;
  }

  finish(
    id: string,
    result: {
      parts: MessagePart[];
      status: Exclude<ChatStatus, "streaming">;
      error: ChatError | null;
      usage?: unknown;
    },
  ): ChatMessage | null {
    this.migrate();
    this.sql`UPDATE messages SET parts_json = ${JSON.stringify(result.parts)},
      text = ${partsText(result.parts)}, status = ${result.status},
      error_json = ${result.error ? JSON.stringify(result.error) : null},
      usage_json = ${result.usage === undefined ? null : JSON.stringify(result.usage)}
      WHERE id = ${id} AND session_id = ${this.session}`;
    return this.get(id);
  }

  /** 删掉一条消息（重新生成时删掉旧回复）。 */
  delete(id: string): void {
    this.migrate();
    this.sql`DELETE FROM messages WHERE id = ${id} AND session_id = ${this.session}`;
  }

  /**
   * DO 被意外打断（部署、崩溃）时，可能留下一直是 streaming 的回复。
   * 启动时把所有会话里的这种回复标成出错，免得页面上一直转圈。返回每条属于哪个会话。
   */
  closeDangling(): { session: string; message: ChatMessage }[] {
    this.migrate();
    const rows = this.sql<MessageRow>`SELECT * FROM messages WHERE status = 'streaming'`;
    const error = { code: "internal" as const, detail: "回复被打断了，可以重新生成" };
    for (const r of rows) {
      this.sql`UPDATE messages SET status = 'error', error_json = ${JSON.stringify(error)}
        WHERE id = ${r.id}`;
    }
    return rows.map((r) => ({
      session: r.session_id,
      message: { ...toMessage(r), status: "error", error },
    }));
  }

  private insert(
    role: ChatRole,
    parts: MessagePart[],
    status: ChatStatus,
    model: string | null,
  ): ChatMessage {
    this.migrate();
    const id = this.newId();
    this
      .sql`INSERT INTO messages (id, session_id, role, text, parts_json, status, model, created_at)
      VALUES (${id}, ${this.session}, ${role}, ${partsText(parts)}, ${JSON.stringify(parts)},
        ${status}, ${model}, ${this.now()})`;
    return this.get(id) as ChatMessage;
  }
}
