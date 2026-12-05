import { describe, expect, it } from "vitest";
import {
  buildContextUsageDetails,
  formatTokenDelta,
  normalizeTurnUsage,
  summarizeTurnUsages,
} from "../src/lib/coding/context-usage.ts";
import {
  applySessionUpdate,
  createSessionState,
  finishLocalTurn,
  startLocalTurn,
} from "../src/lib/coding/session-reducer.ts";
import { formatTokens } from "../src/lib/usage-format.ts";

describe("context-usage", () => {
  it("正确汇总 Antigravity 会话的窗口占用、趋势、单轮拆解与累计统计", () => {
    let state = createSessionState({ hydrated: true });
    state = startLocalTurn(state, { id: "t1", blocks: [{ type: "text", text: "hi" }] });
    state = applySessionUpdate(state, {
      sessionUpdate: "usage_update",
      used: 18_923,
      size: 1_048_576,
    });
    state = finishLocalTurn(state, "t1", {
      ok: true,
      response: {
        stopReason: "end_turn",
        usage: {
          inputTokens: 18_899,
          outputTokens: 24,
          cachedReadTokens: 0,
          cachedWriteTokens: 0,
          thoughtTokens: 22,
          totalTokens: 18_923,
        },
      },
    });

    state = startLocalTurn(state, { id: "t2", blocks: [{ type: "text", text: "next" }] });
    state = applySessionUpdate(state, {
      sessionUpdate: "usage_update",
      used: 31_000,
      size: 1_048_576,
    });
    state = finishLocalTurn(state, "t2", {
      ok: true,
      response: {
        stopReason: "end_turn",
        usage: {
          inputTokens: 2_000,
          outputTokens: 500,
          cachedReadTokens: 18_000,
          thoughtTokens: 300,
          totalTokens: 20_500,
        },
      },
    });

    const details = buildContextUsageDetails(state);
    expect(details).not.toBeNull();
    expect(details?.used).toBe(31_000);
    expect(details?.size).toBe(1_048_576);
    expect(details?.remaining).toBe(1_048_576 - 31_000);
    expect(details?.percent).toBe(3);
    expect(details?.deltaFromPrevious).toBe(12_077);
    expect(details?.compacted).toBe(false);
    expect(details?.historyPercents).toEqual([2, 3]);
    expect(details?.latestTurn).toEqual({
      inputTokens: 2_000,
      cachedReadTokens: 18_000,
      cachedWriteTokens: 0,
      outputTokens: 500,
      thoughtTokens: 300,
      totalTokens: 20_500,
      cacheHitRate: 0.9,
    });
    expect(details?.sessionTotals?.turns).toBe(2);
    expect(details?.sessionTotals?.totalTokens).toBe(39_423);
    expect(formatTokenDelta(12_077, formatTokens)).toBe("+12.1K");
  });

  it("兼容 Grok _meta.usage 中 inputTokens 包含 cachedReadTokens 的口径与压缩回落检测", () => {
    const grokNormalized = normalizeTurnUsage({
      inputTokens: 17_010,
      outputTokens: 30,
      cachedReadTokens: 1_664,
      thoughtTokens: 29,
      totalTokens: 17_040,
    });
    expect(grokNormalized?.inputTokens).toBe(15_346);
    expect(grokNormalized?.cachedReadTokens).toBe(1_664);
    expect(grokNormalized?.outputTokens).toBe(30);
    expect(grokNormalized?.thoughtTokens).toBe(29);
    expect(grokNormalized?.cacheHitRate).toBeCloseTo(1_664 / 17_010, 5);

    let state = createSessionState({ hydrated: true });
    state = startLocalTurn(state, { id: "g1", blocks: [{ type: "text", text: "a" }] });
    state = applySessionUpdate(state, {
      sessionUpdate: "usage_update",
      used: 200_000,
      size: 256_000,
    });
    state = startLocalTurn(state, { id: "g2", blocks: [{ type: "text", text: "/compact" }] });
    state = applySessionUpdate(state, {
      sessionUpdate: "usage_update",
      used: 60_000,
      size: 256_000,
      cost: { amount: 0.0317, currency: "USD" },
    });

    const details = buildContextUsageDetails(state);
    expect(details?.compacted).toBe(true);
    expect(details?.deltaFromPrevious).toBe(-140_000);
    expect(details?.cost).toEqual({ amount: 0.0317, currency: "USD" });
    expect(formatTokenDelta(-140_000, formatTokens)).toBe("-140.0K");
  });

  it("在缺少窗口 usage_update 时仍能汇总各轮归一化拆解与 cachedWriteTokens 累计值", () => {
    let state = createSessionState({ hydrated: true });
    state = startLocalTurn(state, { id: "s1", blocks: [{ type: "text", text: "one" }] });
    state = finishLocalTurn(state, "s1", {
      ok: true,
      response: {
        stopReason: "end_turn",
        usage: {
          inputTokens: 1_200,
          outputTokens: 300,
          cachedReadTokens: 800,
          cachedWriteTokens: 400,
          thoughtTokens: 100,
          totalTokens: 2_300,
        },
      },
    });
    state = startLocalTurn(state, { id: "s2", blocks: [{ type: "text", text: "two" }] });
    state = finishLocalTurn(state, "s2", {
      ok: true,
      response: {
        stopReason: "end_turn",
        usage: {
          inputTokens: 500,
          outputTokens: 200,
          cachedReadTokens: 1_500,
          cachedWriteTokens: 600,
          thoughtTokens: 50,
          totalTokens: 2_200,
        },
      },
    });

    expect(buildContextUsageDetails(state)).toBeNull();

    const summary = summarizeTurnUsages(state.turns);
    expect(summary.latestTurn).toEqual({
      inputTokens: 500,
      cachedReadTokens: 1_500,
      cachedWriteTokens: 600,
      outputTokens: 200,
      thoughtTokens: 50,
      totalTokens: 2_200,
      cacheHitRate: 0.75,
    });
    expect(summary.sessionTotals).toEqual({
      turns: 2,
      totalTokens: 4_500,
      inputTokens: 1_700,
      outputTokens: 500,
      cachedReadTokens: 2_300,
      cachedWriteTokens: 1_000,
      thoughtTokens: 150,
      cacheHitRate: 2_300 / 4_000,
    });
  });
});
