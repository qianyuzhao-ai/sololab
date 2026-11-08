import type { v2 } from "@sololab/codex-protocol";

/** 一轮对话结束时（准确说是这一轮最后一次请求）上下文用了多少。 */
export type TurnTokenUsage = {
  turnId: string;
  usage: v2.TokenUsageBreakdown;
  window: number | null;
};

// 只留最近这么多轮，免得长会话一直往内存里堆。
const MAX_TURNS = 200;

/**
 * Codex 每次请求模型后推一次 thread/tokenUsage/updated。一轮可能请求好几次，
 * 同一轮只留最新的一次（就是这一轮结束时的上下文），按第一次出现的顺序排。
 */
export function recordTurnUsage(
  history: TurnTokenUsage[] | undefined,
  turnId: string,
  tokenUsage: v2.ThreadTokenUsage,
): TurnTokenUsage[] {
  const entry = { turnId, usage: tokenUsage.last, window: tokenUsage.modelContextWindow };
  const list = history ?? [];
  const index = list.findIndex((item) => item.turnId === turnId);
  const next = index >= 0 ? list.map((item, i) => (i === index ? entry : item)) : [...list, entry];
  return next.slice(-MAX_TURNS);
}

/** 上下文比上一轮少了两成以上，多半是 Codex 压缩过。 */
export function looksCompacted(previous: number | undefined, current: number) {
  return previous !== undefined && previous > 0 && current < previous * 0.8;
}
