import { describe, expect, it } from "vitest";
import { normalizeUsage } from "../src/chat/usage.ts";

describe("模型用量归一化", () => {
  it("提取 AI SDK 的总用量，保留真实的零", () => {
    expect(
      normalizeUsage({ inputTokens: 17, outputTokens: 0, totalTokens: 17, reasoningTokens: 3 }),
    ).toEqual({ inputTokens: 17, outputTokens: 0, totalTokens: 17 });
  });
  it("缺失和无效数值不能冒充零，也不从部分指标猜总数", () => {
    for (const raw of [
      undefined,
      null,
      {},
      { inputTokens: -1, outputTokens: NaN, totalTokens: Infinity },
    ])
      expect(normalizeUsage(raw)).toBeNull();
    expect(normalizeUsage({ inputTokens: 10 })).toEqual({
      inputTokens: 10,
      outputTokens: null,
      totalTokens: null,
    });
  });
});
