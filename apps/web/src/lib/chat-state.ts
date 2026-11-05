/**
 * 对话的状态：把服务端推来的 chat.* 消息一条条应用到消息列表上。纯函数，单独测试。
 */
import { applyDelta, applyToolPart, type ChatError, type ChatMessage } from "@sololab/protocol";
import type { ChatServerMessage } from "./agent-connection.ts";

export interface ChatState {
  /** 按 seq 从小到大。 */
  messages: ChatMessage[];
  /** 最近一次发送 / 重试被拒绝的原因（比如正在生成），显示一下就清掉。 */
  notice: ChatError | null;
}

export const EMPTY_CHAT: ChatState = { messages: [], notice: null };

function upsert(messages: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(messages.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}

export function applyChatEvent(state: ChatState, event: ChatServerMessage): ChatState {
  switch (event.type) {
    case "chat.history":
      return { ...state, messages: upsert(state.messages, event.messages) };
    case "chat.message":
      return { ...state, messages: upsert(state.messages, [event.message]) };
    case "chat.delta":
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === event.messageId
            ? { ...m, parts: applyDelta(m.parts, event.kind, event.text) }
            : m,
        ),
      };
    case "chat.tool":
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === event.messageId ? { ...m, parts: applyToolPart(m.parts, event.part) } : m,
        ),
      };
    case "chat.done":
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === event.messageId ? { ...m, status: event.status, error: event.error } : m,
        ),
      };
    case "chat.removed":
      return { ...state, messages: state.messages.filter((m) => m.id !== event.messageId) };
    case "chat.rejected":
      return { ...state, notice: event.error };
  }
}

/**
 * 断线重连后从哪个 seq 之后开始补。
 * 断线时还在生成的回复，最终文字和状态可能变了，所以从它前面开始补，把它也重新拿一遍。
 */
export function syncFrom(state: ChatState): number {
  const unfinished = state.messages.find((m) => m.status === "streaming");
  if (unfinished) return unfinished.seq - 1;
  return state.messages.at(-1)?.seq ?? 0;
}

/** 有没有正在生成的回复：生成中不能再发，主按钮变成停止。 */
export function isGenerating(state: ChatState): boolean {
  return state.messages.some((m) => m.status === "streaming");
}
