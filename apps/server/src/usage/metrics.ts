import type { UsageMetrics } from "@sololab/protocol";

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}
function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export function usageMetrics(value: unknown): UsageMetrics {
  const raw = object(value),
    input = object(raw.inputTokenDetails),
    output = object(raw.outputTokenDetails);
  const inputTokens = count(raw.inputTokens),
    outputTokens = count(raw.outputTokens);
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens === null || outputTokens === null ? null : count(raw.totalTokens),
    cacheReadTokens: count(input.cacheReadTokens),
    cacheWriteTokens: count(input.cacheWriteTokens),
    reasoningTokens: count(output.reasoningTokens),
  };
}
/**
 * 按字数估算 token：UTF-8 字节数 ÷ 3，向上取整。
 * 中文一个字 3 字节，算 1 个 token（实际一般不到 1 个）；英文 3 个字母算 1 个 token（实际约 4 个）。
 * 两种都偏多，用来兜底预算正好：宁可提前拦，不能漏算。
 */
export function estimateTokens(text: string): number {
  return Math.ceil(new TextEncoder().encode(text).length / 3);
}

/**
 * 厂商没返回的输入 / 输出 token 用估算值补上，并标上 estimated。
 * 厂商给了的照用；缓存明细没有就按 0（相当于输入全按原价算，偏贵不偏便宜）。
 */
export function fillEstimate(
  metrics: UsageMetrics,
  estimate: { inputTokens: number; outputTokens: number },
): UsageMetrics {
  if (metrics.inputTokens !== null && metrics.outputTokens !== null) return metrics;
  const inputTokens = metrics.inputTokens ?? estimate.inputTokens;
  const outputTokens = metrics.outputTokens ?? estimate.outputTokens;
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    cacheReadTokens: metrics.cacheReadTokens ?? 0,
    cacheWriteTokens: metrics.cacheWriteTokens ?? 0,
    reasoningTokens: metrics.reasoningTokens,
    estimated: true,
  };
}

export const usageDay = (at: number): string =>
  new Date(at + 8 * 3_600_000).toISOString().slice(0, 10);
