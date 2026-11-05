import type { ChatMessage, TokenUsage } from "@sololab/protocol";

export const USAGE_FIELDS = ["inputTokens", "outputTokens", "totalTokens"] as const;
export type UsageCount = { value: number | null; partial: boolean };

export function taskUsage(messages: ChatMessage[], taskId: string) {
  const replies = messages.filter((m) => m.sessionId === taskId && m.role === "assistant");
  const finished = replies.filter((m) => m.status !== "streaming");
  const counts: Record<keyof TokenUsage, UsageCount> = {
    inputTokens: { value: null, partial: false },
    outputTokens: { value: null, partial: false },
    totalTokens: { value: null, partial: false },
  };
  for (const key of USAGE_FIELDS) {
    for (const m of finished) {
      const value = m.usage?.[key];
      if (value == null) counts[key].partial = true;
      else counts[key].value = (counts[key].value ?? 0) + value;
    }
  }
  return { counts, pending: replies.some((m) => m.status === "streaming") };
}
