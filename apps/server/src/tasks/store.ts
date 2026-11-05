/**
 * 委派任务的存取和状态机，跑在 UserDO 里。SQL 执行函数从外面传进来，测试里用 node:sqlite。
 *
 * 这里只管「能不能这么改」和「改成什么」，不管通知谁：通知工作 agent、唤醒主 agent 在 UserDO 里做。
 * 调用方是谁（callerId）由 AgentDO 传，它自己的 id 是服务端根据 DO 名字拼出来的，不是模型说了算。
 */
import { ACTIVE_TASK_STATUSES, type TaskStatus, type TaskView } from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";

/** 每个用户同时最多几个没结束的任务。 */
export const MAX_ACTIVE_TASKS = 3;
/**
 * running 的任务多久一直没有进展算超时（毫秒）。
 * 「进展」是工作 agent 那边有新的输出（文字、工具调用），由它定期报上来（touch），
 * 不是任务开始到现在的总时长：长任务总共跑半小时也没关系，只要一直在动。
 */
export const TASK_TIMEOUT_MS = 10 * 60 * 1000;
/** user.snapshot 里除了进行中的，再带最近几个结束了的。 */
const RECENT_FINISHED = 20;

interface TaskRow {
  id: string;
  from_agent: string;
  to_agent: string;
  brief: string;
  expected_output: string;
  status: TaskStatus;
  result: string | null;
  question: string | null;
  error: string | null;
  created_at: number;
  updated_at: number;
  /** 最近一次有进展的时间。超时只看它。 */
  progress_at: number | null;
}

function toView(r: TaskRow): TaskView {
  return {
    id: r.id,
    fromAgentId: r.from_agent,
    toAgentId: r.to_agent,
    brief: r.brief,
    expectedOutput: r.expected_output,
    status: r.status,
    result: r.result,
    question: r.question,
    error: r.error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export type TaskResult = { ok: true; task: TaskView } | { ok: false; error: string };

const fail = (error: string): TaskResult => ({ ok: false, error });

export class TaskStore {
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
    this.sql`CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      from_agent TEXT NOT NULL,
      to_agent TEXT NOT NULL,
      brief TEXT NOT NULL,
      expected_output TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      result TEXT,
      question TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`;
    const columns = this.sql<{ name: string }>`PRAGMA table_info(tasks)`;
    if (!columns.some((c) => c.name === "progress_at")) {
      this.sql`ALTER TABLE tasks ADD COLUMN progress_at INTEGER`;
    }
    this.migrated = true;
  }

  get(id: string): TaskView | null {
    this.migrate();
    const row = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`[0];
    return row ? toView(row) : null;
  }

  /** 没结束的任务（可以只看某个执行者的）。 */
  active(toAgent?: string): TaskView[] {
    this.migrate();
    const rows = this.sql<TaskRow>`SELECT * FROM tasks ORDER BY created_at`;
    return rows
      .filter((r) => ACTIVE_TASK_STATUSES.includes(r.status))
      .filter((r) => !toAgent || r.to_agent === toAgent)
      .map(toView);
  }

  /** 给 user.snapshot：没结束的全部 + 最近结束的几个，按创建时间排。 */
  snapshot(): TaskView[] {
    this.migrate();
    const finished = this.sql<TaskRow>`SELECT * FROM tasks
      WHERE status IN ('done', 'failed', 'cancelled') ORDER BY updated_at DESC LIMIT ${RECENT_FINISHED}`;
    return [...this.active(), ...finished.map(toView)].sort((a, b) => a.createdAt - b.createdAt);
  }

  /**
   * 新建任务。拓扑约束在这里检查：发起者必须是当前的主 agent，执行者必须是别的、存在的 agent。
   * agentIds 是这个用户现有的所有 agent。
   */
  create(input: {
    fromAgentId: string;
    toAgentId: string;
    brief: string;
    expectedOutput: string;
    primaryAgentId: string | null;
    agentIds: string[];
  }): TaskResult {
    this.migrate();
    if (!input.primaryAgentId || input.fromAgentId !== input.primaryAgentId) {
      return fail("只有主 agent 能委派任务");
    }
    if (input.toAgentId === input.fromAgentId) return fail("不能把任务交给自己");
    if (!input.agentIds.includes(input.toAgentId)) return fail("没有这个工作 agent");
    if (!input.brief.trim()) return fail("任务内容不能是空的");
    if (this.active().length >= MAX_ACTIVE_TASKS) {
      return fail(`同时进行的任务最多 ${MAX_ACTIVE_TASKS} 个，等前面的做完再派`);
    }
    const id = this.newId();
    const now = this.now();
    this.sql`INSERT INTO tasks (id, from_agent, to_agent, brief, expected_output, status,
        created_at, updated_at, progress_at)
      VALUES (${id}, ${input.fromAgentId}, ${input.toAgentId}, ${input.brief.trim()},
        ${input.expectedOutput.trim()}, 'pending', ${now}, ${now}, ${now})`;
    return { ok: true, task: this.get(id) as TaskView };
  }

  /** 工作 agent 开工了：pending → running。 */
  start(id: string): TaskResult {
    return this.transition(id, { from: ["pending"], to: "running" });
  }

  /** 工作 agent 反问：running → needs_input。只有执行者能问。 */
  ask(id: string, callerId: string, question: string): TaskResult {
    return this.transition(id, {
      from: ["running"],
      to: "needs_input",
      caller: { id: callerId, field: "to_agent" },
      set: { question: question.trim() },
    });
  }

  /** 主 agent 回答或补充说明：needs_input / running → running。只有发起者能回。 */
  reply(id: string, callerId: string): TaskResult {
    return this.transition(id, {
      from: ["needs_input", "running"],
      to: "running",
      caller: { id: callerId, field: "from_agent" },
      set: { question: null },
    });
  }

  /** 工作 agent 交结果：running → done。只有执行者能交。 */
  complete(id: string, callerId: string, result: string): TaskResult {
    return this.transition(id, {
      from: ["running"],
      to: "done",
      caller: { id: callerId, field: "to_agent" },
      set: { result: result.trim(), question: null },
    });
  }

  /** 失败（工作 agent 出错、超时、被打断）。callerId 不传表示系统判定的（超时）。 */
  fail(id: string, error: string, callerId?: string): TaskResult {
    return this.transition(id, {
      from: ACTIVE_TASK_STATUSES,
      to: "failed",
      caller: callerId ? { id: callerId, field: "to_agent" } : undefined,
      set: { error },
    });
  }

  /** 主 agent 取消：没结束的 → cancelled。只有发起者能取消。 */
  cancel(id: string, callerId: string): TaskResult {
    return this.transition(id, {
      from: ACTIVE_TASK_STATUSES,
      to: "cancelled",
      caller: { id: callerId, field: "from_agent" },
    });
  }

  /**
   * 工作 agent 报进展：只更新「最近有进展的时间」，不改状态、不算一次变化（不推给客户端）。
   * 只有执行者能报，只对 running 的任务有效。
   */
  touch(id: string, callerId: string): boolean {
    this.migrate();
    const row = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`[0];
    if (!row || row.to_agent !== callerId || row.status !== "running") return false;
    this.sql`UPDATE tasks SET progress_at = ${this.now()} WHERE id = ${id}`;
    return true;
  }

  /** running 并且超过 TASK_TIMEOUT_MS 一直没有进展的。 */
  timedOut(): TaskView[] {
    this.migrate();
    const deadline = this.now() - TASK_TIMEOUT_MS;
    return this.sql<TaskRow>`SELECT * FROM tasks WHERE status = 'running'
        AND COALESCE(progress_at, updated_at) <= ${deadline}`.map(toView);
  }

  private transition(
    id: string,
    rule: {
      from: readonly TaskStatus[];
      to: TaskStatus;
      caller?: { id: string; field: "from_agent" | "to_agent" };
      set?: { result?: string; question?: string | null; error?: string };
    },
  ): TaskResult {
    this.migrate();
    const row = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`[0];
    if (!row) return fail("没有这个任务");
    if (rule.caller && row[rule.caller.field] !== rule.caller.id) {
      return fail("这个任务不归你管");
    }
    if (!rule.from.includes(row.status)) {
      return fail(`任务现在是「${row.status}」，不能这么改`);
    }
    const set = rule.set ?? {};
    this.sql`UPDATE tasks SET status = ${rule.to},
      result = ${set.result !== undefined ? set.result : row.result},
      question = ${set.question !== undefined ? set.question : row.question},
      error = ${set.error !== undefined ? set.error : row.error},
      updated_at = ${this.now()}, progress_at = ${this.now()}
      WHERE id = ${id}`;
    return { ok: true, task: this.get(id) as TaskView };
  }
}
