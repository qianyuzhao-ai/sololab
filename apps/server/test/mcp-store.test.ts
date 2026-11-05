import { DatabaseSync } from "node:sqlite";
import type { CreateMcpRequest } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { importMasterKey } from "../src/crypto/envelope.ts";
import { McpStore } from "../src/mcp/store.ts";
import type { Sql } from "../src/providers/store.ts";

const token = "mcp-test-secret-12345678";
const input: CreateMcpRequest = {
  name: "资料库",
  url: "https://mcp.example.com/mcp",
  transport: "http",
  enabled: true,
  auth: { type: "bearer", token },
};
async function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((s: TemplateStringsArray, ...v: unknown[]) =>
    db
      .prepare(s.reduce((q, p, i) => q + p + (i < v.length ? "?" : ""), ""))
      .all(...(v as never[]))) as Sql;
  const key = await importMasterKey(btoa("x".repeat(32)));
  return { db, store: new McpStore(sql, async () => key) };
}
describe("MCP 凭证存储", () => {
  it("只落密文，对外只显示末尾提示", async () => {
    const { db, store } = await setup();
    const saved = await store.create("a", input);
    const rows = db.prepare("SELECT * FROM mcp_creds").all();
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(JSON.stringify(saved)).not.toContain(token);
    expect(saved.credentialHint).toBe("…5678");
    expect((await store.target("a", saved.id))?.auth).toEqual(input.auth);
  });
  it("连接按 Agent 隔离，其他 Agent 不能读改删", async () => {
    const { store } = await setup();
    const saved = await store.create("a", input);
    expect(store.list("b")).toEqual([]);
    expect(await store.target("b", saved.id)).toBeNull();
    expect(await store.update("b", saved.id, input)).toBeNull();
    expect(store.remove("b", saved.id)).toBe(false);
  });
  it("未填写凭证保留旧 Token，改地址必须明确给新凭证", async () => {
    const { store } = await setup();
    const saved = await store.create("a", input);
    const { auth, ...fields } = input;
    await store.update("a", saved.id, { ...fields, name: "改名" });
    expect((await store.target("a", saved.id))?.auth).toEqual(auth);
    await expect(
      store.update("a", saved.id, { ...fields, url: "https://other.example.com/mcp" }),
    ).rejects.toThrow("重新填写");
    await store.update("a", saved.id, {
      ...fields,
      url: "https://other.example.com/mcp",
      auth: { type: "none" },
    });
    expect((await store.target("a", saved.id))?.auth.type).toBe("none");
  });
  it("停用会增加版本，过时的测试结果不能覆盖新配置", async () => {
    const { store } = await setup();
    const saved = await store.create("a", input);
    const off = store.toggle("a", saved.id, false);
    expect(off?.version).toBe(2);
    store.recordCheck("a", saved.id, 1, { tools: [{ name: "old", description: "" }], error: null });
    expect(store.get("a", saved.id)?.status).toBe("untested");
    expect(store.get("a", saved.id)?.enabled).toBe(false);
  });
  it("自定义请求头也加密，删除后不能解析凭证", async () => {
    const { store, db } = await setup();
    const saved = await store.create("a", {
      ...input,
      auth: { type: "headers", headers: [{ name: "X-API-Key", value: token }] },
    });
    expect(saved.credentialHint).toBe("X-API-Key");
    expect(JSON.stringify(db.prepare("SELECT * FROM mcp_creds").all())).not.toContain(token);
    expect(store.remove("a", saved.id)).toBe(true);
    expect(await store.target("a", saved.id)).toBeNull();
  });
  it("限制每个 Agent 最多五个连接", async () => {
    const { store } = await setup();
    for (let i = 0; i < 5; i++) await store.create("a", input);
    await expect(store.create("a", input)).rejects.toThrow("最多添加 5");
  });
});
