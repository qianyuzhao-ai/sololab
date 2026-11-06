/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { importMasterKey } from "../src/crypto/envelope.ts";
import { ProviderInputError, ProviderStore, type Sql } from "../src/providers/store.ts";

const MASTER = btoa(String.fromCharCode(...new Uint8Array(32).fill(3)));
const KEY_A = ["s", "k-aaaaaaaaaaaa1111"].join("");
const KEY_B = ["s", "k-bbbbbbbbbbbb2222"].join("");

/** 用 node:sqlite 模拟 DO 的 this.sql：模板字符串里的值变成 ? 占位符。 */
function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.reduce((q, s, i) => q + s + (i < values.length ? "?" : ""), "");
    const params = values.map((v) => (typeof v === "boolean" ? Number(v) : v));
    return db.prepare(query).all(...(params as never[]));
  }) as Sql;
  let t = 1_000;
  let n = 0;
  const store = new ProviderStore(
    sql,
    () => importMasterKey(MASTER),
    () => t++,
    () => `p${++n}`,
  );
  return { store, db };
}

describe("Provider 存取", () => {
  it("存进去的 Key 是密文，返回里只有提示", async () => {
    const { store, db } = setup();
    const view = await store.create({ kind: "deepseek", apiKey: KEY_A });

    expect(view).toMatchObject({ name: "DeepSeek", keyHint: "sk-…1111", status: "unknown" });
    expect(JSON.stringify(view)).not.toContain("aaaaaaaa");
    const raw = db.prepare("SELECT key_cipher FROM providers").get() as { key_cipher: string };
    expect(raw.key_cipher.startsWith("v1.")).toBe(true);
    expect(raw.key_cipher).not.toContain("aaaaaaaa");
    expect((await store.target(view.id))?.apiKey).toBe(KEY_A);
  });

  it("DEK 只生成一次，多个 Provider 共用", async () => {
    const { store, db } = setup();
    await store.create({ kind: "deepseek", apiKey: KEY_A });
    await store.create({ kind: "openai", apiKey: KEY_B });
    expect(db.prepare("SELECT COUNT(*) AS n FROM user_secrets").get()).toEqual({ n: 1 });
  });

  it("中转站必须有 https 地址", async () => {
    const { store } = setup();
    await expect(
      store.create({ kind: "openai_compatible", baseUrl: "http://x.example.com", apiKey: KEY_A }),
    ).rejects.toBeInstanceOf(ProviderInputError);
    const ok = await store.create({
      kind: "openai_compatible",
      baseUrl: "https://relay.example.com/v1/",
      apiKey: KEY_A,
    });
    expect(ok.baseUrl).toBe("https://relay.example.com/v1");
  });

  it("换 Key 以后，提示跟着变，之前的测试结果作废", async () => {
    const { store } = setup();
    const p = await store.create({ kind: "deepseek", apiKey: KEY_A });
    store.recordCheck(p.id, { ok: true, models: ["deepseek-chat"] });
    const updated = await store.update(p.id, { apiKey: KEY_B });
    expect(updated).toMatchObject({ keyHint: "sk-…2222", status: "unknown" });
    expect((await store.target(p.id))?.apiKey).toBe(KEY_B);
  });
});

describe("默认 Provider", () => {
  it("第一个自动默认；设别的为默认时原来的取消", async () => {
    const { store } = setup();
    const a = await store.create({ kind: "deepseek", apiKey: KEY_A });
    const b = await store.create({ kind: "openai", apiKey: KEY_B });
    expect(store.list().map((p) => p.isDefault)).toEqual([true, false]);

    await store.update(b.id, { isDefault: true });
    expect(store.get(a.id)?.isDefault).toBe(false);
    expect(store.get(b.id)?.isDefault).toBe(true);
  });

  it("删掉默认的，剩下最早加的接班", async () => {
    const { store } = setup();
    const a = await store.create({ kind: "deepseek", apiKey: KEY_A });
    const b = await store.create({ kind: "openai", apiKey: KEY_B });
    const c = await store.create({ kind: "anthropic", apiKey: KEY_B });
    await store.update(c.id, { isDefault: true });
    store.delete(c.id);
    expect(store.get(a.id)?.isDefault).toBe(true);
    expect(store.get(b.id)?.isDefault).toBe(false);
  });
});

describe("测试结果", () => {
  it("成功：更新模型列表；默认模型不在新列表里就换成第一个", async () => {
    const { store } = setup();
    const p = await store.create({ kind: "deepseek", apiKey: KEY_A, defaultModel: "old-model" });
    const v = store.recordCheck(p.id, { ok: true, models: ["deepseek-chat", "deepseek-reasoner"] });
    expect(v).toMatchObject({ status: "ok", defaultModel: "deepseek-chat", lastError: null });
  });

  it("失败：记下原因，模型列表不动", async () => {
    const { store } = setup();
    const p = await store.create({ kind: "deepseek", apiKey: KEY_A });
    store.recordCheck(p.id, { ok: true, models: ["deepseek-chat"] });
    const v = store.recordCheck(p.id, { ok: false, error: "unauthorized", detail: "401" });
    expect(v).toMatchObject({
      status: "failed",
      lastError: "unauthorized",
      models: ["deepseek-chat"],
    });
  });
});

describe("模型资料与手动覆盖", () => {
  it("刷新目录不会丢失手动模型或覆盖字段", async () => {
    const { store } = setup();
    const p = await store.create({
      kind: "openai_compatible",
      baseUrl: "https://relay.example.com/v1",
      apiKey: KEY_A,
    });
    store.recordCheck(p.id, {
      ok: true,
      models: ["remote"],
      modelDetails: [
        { id: "remote", name: "API name", contextWindow: 1000, source: "provider", checkedAt: 10 },
      ],
    });
    store.saveModel(p.id, { id: "remote", name: "My name", contextWindow: 2000 });
    store.saveModel(p.id, { id: "manual" });
    store.recordCheck(p.id, {
      ok: true,
      models: ["remote"],
      modelDetails: [
        {
          id: "remote",
          name: "New API name",
          contextWindow: 3000,
          source: "provider",
          checkedAt: 20,
        },
      ],
    });
    expect(store.get(p.id)?.models).toEqual(["manual", "remote"]);
    expect(store.get(p.id)?.modelDetails?.find((m) => m.id === "remote")).toMatchObject({
      name: "My name",
      contextWindow: 2000,
      overridden: true,
    });
  });
  it("官方资料不会把未返回的模型加入账号列表", async () => {
    const { store } = setup();
    const p = await store.create({ kind: "deepseek", apiKey: KEY_A });
    store.recordCheck(p.id, { ok: true, models: ["deepseek-flash"] });
    expect(store.get(p.id)?.models).toEqual(["deepseek-flash"]);
    expect(store.get(p.id)?.modelDetails).toHaveLength(1);
    expect(store.get(p.id)?.modelDetails?.[0]).toMatchObject({
      vision: true,
      contextWindow: 1048576,
    });
    expect(() => store.saveModel(p.id, { id: "not-returned" })).toThrow(ProviderInputError);
  });
  it("更换 Key 后清除旧的调用验证", async () => {
    const { store } = setup();
    const p = await store.create({ kind: "deepseek", apiKey: KEY_A });
    store.recordCheck(p.id, { ok: true, models: ["deepseek-flash"] });
    store.recordVerification(p.id, { model: "deepseek-flash", checkedAt: 10, text: "passed" });
    expect(store.get(p.id)?.modelChecks).toHaveLength(1);
    await store.update(p.id, { apiKey: KEY_B });
    expect(store.get(p.id)?.modelChecks).toEqual([]);
  });
});
