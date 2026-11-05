import { DatabaseSync } from "node:sqlite";
import type { UsageRecord } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import type { Sql } from "../src/providers/store.ts";
import { officialPrices } from "../src/usage/pricing.ts";
import { UsageStore } from "../src/usage/store.ts";

function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((s: TemplateStringsArray, ...v: unknown[]) =>
    db
      .prepare(s.reduce((q, p, i) => q + p + (i < v.length ? "?" : ""), ""))
      .all(...(v as never[]))) as Sql;
  const clock = { now: Date.parse("2026-11-05T04:00:00Z") };
  const store = new UsageStore(
    sql,
    (body) => {
      db.exec("BEGIN");
      try {
        const result = body();
        db.exec("COMMIT");
        return result;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    () => clock.now,
  );
  return { store, clock, db };
}
const record: UsageRecord = {
  id: "r:0",
  agentId: "a",
  agentName: "研究员",
  providerId: "p",
  providerName: "DeepSeek",
  model: "deepseek-flash",
  taskId: "t",
  at: Date.parse("2026-11-05T04:00:00Z"),
  usage: {
    inputTokens: 1000,
    outputTokens: 200,
    totalTokens: 1200,
    cacheReadTokens: 800,
    cacheWriteTokens: 0,
    reasoningTokens: 100,
  },
  price: officialPrices("deepseek")[0] ?? null,
};
const range = { from: "2026-11-01", to: "2026-11-30" };
describe("用量账本", () => {
  it("没有预算照常记账，同一个模型步骤重报不重复累计", () => {
    const { store } = setup();
    expect(store.record(record)).toBe(true);
    expect(store.record(record)).toBe(false);
    expect(store.query(range).rows[0]).toMatchObject({
      calls: 1,
      totalTokens: 1200,
      cacheReadTokens: 800,
      reasoningTokens: 100,
      costNanos: 304800,
    });
    expect(store.settings.budget("a").month.tokens).toBeNull();
  });
  it("修改价格只影响新调用；换币种分开累计", () => {
    const { store } = setup();
    store.record(record);
    const p = store.settings.savePrice(
      "p",
      {
        model: "deepseek-flash",
        currency: "CNY",
        input: 1,
        output: 2,
        cacheRead: 0.1,
        cacheWrite: null,
      },
      record.at,
    );
    store.record({ ...record, id: "r:1", price: p });
    expect(store.query(range).rows.map((r) => [r.currency, r.costNanos])).toEqual([
      ["CNY", 680000],
      ["USD", 304800],
    ]);
    expect(store.spent("a").amounts).toEqual([
      { currency: "CNY", nanos: 680000 },
      { currency: "USD", nanos: 304800 },
    ]);
  });
  it("月度从上海自然月切换，跨月任务仍累加全部用量", () => {
    const { store, clock } = setup();
    store.record({ ...record, at: Date.parse("2026-10-31T15:59:59Z") });
    store.record({ ...record, id: "r:1", at: Date.parse("2026-10-31T16:00:00Z") });
    expect(store.spent("a").tokens).toBe(1200);
    expect(store.spent("a", "t").tokens).toBe(2400);
    clock.now = Date.parse("2026-12-01T00:00:00Z");
    expect(store.spent("a").tokens).toBe(0);
  });
  it("按 agent/Provider/模型过滤，未知用量和未定价显式计数", () => {
    const { store } = setup();
    store.record(record);
    store.record({
      ...record,
      id: "r2",
      agentId: "b",
      price: null,
      usage: { ...record.usage, totalTokens: null },
    });
    expect(
      store.query({ ...range, agentId: "a", providerId: "p", model: "deepseek-flash" }).rows,
    ).toHaveLength(1);
    expect(store.query({ ...range, agentId: "b" }).rows[0]).toMatchObject({
      unpriced: 1,
      missingUsage: 1,
      currency: null,
    });
    expect(store.spent("b")).toMatchObject({ missingUsage: 1, unpriced: 1 });
  });
  it("汇总写入失败时明细一起回滚，可以重报", () => {
    const { store, db } = setup();
    db.exec(
      "CREATE TRIGGER fail_usage BEFORE INSERT ON usage_daily BEGIN SELECT RAISE(ABORT,'test'); END",
    );
    expect(() => store.record(record)).toThrow("test");
    expect(db.prepare("SELECT COUNT(*) n FROM usage_records").get()?.n).toBe(0);
    db.exec("DROP TRIGGER fail_usage");
    expect(store.record(record)).toBe(true);
  });
});
