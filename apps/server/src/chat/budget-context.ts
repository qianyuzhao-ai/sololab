import type { ChatMessage } from "@sololab/protocol";
import type { ModelMessage } from "ai";
import { estimateTokens } from "../usage/metrics.ts";
import { buildContext } from "./context.ts";

export function contextBudget(contextWindow?: number | null) {
  const window = contextWindow && contextWindow > 0 ? contextWindow : 32_000;
  const total = Math.floor(window * 0.6);
  const recent = Math.floor(total * 0.7);
  return { total, recent, summary: total - recent };
}

/** 按估算 token 截短文字，保留 Unicode 字符边界。 */
export function fitText(text: string, budget: number): string {
  if (estimateTokens(text) <= budget) return text;
  const bytes = new TextEncoder().encode(text);
  return new TextDecoder().decode(bytes.subarray(0, budget * 3)).replace(/\uFFFD$/, "");
}

function fitUserMessage(text: string, budget: number) {
  const message = { role: "user" as const, content: text };
  if (estimateTokens(JSON.stringify([message])) <= budget) return message;

  // 引号、反斜杠等在 JSON 里会展开，按序列化后的长度找可保留的前缀。
  const chars = Array.from(fitText(text, budget));
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    message.content = chars.slice(0, mid).join("");
    if (estimateTokens(JSON.stringify([message])) <= budget) low = mid;
    else high = mid - 1;
  }
  if (low) return { ...message, content: chars.slice(0, low).join("") };
}

/** 从新到旧选取。每条存储消息整体纳入，工具调用和结果不会被拆开。 */
export function budgetContext(
  newestFirst: Iterable<ChatMessage>,
  budget: ReturnType<typeof contextBudget>,
  summary?: string,
): { messages: ModelMessage[]; compactThrough: number | null } {
  const groups: ModelMessage[][] = [];
  let remaining = budget.recent;
  let compactThrough: number | null = null;
  for (const message of newestFirst) {
    const group = buildContext([message]);
    if (!group.length) continue;
    const cost = estimateTokens(JSON.stringify(group));
    if (cost > remaining) {
      compactThrough = message.seq;
      if (!groups.length && group[0]?.role === "user" && typeof group[0].content === "string") {
        const clipped = fitUserMessage(group[0].content, remaining);
        if (clipped) groups.push([clipped]);
      }
      break;
    }
    remaining -= cost;
    groups.push(group);
  }
  const messages = groups.reverse().flat();
  const prefix = "【之前对话的摘要】\n";
  if (summary) {
    const entry = fitUserMessage(prefix + summary, budget.summary);
    if (entry && entry.content.length > prefix.length) {
      messages.unshift(entry);
    }
  }
  return { messages, compactThrough };
}
