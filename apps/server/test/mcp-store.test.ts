import { DatabaseSync } from "node:sqlite";
import type { CreateMcpRequest } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { encryptSecret, importMasterKey } from "../src/crypto/envelope.ts";
import { MAX_MCP_CONNECTIONS, McpStore } from "../src/mcp/store.ts";
import type { Sql } from "../src/providers/store.ts";

const token = "mcp-test-secret-12345678";
const input: CreateMcpRequest = {
  name: "资料库",
  url: "https://mcp.example.com/mcp",
  transport: "http",
  enabled: true,
  auth: { type: "bearer", token },
};
function sqlOf(db: DatabaseSync): Sql {
  return ((s: TemplateStringsArray, ...v: unknown[]) =>
    db
      .prepare(s.reduce((q, p, i) => q + p + (i < v.length ? "?" : ""), ""))
      .all(...(v as never[]))) as Sql;
}
async function setup(db = new DatabaseSync(":memory:")) {
  const key = await importMasterKey(btoa("x".repeat(32)));
  return { db, key, store: new McpStore(sqlOf(db), async () => key) };
}

describe("MCP 连接（归整个应用）", () => {
  it("只落密文，对外只显示末尾提示", async () => {
    const { db, store } = await setup();
    const saved = await store.create(input);
    const rows = db.prepare("SELECT * FROM mcp_connections").all();
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(JSON.stringify(saved)).not.toContain(token);
    expect(saved.credentialHint).toBe("…5678");
    expect((await store.target(saved.id))?.auth).toEqual(input.auth);
  });
  it("未填写凭证保留旧 Token，改地址必须明确给新凭证", async () => {
    const { store } = await setup();
    const saved = await store.create(input);
    const { auth, ...fields } = input;
    await store.update(saved.id, { ...fields, name: "改名" });
    expect((await store.target(saved.id))?.auth).toEqual(auth);
    await expect(
      store.update(saved.id, { ...fields, url: "https://other.example.com/mcp" }),
    ).rejects.toThrow("重新填写");
    await store.update(saved.id, {
      ...fields,
      url: "https://other.example.com/mcp",
      auth: { type: "none" },
    });
    expect((await store.target(saved.id))?.auth.type).toBe("none");
  });
  it("停用会增加版本，过时的测试结果不能覆盖新配置", async () => {
    const { store } = await setup();
    const saved = await store.create(input);
    const off = store.toggle(saved.id, false);
    expect(off?.version).toBe(2);
    store.recordCheck(saved.id, 1, { tools: [{ name: "old", description: "" }], error: null });
    expect(store.get(saved.id)?.status).toBe("untested");
    expect(store.get(saved.id)?.enabled).toBe(false);
  });
  it("自定义请求头也加密，删除后不能解析凭证", async () => {
    const { store, db } = await setup();
    const saved = await store.create({
      ...input,
      auth: { type: "headers", headers: [{ name: "X-API-Key", value: token }] },
    });
    expect(saved.credentialHint).toBe("X-API-Key");
    expect(JSON.stringify(db.prepare("SELECT * FROM mcp_connections").all())).not.toContain(token);
    expect(store.remove(saved.id).removed).toBe(true);
    expect(await store.target(saved.id)).toBeNull();
  });
  it(`整个应用最多 ${MAX_MCP_CONNECTIONS} 个连接`, async () => {
    const { store } = await setup();
    for (let i = 0; i < MAX_MCP_CONNECTIONS; i++) await store.create(input);
    await expect(store.create(input)).rejects.toThrow(`最多添加 ${MAX_MCP_CONNECTIONS}`);
  });
});

describe("agent 的使用权限", () => {
  it("默认谁都不能用；勾上的才有，整份替换", async () => {
    const { store } = await setup();
    const a = await store.create(input);
    const b = await store.create({ ...input, name: "第二个" });
    expect(a.agentIds).toEqual([]);
    expect(store.usableFor("w1")).toEqual([]);
    store.setGrants("w1", [a.id, b.id]);
    expect(store.mcpIdsFor("w1")).toEqual([a.id, b.id]);
    expect(store.get(a.id)?.agentIds).toEqual(["w1"]);
    store.setGrants("w1", [b.id]);
    expect(store.mcpIdsFor("w1")).toEqual([b.id]);
    expect(store.get(a.id)?.agentIds).toEqual([]);
    // 别的 agent 不受影响
    expect(store.mcpIdsFor("w2")).toEqual([]);
  });
  it("两个开关都开着才能用：连接停用了，有权限也不给", async () => {
    const { store } = await setup();
    const a = await store.create(input);
    store.setGrants("w1", [a.id]);
    expect(store.usableFor("w1").map((c) => c.id)).toEqual([a.id]);
    store.toggle(a.id, false);
    expect(store.usableFor("w1")).toEqual([]);
    // 权限还在，重新启用就恢复
    expect(store.mcpIdsFor("w1")).toEqual([a.id]);
  });
  it("删连接：所有 agent 的权限一起删，并告诉调用方影响了几个；删 agent：只删它的权限", async () => {
    const { db, store } = await setup();
    const a = await store.create(input);
    const b = await store.create({ ...input, name: "第二个" });
    store.setGrants("w1", [a.id, b.id]);
    store.setGrants("w2", [a.id]);
    expect(store.remove(a.id)).toEqual({ removed: true, agentCount: 2 });
    expect(store.mcpIdsFor("w1")).toEqual([b.id]);
    expect(store.mcpIdsFor("w2")).toEqual([]);
    store.removeAgent("w1");
    expect(store.get(b.id)?.agentIds).toEqual([]);
    expect(store.list().map((c) => c.id)).toEqual([b.id]);
    expect(db.prepare("SELECT count(*) AS n FROM capability_grants").get()).toEqual({ n: 0 });
  });
  it("保存 agent 前能挑出不认识的连接 id", async () => {
    const { store } = await setup();
    const a = await store.create(input);
    expect(store.unknownIds([a.id, "ghost"])).toEqual(["ghost"]);
  });
});

describe("从第一版（每个 agent 各配各的）迁移", () => {
  it("连接搬进新表，原来那个 agent 自动有权限，旧表删掉；再跑一次什么都不变", async () => {
    const db = new DatabaseSync(":memory:");
    const key = await importMasterKey(btoa("x".repeat(32)));
    const cipher = await encryptSecret(key, JSON.stringify(input.auth));
    db.exec(`CREATE TABLE mcp_creds(id TEXT PRIMARY KEY,agent_id TEXT NOT NULL,name TEXT NOT NULL,url TEXT NOT NULL,
      transport TEXT NOT NULL,enabled INTEGER NOT NULL,auth_type TEXT NOT NULL,auth_cipher TEXT NOT NULL,hint TEXT NOT NULL,
      version INTEGER NOT NULL,status TEXT NOT NULL,tools_json TEXT NOT NULL DEFAULT '[]',error TEXT,checked_at INTEGER)`);
    db.prepare(
      `INSERT INTO mcp_creds VALUES ('m1','w1','资料库','https://mcp.example.com/mcp','http',1,'bearer',?,'…5678',3,'ready','[{"name":"search","description":""}]',NULL,5)`,
    ).run(cipher);
    const store = new McpStore(sqlOf(db), async () => key);
    expect(store.list()).toMatchObject([
      { id: "m1", agentIds: ["w1"], version: 3, status: "ready", tools: [{ name: "search" }] },
    ]);
    expect((await store.target("m1"))?.auth).toEqual(input.auth);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mcp_creds'")
      .all();
    expect(tables).toEqual([]);
    const again = new McpStore(sqlOf(db), async () => key);
    expect(again.list()).toHaveLength(1);
    expect(again.mcpIdsFor("w1")).toEqual(["m1"]);
  });
});
