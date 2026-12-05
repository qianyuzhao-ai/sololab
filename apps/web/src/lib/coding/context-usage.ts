import type { PromptResponse } from "@sololab/desktop/api";
import { type AgentSessionState, type AgentTurn, looksCompactedUsage } from "./session-reducer.ts";

export type NormalizedTurnTokens = {
  /** 新增非缓存输入 tokens。 */
  inputTokens: number;
  /** 缓存读取 tokens。 */
  cachedReadTokens: number;
  /** 缓存写入 tokens。 */
  cachedWriteTokens: number;
  /** 输出 tokens（含思考）。 */
  outputTokens: number;
  /** 思考 tokens。 */
  thoughtTokens: number;
  /** 本轮总 tokens。 */
  totalTokens: number;
  /** 本轮缓存命中率（0~1），输入总量为 0 时为 null。 */
  cacheHitRate: number | null;
};

export type ContextSessionTotals = {
  turns: number;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  cacheHitRate: number | null;
};

export type ContextTrendPoint = {
  key: string;
  percent: number;
};

export type ContextUsageDetails = {
  used: number;
  size: number;
  remaining: number;
  percent: number;
  remainingPercent: number;
  /** 相比上一轮上下文占用的增减量；不足两轮时为 null。 */
  deltaFromPrevious: number | null;
  /** 是否出现明显回落（已压缩）。 */
  compacted: boolean;
  /** 最近若干轮上下文占用百分比（0~100），用于绘制迷你趋势条。 */
  historyPercents: number[];
  /** 带稳定 key 的近期趋势点，用于 React 渲染。 */
  trendPoints: ContextTrendPoint[];
  /** 最近一轮有 Token 记录的拆解。 */
  latestTurn: NormalizedTurnTokens | null;
  /** 当前会话所有带 Token 记录轮次的累计统计。 */
  sessionTotals: ContextSessionTotals | null;
  cost?: { amount: number; currency: string };
};

const MAX_TREND_BARS = 12;

function clampPercent(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)));
}

function finiteNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/**
 * 归一单轮 PromptResponse.usage，兼容 Antigravity 与 Grok 的口径差异：
 * Grok 的 inputTokens 包含 cachedReadTokens，这里统一折算为非重叠的「新增输入 + 缓存读取」。
 */
export function normalizeTurnUsage(
  usage: PromptResponse["usage"] | null | undefined,
): NormalizedTurnTokens | null {
  if (!usage) return null;
  const rawInput = finiteNonNeg(usage.inputTokens);
  const outputTokens = finiteNonNeg(usage.outputTokens);
  const cachedReadTokens = finiteNonNeg(usage.cachedReadTokens);
  const cachedWriteTokens = finiteNonNeg(usage.cachedWriteTokens);
  const thoughtTokens = finiteNonNeg(usage.thoughtTokens);
  const rawTotal = finiteNonNeg(usage.totalTokens);

  if (
    rawTotal <= 0 &&
    rawInput <= 0 &&
    outputTokens <= 0 &&
    cachedReadTokens <= 0 &&
    thoughtTokens <= 0
  ) {
    return null;
  }

  const inputIncludesCache =
    cachedReadTokens > 0 && rawInput >= cachedReadTokens && rawInput + outputTokens >= rawTotal;
  const inputTokens = inputIncludesCache ? rawInput - cachedReadTokens : rawInput;
  const totalTokens = rawTotal > 0 ? rawTotal : inputTokens + cachedReadTokens + outputTokens;
  const inputDenom = inputTokens + cachedReadTokens;
  const cacheHitRate = inputDenom > 0 ? cachedReadTokens / inputDenom : null;

  return {
    inputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    outputTokens,
    thoughtTokens,
    totalTokens,
    cacheHitRate,
  };
}

/** 汇总各轮次归一化后的最近一轮与会话累计 Token 拆解。 */
export function summarizeTurnUsages(turns: readonly AgentTurn[]): {
  latestTurn: NormalizedTurnTokens | null;
  sessionTotals: ContextSessionTotals | null;
} {
  let latestTurn: NormalizedTurnTokens | null = null;
  let turnsWithUsage = 0;
  let totalTokens = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedReadTokens = 0;
  let cachedWriteTokens = 0;
  let thoughtTokens = 0;

  for (const turn of turns) {
    const normalized = normalizeTurnUsage(turn.usage);
    if (!normalized) continue;
    latestTurn = normalized;
    turnsWithUsage += 1;
    totalTokens += normalized.totalTokens;
    inputTokens += normalized.inputTokens;
    outputTokens += normalized.outputTokens;
    cachedReadTokens += normalized.cachedReadTokens;
    cachedWriteTokens += normalized.cachedWriteTokens;
    thoughtTokens += normalized.thoughtTokens;
  }

  const totalInputDenom = inputTokens + cachedReadTokens;
  const sessionTotals: ContextSessionTotals | null =
    turnsWithUsage > 0
      ? {
          turns: turnsWithUsage,
          totalTokens,
          inputTokens,
          outputTokens,
          cachedReadTokens,
          cachedWriteTokens,
          thoughtTokens,
          cacheHitRate: totalInputDenom > 0 ? cachedReadTokens / totalInputDenom : null,
        }
      : null;

  return { latestTurn, sessionTotals };
}

/** 从会话状态汇总上下文窗口占用、增长趋势、最近一轮拆解与本会话累计统计。 */
export function buildContextUsageDetails(
  sessionState: AgentSessionState | undefined,
): ContextUsageDetails | null {
  const usage = sessionState?.usage;
  if (!usage || usage.size <= 0) return null;

  const used = Math.max(0, Math.round(usage.used));
  const size = Math.max(1, Math.round(usage.size));
  const remaining = Math.max(0, size - used);
  const percent = clampPercent((used / size) * 100);
  const remainingPercent = Math.max(0, 100 - percent);

  const history = sessionState.usageHistory ?? [];
  const prevPoint = history.length >= 2 ? history.at(-2) : undefined;
  const currPoint = history.at(-1);
  const deltaFromPrevious =
    prevPoint && currPoint ? Math.round(currPoint.used - prevPoint.used) : null;
  const compacted = Boolean(
    prevPoint && currPoint && looksCompactedUsage(prevPoint.used, currPoint.used),
  );
  const recentHistory = history.slice(-MAX_TREND_BARS);
  const historyPercents = recentHistory.map((point) =>
    point.size > 0 ? clampPercent((point.used / point.size) * 100) : 0,
  );
  const startOffset = history.length - recentHistory.length;
  const trendPoints = recentHistory.map((point, offset) => ({
    key: `${point.turnId}-${startOffset + offset}`,
    percent: point.size > 0 ? clampPercent((point.used / point.size) * 100) : 0,
  }));

  const { latestTurn, sessionTotals } = summarizeTurnUsages(sessionState.turns);

  return {
    used,
    size,
    remaining,
    percent,
    remainingPercent,
    deltaFromPrevious,
    compacted,
    historyPercents,
    trendPoints,
    latestTurn,
    sessionTotals,
    cost: usage.cost ?? undefined,
  };
}

export function formatTokenDelta(delta: number, formatTokens: (count: number) => string): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "-" : "";
  return `${sign}${formatTokens(Math.abs(delta))}`;
}
