import type { v2 } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import { looksCompacted, recordTurnUsage } from "../src/lib/coding/token-history.ts";

function usage(total: number): v2.ThreadTokenUsage {
  const breakdown = {
    totalTokens: total,
    inputTokens: total,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
  };
  return { total: breakdown, last: breakdown, modelContextWindow: 1000 };
}

describe("每轮上下文用量", () => {
  it("同一轮只留最新一次，顺序按轮次第一次出现", () => {
    let history = recordTurnUsage(undefined, "a", usage(100));
    history = recordTurnUsage(history, "b", usage(300));
    history = recordTurnUsage(history, "a", usage(150));
    expect(history.map((item) => [item.turnId, item.usage.totalTokens])).toEqual([
      ["a", 150],
      ["b", 300],
    ]);
    expect(history[0]?.window).toBe(1000);
  });

  it("少了两成以上算压缩过", () => {
    expect(looksCompacted(1000, 700)).toBe(true);
    expect(looksCompacted(1000, 900)).toBe(false);
    expect(looksCompacted(undefined, 10)).toBe(false);
  });
});
