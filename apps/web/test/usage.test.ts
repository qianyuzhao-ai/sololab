import type { UsageRow } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { dailyTrend, formatCost, summarizeUsage, usageRange } from "../src/lib/usage.ts";

const row: UsageRow = {
  day: "2026-11-05",
  agentId: "a",
  agentName: "研究员",
  providerId: "p",
  providerName: "p",
  model: "m",
  inputTokens: 100,
  outputTokens: 20,
  totalTokens: 120,
  cacheReadTokens: 80,
  cacheWriteTokens: 0,
  reasoningTokens: 10,
  calls: 1,
  missingUsage: 0,
  missingDetails: 0,
  estimated: 0,
  unpriced: 0,
  currency: "USD",
  costNanos: 100000,
};
describe("用量页口径", () => {
  it("趋势图保留没有调用的日期，跨月连续", () => {
    expect(dailyTrend("2026-10-31", "2026-11-02", [{ day: "2026-11-01", tokens: 10 }])).toEqual([
      { day: "2026-10-31", tokens: 0 },
      { day: "2026-11-01", tokens: 10 },
      { day: "2026-11-02", tokens: 0 },
    ]);
  });
  it("今天、本周、本月按上海时区，周一开始", () => {
    const now = new Date("2026-11-01T16:00:00Z");
    expect(usageRange("today", now)).toEqual({ from: "2026-11-02", to: "2026-11-02" });
    expect(usageRange("week", now).from).toBe("2026-11-02");
    expect(usageRange("month", now).from).toBe("2026-11-01");
  });
  it("不同币种分开汇总，缓存和思考不重复计数", () => {
    const s = summarizeUsage([row, { ...row, currency: "CNY", costNanos: 200000 }]);
    expect(s.total.tokens).toBe(240);
    expect(s.total.reasoning).toBe(20);
    expect(s.money).toEqual([
      { currency: "USD", nanos: 100000 },
      { currency: "CNY", nanos: 200000 },
    ]);
    expect(s.days).toEqual([{ day: "2026-11-05", tokens: 240 }]);
  });
  it("全部未计价时不显示零费用", () => {
    expect(summarizeUsage([{ ...row, unpriced: 1, costNanos: 0 }]).money).toEqual([]);
    expect(formatCost(250236, "USD")).toBe("USD 0.00025");
    expect(formatCost(6, "USD")).toBe("USD <0.000001");
  });
});

describe("估算的用量", () => {
  it("估算次数单独累计，token 照常算进总数", () => {
    const sum = summarizeUsage([
      { ...row, totalTokens: 100, estimated: 0 },
      { ...row, day: "2026-11-06", totalTokens: 50, estimated: 1 },
    ]);
    expect(sum.total.estimated).toBe(1);
    expect(sum.total.tokens).toBe(150);
  });
});
