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

describe("修改和删除 agent", () => {
  it("改名字、颜色；没有这个 agent 返回 null", () => {
    const { store } = setup();
    const a = store.createAgent({ name: "管家", color: "purple" });
    expect(store.updateAgent(a.id, { name: " 大管家 ", color: "blue" })).toMatchObject({
      name: "大管家",
      color: "blue",
      isPrimary: true,
    });
    expect(store.updateAgent("nope", { name: "x", color: "red" })).toBeNull();
  });

  it("工作 agent 能删，连状态一起删；主 agent 不能删", () => {
    const { store } = setup();
    const main = store.createAgent({ name: "管家", color: "purple" });
    const worker = store.createAgent({ name: "研究员", color: "blue" });
    store.setActivity({ agentId: worker.id, busy: true, preview: null });
    expect(store.deleteAgent(main.id)).toBe("primary");
    expect(store.deleteAgent(worker.id)).toBe("deleted");
    expect(store.deleteAgent(worker.id)).toBe("not_found");
    expect(store.listAgents().map((a) => a.id)).toEqual([main.id]);
    expect(store.activities().map((a) => a.agentId)).toEqual([main.id]);
  });
});

describe("置顶", () => {
  it("新建的 agent 没置顶；置顶记下时间，取消后变回 null", () => {
    const { store } = setup();
    const a = store.createAgent({ name: "管家", color: "purple" });
    expect(a.pinnedAt).toBeNull();
    const pinned = store.setPinned(a.id, true);
    expect(pinned?.pinnedAt).toEqual(expect.any(Number));
    expect(store.setPinned(a.id, false)?.pinnedAt).toBeNull();
  });

  it("可以置顶好几个，按置顶的先后排；重复置顶不改时间", () => {
    const { store } = setup();
    const a = store.createAgent({ name: "管家", color: "purple" });
    const b = store.createAgent({ name: "写作助手", color: "blue" });
    const first = store.setPinned(b.id, true)?.pinnedAt as number;
    const second = store.setPinned(a.id, true)?.pinnedAt as number;
    expect(first).toBeLessThan(second);
    expect(store.setPinned(b.id, true)?.pinnedAt).toBe(first);
    expect(store.listAgents().filter((x) => x.pinnedAt !== null)).toHaveLength(2);
  });

  it("没有这个 agent 返回 null", () => {
    const { store } = setup();
    expect(store.setPinned("nope", true)).toBeNull();
  });

  it("老用户的表里没有 pinned_at 列，自动补上，原来的 agent 都是没置顶", () => {
    const { store, db } = setup();
    db.exec(
      "CREATE TABLE agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, created_at INTEGER NOT NULL)",
    );
    db.prepare("INSERT INTO agents VALUES (?, ?, ?, ?)").run("old", "老 agent", "red", 1);
    expect(store.listAgents()).toMatchObject([{ id: "old", pinnedAt: null }]);
    expect(store.setPinned("old", true)?.pinnedAt).toEqual(expect.any(Number));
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
