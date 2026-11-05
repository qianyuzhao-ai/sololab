import { describe, expect, it } from "vitest";
import { BudgetLimit, SaveModelPrice, UsageQuery } from "../src/usage.ts";

describe("用量协议", () => {
  it("清空预算是无限制，零上限仍然是启用的限制", () => {
    expect(BudgetLimit.parse({ tokens: null, amount: null, currency: "USD" }).tokens).toBeNull();
    expect(BudgetLimit.parse({ tokens: 0, amount: 0, currency: "CNY" }).amount).toBe(0);
    expect(BudgetLimit.safeParse({ tokens: -1, amount: null, currency: "USD" }).success).toBe(
      false,
    );
  });
  it("日期必须有效、有序且不超过一年", () => {
    for (const range of [
      { from: "2026-02-30", to: "2026-03-01" },
      { from: "2026-03-02", to: "2026-03-01" },
      { from: "2024-01-01", to: "2026-01-01" },
    ])
      expect(UsageQuery.safeParse(range).success).toBe(false);
    expect(
      UsageQuery.safeParse({ from: "2026-11-01", to: "2026-11-05", agentId: "a" }).success,
    ).toBe(true);
  });
  it("未单独设置的缓存价格与零价格分开，拒绝负单价", () => {
    const price = {
      model: "relay-model",
      currency: "CNY",
      input: 1,
      output: 2,
      cacheRead: null,
      cacheWrite: 0,
    };
    expect(SaveModelPrice.parse(price)).toEqual(price);
    expect(SaveModelPrice.safeParse({ ...price, input: -1 }).success).toBe(false);
  });
});
