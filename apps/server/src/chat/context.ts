/**
 * 拼给模型的东西：系统提示词、上下文消息；以及把模型服务的错误翻成用户能看懂的分类。
 * 都是纯函数，单独测试。
 */
import type { ChatError, ChatMessage, MessagePreview, UserProfile } from "@sololab/protocol";

/** 上下文最多带几条消息。 */
export const CONTEXT_LIMIT = 40;

/** 系统提示词 = 人格描述 + 「关于你」。空的部分不写进去。 */
export function buildSystemPrompt(persona: string, profile: UserProfile): string {
  const parts: string[] = [];
  if (persona.trim()) parts.push(persona.trim());
  const about = [
    profile.name && `称呼：${profile.name}`,
    profile.background && `背景：${profile.background}`,
    profile.preferences && `偏好：${profile.preferences}`,
  ].filter(Boolean);
  if (about.length) parts.push(`关于用户：\n${about.join("\n")}`);
  return parts.join("\n\n");
}

export type ContextMessage = { role: "user" | "assistant"; content: string };

/**
 * 历史消息 → 给模型的上下文。
 * 出错且一个字都没生成的回复不带（对模型来说是空的）；停止了、出错但有内容的照常带上。
 */
export function buildContext(history: ChatMessage[]): ContextMessage[] {
  return history
    .filter((m) => m.status !== "streaming")
    .filter((m) => m.text.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.text }));
}

/** 模型服务的错误 → 分类。AI SDK 的 APICallError 带 statusCode，网络错误没有。 */
export function classifyError(e: unknown): ChatError {
  const status = statusOf(e);
  if (status === 401 || status === 403) {
    return { code: "unauthorized", detail: `服务返回 ${status}，Key 不对或者没有权限` };
  }
  if (status === 429) return { code: "rate_limited", detail: "模型服务说请求太频繁，稍等再试" };
  if (status !== undefined) return { code: "provider_error", detail: `模型服务返回 ${status}` };
  if (isNetworkError(e)) return { code: "unreachable", detail: "连不上模型服务" };
  return { code: "internal", detail: "回复的时候出错了" };
}

function statusOf(e: unknown): number | undefined {
  if (!e || typeof e !== "object") return undefined;
  if ("statusCode" in e && typeof e.statusCode === "number") return e.statusCode;
  // 有的错误包了一层：RetryError 的 lastError、或者 cause
  if ("lastError" in e) return statusOf(e.lastError);
  if ("cause" in e) return statusOf(e.cause);
  return undefined;
}

function isNetworkError(e: unknown): boolean {
  if (e instanceof TypeError) return true;
  if (!e || typeof e !== "object") return false;
  if ("name" in e && (e.name === "TimeoutError" || e.name === "AbortError")) return true;
  if ("lastError" in e) return isNetworkError(e.lastError);
  if ("cause" in e) return isNetworkError(e.cause);
  return false;
}

/**
 * 回 chat.sync 时用：库里正在生成的那条回复最多落后 1 秒，用内存里的实时文字替换。
 * 不替换的话，新开的标签页拿到旧文字，再接上后面的 delta，中间那一截就丢了。
 */
export function withLiveText(
  history: ChatMessage[],
  live: { messageId: string; text: string } | null,
): ChatMessage[] {
  if (!live) return history;
  return history.map((m) =>
    m.id === live.messageId && m.status === "streaming" ? { ...m, text: live.text } : m,
  );
}

/** 侧栏预览：前 100 个字，换行换成空格。 */
export const PREVIEW_LENGTH = 100;

export function toPreview(m: Pick<ChatMessage, "role" | "text" | "createdAt">): MessagePreview {
  return {
    role: m.role,
    text: m.text.replace(/\s+/g, " ").trim().slice(0, PREVIEW_LENGTH),
    at: m.createdAt,
  };
}
