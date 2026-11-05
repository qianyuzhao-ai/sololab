/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Sql } from "../src/providers/store.ts";
import { MAX_ACTIVE_TASKS, TASK_TIMEOUT_MS, TaskStore } from "../src/tasks/store.ts";

function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.reduce((q, s, i) => q + s + (i < values.length ? "?" : ""), "");
    return db.prepare(query).all(...(values as never[]));
  }) as Sql;
  const clock = { t: 1_000 };
  let n = 0;
  const store = new TaskStore(
    sql,
    () => clock.t,
    () => `t${++n}`,
  );
  return { store, clock };
}

const base = {
  fromAgentId: "main",
  toAgentId: "w1",
  brief: "查一下 DO 的计费",
  expectedOutput: "要点列表",
  primaryAgentId: "main",
  agentIds: ["main", "w1", "w2"],
};

function created(store: TaskStore, over: Partial<typeof base> = {}) {
  const r = store.create({ ...base, ...over });
  if (!r.ok) throw new Error(r.error);
  return r.task;
}

describe("新建任务：拓扑约束", () => {
  it("主 agent 交给存在的工作 agent → pending", () => {
    const { store } = setup();
    expect(created(store)).toMatchObject({
      status: "pending",
      fromAgentId: "main",
      toAgentId: "w1",
    });
  });

  it("不是主 agent、交给自己、不存在的 agent、空任务 → 拒绝", () => {
    const { store } = setup();
    expect(store.create({ ...base, fromAgentId: "w2" }).ok).toBe(false);
    expect(store.create({ ...base, toAgentId: "main" }).ok).toBe(false);
    expect(store.create({ ...base, toAgentId: "ghost" }).ok).toBe(false);
    expect(store.create({ ...base, brief: "  " }).ok).toBe(false);
    expect(store.create({ ...base, primaryAgentId: null }).ok).toBe(false);
  });

  it(`同时最多 ${MAX_ACTIVE_TASKS} 个没结束的；结束一个就能再派`, () => {
    const { store } = setup();
    const tasks = Array.from({ length: MAX_ACTIVE_TASKS }, () => created(store));
    const extra = store.create(base);
    expect(extra.ok).toBe(false);
    store.cancel(tasks[0]?.id as string, "main");
    expect(store.create(base).ok).toBe(true);
  });
});

describe("状态机", () => {
  it("开工 → 反问 → 回答 → 完成", () => {
    const { store } = setup();
    const t = created(store);
    expect(store.start(t.id)).toMatchObject({ ok: true, task: { status: "running" } });
    expect(store.ask(t.id, "w1", "按哪个地区？")).toMatchObject({
      task: { status: "needs_input", question: "按哪个地区？" },
    });
    expect(store.reply(t.id, "main")).toMatchObject({
      task: { status: "running", question: null },
    });
    expect(store.complete(t.id, "w1", " 结果 ")).toMatchObject({
      task: { status: "done", result: "结果" },
    });
  });

  it("调用方不对就拒绝：执行者才能问和交，发起者才能回和取消", () => {
    const { store } = setup();
    const t = created(store);
    store.start(t.id);
    expect(store.ask(t.id, "main", "?").ok).toBe(false);
    expect(store.complete(t.id, "w2", "x").ok).toBe(false);
    expect(store.reply(t.id, "w1").ok).toBe(false);
    expect(store.reply(t.id, "main").ok).toBe(true); // running 时主 agent 补充说明也行
    expect(store.cancel(t.id, "w1").ok).toBe(false);
    expect(store.cancel(t.id, "main")).toMatchObject({ task: { status: "cancelled" } });
  });

  it("结束了的不能再改", () => {
    const { store } = setup();
    const t = created(store);
    store.start(t.id);
    store.complete(t.id, "w1", "好了");
    expect(store.fail(t.id, "x").ok).toBe(false);
    expect(store.cancel(t.id, "main").ok).toBe(false);
    expect(store.complete(t.id, "w1", "再交一次").ok).toBe(false);
    expect(store.get(t.id)?.result).toBe("好了");
  });

  it("没开工不能交结果", () => {
    const { store } = setup();
    const t = created(store);
    expect(store.complete(t.id, "w1", "x").ok).toBe(false);
  });
});

describe("超时和快照", () => {
  it("running 一直没进展超过时限才算超时；needs_input 不算", () => {
    const { store, clock } = setup();
    const a = created(store);
    const b = created(store);
    store.start(a.id);
    store.start(b.id);
    store.ask(b.id, "w1", "?");
    clock.t += TASK_TIMEOUT_MS - 1;
    expect(store.timedOut()).toEqual([]);
    clock.t += 1;
    expect(store.timedOut().map((t) => t.id)).toEqual([a.id]);
  });

  it("一直有进展就不算超时，不管总共跑了多久", () => {
    const { store, clock } = setup();
    const t = created(store);
    store.start(t.id);
    for (let i = 0; i < 5; i++) {
      clock.t += TASK_TIMEOUT_MS - 1000;
      expect(store.touch(t.id, "w1")).toBe(true);
    }
    expect(store.timedOut()).toEqual([]);
    clock.t += TASK_TIMEOUT_MS;
    expect(store.timedOut().map((x) => x.id)).toEqual([t.id]);
  });

  it("报进展：只有执行者、只对 running 有效", () => {
    const { store } = setup();
    const t = created(store);
    expect(store.touch(t.id, "w1")).toBe(false);
    store.start(t.id);
    expect(store.touch(t.id, "w2")).toBe(false);
    expect(store.touch(t.id, "w1")).toBe(true);
  });

  it("快照：没结束的 + 结束了的；某个 agent 的进行中任务", () => {
    const { store, clock } = setup();
    const a = created(store);
    clock.t += 1;
    const b = created(store, { toAgentId: "w2" });
    store.cancel(a.id, "main");
    expect(store.snapshot().map((t) => t.id)).toEqual([a.id, b.id]);
    expect(store.active("w2").map((t) => t.id)).toEqual([b.id]);
    expect(store.active("w1")).toEqual([]);
  });
});
