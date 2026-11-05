import { describe, expect, it } from "vitest";
import { applyActivityEvent, queryKeysFor } from "../src/lib/user-events.ts";

const preview = { role: "user" as const, text: "你好", at: 1 };

describe("agent 状态", () => {
  it("snapshot 整个换掉", () => {
    const map = applyActivityEvent(
      { old: { agentId: "old", busy: true, preview: null } },
      { type: "user.snapshot", agents: [{ agentId: "a", busy: false, preview }] },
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
    expect(queryKeysFor("agents")).toEqual([["agents"], ["agent"]]);
    expect(queryKeysFor("providers")).toEqual([["providers"]]);
  });
});
