import type { TaskView } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import {
  applyActivityEvent,
  applyTaskEvent,
  hasActiveTask,
  queryKeysFor,
} from "../src/lib/user-events.ts";

const preview = { role: "user" as const, text: "你好", at: 1 };

describe("agent 状态", () => {
  it("snapshot 整个换掉", () => {
    const map = applyActivityEvent(
      { old: { agentId: "old", busy: true, preview: null } },
      { type: "user.snapshot", agents: [{ agentId: "a", busy: false, preview }], tasks: [] },
    );
    expect(Object.keys(map)).toEqual(["a"]);
  });

  it("activity 只改那一个；没带预览就沿用之前的", () => {
    let map = applyActivityEvent(
      {},
      { type: "user.activity", activity: { agentId: "a", busy: true, preview } },
    );
    map = applyActivityEvent(map, {
      type: "user.activity",
      activity: { agentId: "a", busy: false, preview: null },
    });
    expect(map.a).toEqual({ agentId: "a", busy: false, preview });
  });

  it("changed 不改状态", () => {
    const map = { a: { agentId: "a", busy: false, preview: null } };
    expect(applyActivityEvent(map, { type: "user.changed", topic: "providers" })).toBe(map);
  });
});

describe("数据变了要刷新哪些", () => {
  it("agent 变了：列表和详情都刷新", () => {
    expect(queryKeysFor("agents")).toEqual([["agents"], ["agent"], ["skills"]]);
    expect(queryKeysFor("providers")).toEqual([["providers"]]);
  });
});

const task = (over: Partial<TaskView>): TaskView => ({
  id: "t1",
  fromAgentId: "main",
  toAgentId: "w1",
  brief: "查资料",
  expectedOutput: "",
  status: "running",
  result: null,
  question: null,
  error: null,
  createdAt: 0,
  updatedAt: 1,
  ...over,
});

describe("委派任务", () => {
  it("snapshot 整个换掉；user.task 更新一个；旧的不覆盖新的", () => {
    let map = applyTaskEvent({}, { type: "user.snapshot", agents: [], tasks: [task({})] });
    map = applyTaskEvent(map, { type: "user.task", task: task({ status: "done", updatedAt: 5 }) });
    expect(map.t1?.status).toBe("done");
    map = applyTaskEvent(map, {
      type: "user.task",
      task: task({ status: "running", updatedAt: 3 }),
    });
    expect(map.t1?.status).toBe("done");
  });

  it("某个 agent 有没有没做完的任务", () => {
    const map = { t1: task({}), t2: task({ id: "t2", toAgentId: "w2", status: "done" }) };
    expect(hasActiveTask(map, "w1")).toBe(true);
    expect(hasActiveTask(map, "w2")).toBe(false);
  });
});
