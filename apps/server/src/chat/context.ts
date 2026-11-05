/**
 * 拼给模型的东西：系统提示词、上下文消息；以及把模型服务的错误翻成用户能看懂的分类。
 * 都是纯函数，单独测试。
 */
import {
  type ChatError,
  type ChatMessage,
  type MessagePart,
  type MessagePreview,
  messageText,
  type UserProfile,
} from "@sololab/protocol";
import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from "ai";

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

type AssistantContent = Exclude<AssistantModelMessage["content"], string>;
type ToolContent = ToolModelMessage["content"];

/**
 * 历史消息 → 给模型的上下文（AI SDK 的消息格式）。
 *
 * - 还在生成的不带。
 * - 思考过程不带：跨轮对话时各家都不需要，有的还会报错。
 * - 一条回复里的「文字、工具、文字」要拆开：
 *   assistant（文字 + 工具调用）→ tool（工具结果）→ assistant（后面的文字）。
 * - 没跑完的工具调用（被打断了，没有结果）整个不带，不然模型会说「调用没有结果」。
 * - 拆完什么都没有的消息（出错且一个字都没生成）不带。
 */
export function buildContext(history: ChatMessage[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  for (const m of history) {
    if (m.status === "streaming") continue;
    if (m.role === "user") {
      const text = messageText(m);
      if (text.trim()) out.push({ role: "user", content: text });
      continue;
    }
    out.push(...assistantToModel(m.parts));
  }
  return out;
}

function assistantToModel(parts: MessagePart[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  let content: AssistantContent = [];
  let results: ToolContent = [];

  const flush = () => {
    if (content.length) out.push({ role: "assistant", content });
    if (results.length) out.push({ role: "tool", content: results });
    content = [];
    results = [];
  };

  for (const p of parts) {
    if (p.type === "reasoning") continue;
    if (p.type === "text") {
      if (!p.text.trim()) continue;
      // 前面有工具结果，说明这段文字是拿到结果以后说的，要另起一条 assistant。
      if (results.length) flush();
      content.push({ type: "text", text: p.text });
      continue;
    }
    if (p.state === "running") continue;
    content.push({
      type: "tool-call",
      toolCallId: p.toolCallId,
      toolName: p.toolName,
      input: p.input ?? {},
    });
    results.push({
      type: "tool-result",
      toolCallId: p.toolCallId,
      toolName: p.toolName,
      output:
        p.state === "error"
          ? { type: "error-text", value: p.error ?? "工具出错了" }
          : { type: "json", value: (p.output ?? null) as never },
    });
  }
  flush();
  return out;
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
 * 回 chat.sync 时用：库里正在生成的那条回复最多落后 1 秒，用内存里的实时片段替换。
 * 不替换的话，新开的标签页拿到旧内容，再接上后面的 delta，中间那一截就丢了。
 */
export function withLiveParts(
  history: ChatMessage[],
  live: { messageId: string; parts: MessagePart[] } | null,
): ChatMessage[] {
  if (!live) return history;
  return history.map((m) =>
    m.id === live.messageId && m.status === "streaming" ? { ...m, parts: live.parts } : m,
  );
}

/** 侧栏预览：前 100 个字，换行换成空格。 */
export const PREVIEW_LENGTH = 100;

export function toPreview(m: Pick<ChatMessage, "role" | "parts" | "createdAt">): MessagePreview {
  return {
    role: m.role,
    text: messageText(m).replace(/\s+/g, " ").trim().slice(0, PREVIEW_LENGTH),
    at: m.createdAt,
  };
}
