/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { AccountStore } from "../src/agents/account-store.ts";
import type { Sql } from "../src/providers/store.ts";

function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.reduce((q, s, i) => q + s + (i < values.length ? "?" : ""), "");
    return db.prepare(query).all(...(values as never[]));
  }) as Sql;
  let t = 1_000;
  let n = 0;
  return {
    store: new AccountStore(
      sql,
      () => t++,
      () => `a${++n}`,
    ),
    db,
  };
}

describe("关于你", () => {
  it("新用户是空的，存进去读得回来", () => {
    const { store } = setup();
    expect(store.profile()).toEqual({ name: "", background: "", preferences: "" });
    store.setProfile({ name: "QianYu", background: "独立开发者", preferences: "" });
    expect(store.profile().name).toBe("QianYu");
  });

  it("库里的 JSON 缺字段，也补成完整的，不报错", () => {
    const { store, db } = setup();
    store.profile();
    db.prepare("UPDATE user_settings SET default_profile = ?").run('{"name":"Q"}');
    expect(store.profile()).toEqual({ name: "Q", background: "", preferences: "" });
  });
});

describe("agent 目录和主 agent", () => {
  it("第一个 agent 自动成为主 agent，第二个不是", () => {
    const { store } = setup();
    const first = store.createAgent({ name: "管家", color: "purple" });
    const second = store.createAgent({ name: "写作助手", color: "blue" });
    expect(first.isPrimary).toBe(true);
    expect(second.isPrimary).toBe(false);
    expect(store.primaryAgentId()).toBe(first.id);
    expect(store.listAgents().map((a) => a.name)).toEqual(["管家", "写作助手"]);
  });

  it("agent 表里不存「是不是主 agent」，只看指针", () => {
    const { store, db } = setup();
    store.createAgent({ name: "管家", color: "purple" });
    const columns = db.prepare("SELECT name FROM pragma_table_info('agents')").all() as {
      name: string;
    }[];
    expect(columns.map((c) => c.name)).not.toContain("is_primary");
  });
});

describe("引导状态", () => {
  it("按数据算：有主 agent 就算做完，「关于你」可以没填", () => {
    const { store } = setup();
    expect(store.onboarding(false)).toEqual({
      hasProvider: false,
      hasProfile: false,
      primaryAgentId: null,
    });

    store.setProfile({ name: "", background: "", preferences: "简短" });
    expect(store.onboarding(true).hasProfile).toBe(true);

    const agent = store.createAgent({ name: "管家", color: "purple" });
    expect(store.onboarding(true).primaryAgentId).toBe(agent.id);
  });
});

describe("agent 状态（侧栏用）", () => {
  it("没聊过是空闲、没预览；记下以后能读回来", () => {
    const { store } = setup();
    const a = store.createAgent({ name: "管家", color: "purple" });
    expect(store.activities()).toEqual([{ agentId: a.id, busy: false, preview: null }]);

    const preview = { role: "user" as const, text: "你好", at: 1 };
    store.setActivity({ agentId: a.id, busy: true, preview });
    expect(store.activities()[0]).toEqual({ agentId: a.id, busy: true, preview });
  });

  it("新状态不带预览时，保留原来的预览", () => {
    const { store } = setup();
    const a = store.createAgent({ name: "管家", color: "purple" });
    const preview = { role: "assistant" as const, text: "好的", at: 2 };
    store.setActivity({ agentId: a.id, busy: true, preview });
    store.setActivity({ agentId: a.id, busy: false, preview: null });
    expect(store.activities()[0]).toEqual({ agentId: a.id, busy: false, preview });
  });
});
