/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import type { AgentBudget, ModelPrice } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import type { Sql } from "../src/providers/store.ts";
import { budgetReason } from "../src/usage/budget.ts";
import { createUsageMeter } from "../src/usage/meter.ts";
import { estimateTokens, fillEstimate, usageMetrics } from "../src/usage/metrics.ts";
import { UsageOutbox } from "../src/usage/outbox.ts";
import { UsageStore } from "../src/usage/store.ts";

function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((s: TemplateStringsArray, ...v: unknown[]) =>
    db
      .prepare(s.reduce((q, p, i) => q + p + (i < v.length ? "?" : ""), ""))
      .all(...(v as never[]))) as Sql;
  const store = new UsageStore(sql, (body) => body());
  const outbox = new UsageOutbox(sql);
  return { db, sql, store, outbox };
}

const price: ModelPrice = {
  model: "m",
  currency: "USD",
  input: 1,
  output: 2,
  cacheRead: 0.1,
  cacheWrite: null,
  source: "manual",
  checkedAt: "2026-11-05",
  note: "",
};

/** 月度 token 上限 100 万、金额上限 10 美元。 */
const budget: AgentBudget = {
  task: { tokens: null, amount: null, currency: "USD" },
  month: { tokens: 1_000_000, amount: 10, currency: "USD" },
};

function meterFor(env: ReturnType<typeof setup>, messageId = "msg") {
  return createUsageMeter({
    agentId: "a",
    providerId: "p",
    model: "m",
    taskId: null,
    messageId,
    outbox: env.outbox,
    permit: async () => ({ allowed: true, agentName: "A", providerName: "P", price }),
    report: async (r) => env.store.record(r),
    check: async () => null,
  });
}

describe("按字数估算 token", () => {
  it("UTF-8 字节数 ÷ 3 向上取整：中文一个字约 1 个，英文 3 个字母约 1 个", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("你好")).toBe(2);
    expect(estimateTokens("abcd")).toBe(2);
  });

  it("厂商给了的照用；只补缺的，缓存按 0，标上 estimated", () => {
    const full = usageMetrics({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });
    expect(fillEstimate(full, { inputTokens: 99, outputTokens: 99 })).toBe(full);
    expect(
      fillEstimate(usageMetrics({ inputTokens: 10 }), { inputTokens: 99, outputTokens: 7 }),
    ).toEqual({
      inputTokens: 10,
      outputTokens: 7,
      totalTokens: 17,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: null,
      estimated: true,
    });
  });
});

describe("厂商没返回用量时", () => {
  it("回复被停止（这一步没结束就收尾）：按发出去和已收到的字数记账，预算不会被锁死", async () => {
    const env = setup();
    const meter = meterFor(env);
    const prompt = "系".repeat(300); // 估算 300 个输入 token
    expect(await meter.beforeStep(0, prompt)).toBeNull();
    meter.observeOutput("回".repeat(30)); // 已收到 30 个字
    expect(await meter.finish()).toBeNull();

    const spent = env.store.spent("a");
    expect(spent).toMatchObject({ tokens: 330, missingUsage: 0, unpriced: 0 });
    // 输入 300 × $1/M + 输出 30 × $2/M，缓存按 0（全按输入原价）
    expect(spent.amounts).toEqual([{ currency: "USD", nanos: 300 * 1000 + 30 * 2000 }]);
    // 以前这里会返回「无法核对已启用的 token 预算」，一直拦到月底
    expect(budgetReason(budget, spent, null, price)).toBeNull();
    const day = env.store.query({ from: "2000-01-01", to: "2100-01-01" }).rows;
    expect(day[0]).toMatchObject({ calls: 1, estimated: 1, missingUsage: 0 });
  });

  it("调用正常结束但厂商没给用量（有的中转站）：同样估算", async () => {
    const env = setup();
    const meter = meterFor(env);
    await meter.beforeStep(0, "abc".repeat(10));
    meter.observeOutput("abcdef");
    expect(await meter.afterStep(0, undefined)).toBeNull();
    expect(env.store.spent("a")).toMatchObject({ tokens: 12, missingUsage: 0 });
  });

  it("厂商给了用量：照用，不算估算", async () => {
    const env = setup();
    const meter = meterFor(env);
    await meter.beforeStep(0, "x".repeat(3000));
    meter.observeOutput("y".repeat(3000));
    await meter.afterStep(0, { inputTokens: 40, outputTokens: 2, totalTokens: 42 });
    expect(env.store.spent("a").tokens).toBe(42);
    expect(env.store.query({ from: "2000-01-01", to: "2100-01-01" }).rows[0]?.estimated).toBe(0);
  });

  it("DO 中途重启：恢复出来的记录带着调用前留下的输入估算", async () => {
    const env = setup();
    const meter = meterFor(env);
    await meter.beforeStep(0, "系".repeat(90));
    // 这里 DO 被打断，没有 afterStep / finish；重启后：
    env.outbox.recover();
    await env.outbox.flush(async (r) => env.store.record(r));
    expect(env.store.spent("a")).toMatchObject({ tokens: 90, missingUsage: 0 });
  });

  it("老的 usage_daily 表没有 estimated 列：启动时补上", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE usage_daily (
      day TEXT NOT NULL, agent_id TEXT NOT NULL, agent_name TEXT NOT NULL,
      provider_id TEXT NOT NULL, provider_name TEXT NOT NULL, model TEXT NOT NULL, currency TEXT NOT NULL,
      input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL, total_tokens INTEGER NOT NULL,
      cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, reasoning INTEGER NOT NULL,
      calls INTEGER NOT NULL, missing_usage INTEGER NOT NULL, missing_details INTEGER NOT NULL,
      unpriced INTEGER NOT NULL, cost_nanos INTEGER NOT NULL,
      PRIMARY KEY(day,agent_id,provider_id,model,currency))`);
    const sql = ((s: TemplateStringsArray, ...v: unknown[]) =>
      db
        .prepare(s.reduce((q, p, i) => q + p + (i < v.length ? "?" : ""), ""))
        .all(...(v as never[]))) as Sql;
    new UsageStore(sql, (body) => body());
    const cols = db.prepare("PRAGMA table_info(usage_daily)").all() as { name: string }[];
    expect(cols.some((c) => c.name === "estimated")).toBe(true);
  });
});
