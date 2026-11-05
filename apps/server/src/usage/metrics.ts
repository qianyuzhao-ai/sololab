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
export const usageDay = (at: number): string =>
  new Date(at + 8 * 3_600_000).toISOString().slice(0, 10);
