import type { TokenUsage } from "@sololab/protocol";

export function normalizeUsage(value: unknown): TokenUsage | null {
  if (value === null || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const count = (key: string): number | null => {
    const n = raw[key];
    return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
  };
  const usage = {
    inputTokens: count("inputTokens"),
    outputTokens: count("outputTokens"),
    totalTokens: count("totalTokens"),
  };
  return Object.values(usage).every((n) => n === null) ? null : usage;
}
