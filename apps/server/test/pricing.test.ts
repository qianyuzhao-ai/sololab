import type { UsageMetrics } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { costNanos, officialPrices } from "../src/usage/pricing.ts";

const usage: UsageMetrics = {
  inputTokens: 1000,
  outputTokens: 200,
  totalTokens: 1200,
  cacheReadTokens: 800,
  cacheWriteTokens: 0,
  reasoningTokens: 100,
};
describe("价格快照", () => {
  it("DeepSeek 按峰时价估算，缓存不再按普通输入收一次", () => {
    const price = officialPrices("deepseek")[0];
    expect(costNanos(usage, price ?? null)).toBe(304800);
    expect(costNanos({ ...usage, cacheWriteTokens: null }, price ?? null)).toBe(304800);
  });
  it("思考包含在输出内；未知缓存且不同价时不假算", () => {
    const price = officialPrices("openai")[0] ?? null;
    expect(costNanos(usage, price)).toBe(3700000);
    expect(costNanos({ ...usage, reasoningTokens: 0 }, price)).toBe(3700000);
    expect(costNanos({ ...usage, cacheReadTokens: null }, price)).toBeNull();
    expect(costNanos(usage, null)).toBeNull();
  });
  it("长上下文按整次输入和输出的高档价格计算", () => {
    const price = officialPrices("openai")[0] ?? null;
    expect(
      costNanos({ ...usage, inputTokens: 300000, cacheReadTokens: 0, outputTokens: 1000 }, price),
    ).toBe(1522500000);
    const haiku = officialPrices("anthropic").find((p) => p.model === "claude-haiku-5-5") ?? null;
    expect(
      costNanos({ ...usage, inputTokens: 100001, cacheReadTokens: 0, outputTokens: 100 }, haiku),
    ).toBe(50250500);
  });
  it("中转站不套官方同名模型的价格", () => expect(officialPrices("openai_compatible")).toEqual([]));
});
