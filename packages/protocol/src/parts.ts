/**
 * 消息片段的几个帮手函数。服务端（内存里的实时状态）和网页都用这一份，
 * 保证两边把同样的事件拼出来的片段一模一样。
 */
import type { ChatMessage, MessagePart, ToolPart } from "./chat.ts";

/** 追加一段文字：最后一个片段是同类就往后接，不是就新开一个。不改原数组。 */
export function applyDelta(
  parts: readonly MessagePart[],
  kind: "text" | "reasoning",
  text: string,
): MessagePart[] {
  if (!text) return [...parts];
  const last = parts.at(-1);
  if (last && last.type === kind) {
    return [...parts.slice(0, -1), { type: kind, text: last.text + text }];
  }
  return [...parts, { type: kind, text }];
}

/** 更新一个工具片段：按 toolCallId 找到就替换，没有就追加。不改原数组。 */
export function applyToolPart(parts: readonly MessagePart[], part: ToolPart): MessagePart[] {
  const index = parts.findIndex((p) => p.type === "tool" && p.toolCallId === part.toolCallId);
  if (index === -1) return [...parts, part];
  return parts.map((p, i) => (i === index ? part : p));
}

/** 所有正文片段拼起来的纯文字（复制、预览用）。思考过程和工具不算。 */
export function partsText(parts: readonly MessagePart[]): string {
  return parts
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("\n\n");
}

export function messageText(message: Pick<ChatMessage, "parts">): string {
  return partsText(message.parts);
}

/** 主对话的会话 id。 */
export const MAIN_SESSION_ID = "main";
