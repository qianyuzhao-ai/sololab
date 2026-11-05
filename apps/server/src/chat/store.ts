/**
 * 对话消息的存取，跑在 AgentDO 里。SQL 执行函数从外面传进来，测试里用 node:sqlite。
 *
 * P0 每个 agent 只有一个对话，所以没有 sessions 表；做多会话时再加。
 * seq 用 SQLite 的自增主键，在这个 agent 里一直往上加，断线重连时靠它补缺的消息。
 */
import type { ChatError, ChatMessage, ChatRole, ChatStatus } from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";

interface MessageRow {
  seq: number;
  id: string;
  role: ChatRole;
  text: string;
  status: ChatStatus;
  error_json: string | null;
  model: string | null;
  usage_json: string | null;
  created_at: number;
}

function toMessage(r: MessageRow): ChatMessage {
  return {
    id: r.id,
    seq: r.seq,
    role: r.role,
    text: r.text,
    status: r.status,
    error: r.error_json ? (JSON.parse(r.error_json) as ChatError) : null,
    model: r.model,
    createdAt: r.created_at,
  };
}

export class ChatStore {
  private migrated = false;
  private readonly sql: Sql;
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(
    sql: Sql,
    now: () => number = Date.now,
    newId: () => string = () => crypto.randomUUID(),
  ) {
    this.sql = sql;
    this.now = now;
    this.newId = newId;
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
    this.migrated = true;
  }

  get(id: string): ChatMessage | null {
    this.migrate();
    const row = this.sql<MessageRow>`SELECT * FROM messages WHERE id = ${id}`[0];
    return row ? toMessage(row) : null;
  }

  /** seq 大于 afterSeq 的消息，最多 limit 条（从最新往回数），按 seq 从小到大返回。 */
  after(afterSeq: number, limit = 200): ChatMessage[] {
    this.migrate();
    return this.sql<MessageRow>`SELECT * FROM (
        SELECT * FROM messages WHERE seq > ${afterSeq} ORDER BY seq DESC LIMIT ${limit}
      ) ORDER BY seq`.map(toMessage);
  }

  /** 最近 limit 条消息，给模型当上下文。 */
  recent(limit: number): ChatMessage[] {
    return this.after(0, limit);
  }

  last(): ChatMessage | null {
    this.migrate();
    const row = this.sql<MessageRow>`SELECT * FROM messages ORDER BY seq DESC LIMIT 1`[0];
    return row ? toMessage(row) : null;
  }

  /** 最近一条有文字的消息（侧栏预览用）。 */
  lastWithText(): ChatMessage | null {
    this.migrate();
    const row = this
      .sql<MessageRow>`SELECT * FROM messages WHERE text != '' ORDER BY seq DESC LIMIT 1`[0];
    return row ? toMessage(row) : null;
  }

  addUser(text: string): ChatMessage {
    return this.insert("user", text, "done", null);
  }

  /** 新建一条「正在生成」的回复。 */
  startAssistant(model: string | null): ChatMessage {
    return this.insert("assistant", "", "streaming", model);
  }

  /** 生成过程中把已经生成的文字落库，中途刷新也能看到进度。 */
  saveProgress(id: string, text: string): void {
    this.migrate();
    this.sql`UPDATE messages SET text = ${text} WHERE id = ${id} AND status = 'streaming'`;
  }

  finish(
    id: string,
    result: {
      text: string;
      status: Exclude<ChatStatus, "streaming">;
      error: ChatError | null;
      usage?: unknown;
    },
  ): ChatMessage | null {
    this.migrate();
    this.sql`UPDATE messages SET text = ${result.text}, status = ${result.status},
      error_json = ${result.error ? JSON.stringify(result.error) : null},
      usage_json = ${result.usage === undefined ? null : JSON.stringify(result.usage)}
      WHERE id = ${id}`;
    return this.get(id);
  }

  /** 删掉一条消息（重新生成时删掉旧回复）。 */
  delete(id: string): void {
    this.migrate();
    this.sql`DELETE FROM messages WHERE id = ${id}`;
  }

  /**
   * DO 被意外打断（部署、崩溃）时，可能留下一直是 streaming 的回复。
   * 启动时把它们标成出错，免得页面上一直转圈。
   */
  closeDangling(): ChatMessage[] {
    this.migrate();
    const rows = this.sql<MessageRow>`SELECT * FROM messages WHERE status = 'streaming'`;
    for (const r of rows) {
      this.finish(r.id, {
        text: r.text,
        status: "error",
        error: { code: "internal", detail: "回复被打断了，可以重新生成" },
      });
    }
    return rows.map((r) => this.get(r.id) as ChatMessage);
  }

  private insert(
    role: ChatRole,
    text: string,
    status: ChatStatus,
    model: string | null,
  ): ChatMessage {
    this.migrate();
    const id = this.newId();
    this.sql`INSERT INTO messages (id, role, text, status, model, created_at)
      VALUES (${id}, ${role}, ${text}, ${status}, ${model}, ${this.now()})`;
    return this.get(id) as ChatMessage;
  }
}
