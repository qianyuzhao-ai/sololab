import { describe, expect, it } from "vitest";
import { usageDay, usageMetrics } from "../src/usage/metrics.ts";

describe("计量口径", () => {
  it("缓存和思考是明细，不能重复加到总 token", () => {
    expect(
      usageMetrics({
        inputTokens: 100,
        outputTokens: 40,
        totalTokens: 140,
        inputTokenDetails: { cacheReadTokens: 80, cacheWriteTokens: 0 },
        outputTokenDetails: { reasoningTokens: 30 },
      }),
    ).toEqual({
      inputTokens: 100,
      outputTokens: 40,
      totalTokens: 140,
      cacheReadTokens: 80,
      cacheWriteTokens: 0,
      reasoningTokens: 30,
    });
  });
  it("缺失值与非法数值都保持未知，不当作零", () => {
    expect(Object.values(usageMetrics(undefined))).toEqual([null, null, null, null, null, null]);
    expect(usageMetrics({ inputTokens: -1, outputTokens: 0 }).inputTokens).toBeNull();
    expect(usageMetrics({ outputTokens: 0 }).outputTokens).toBe(0);
    expect(usageMetrics({ inputTokens: 10, totalTokens: 10 }).totalTokens).toBeNull();
  });
  it("按上海日期切日和切月，不跟开发机器时区走", () => {
    expect(usageDay(Date.parse("2026-10-31T15:59:59Z"))).toBe("2026-10-31");
    expect(usageDay(Date.parse("2026-10-31T16:00:00Z"))).toBe("2026-11-01");
  });
});
