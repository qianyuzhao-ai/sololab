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
  type TaskPart,
  type UserProfile,
} from "@sololab/protocol";
import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from "ai";

/** 上下文最多带几条消息。 */
export const CONTEXT_LIMIT = 40;

/** 系统提示词 = 人格描述 + 「关于你」+ 额外的几段（工作 agent 名单、任务说明）。空的部分不写进去。 */
export function buildSystemPrompt(
  persona: string,
  profile: UserProfile,
  extra: string[] = [],
): string {
  const parts: string[] = [];
  if (persona.trim()) parts.push(persona.trim());
  const about = [
    profile.name && `称呼：${profile.name}`,
    profile.background && `背景：${profile.background}`,
    profile.preferences && `偏好：${profile.preferences}`,
  ].filter(Boolean);
  if (about.length) parts.push(`关于用户：\n${about.join("\n")}`);
  parts.push(...extra.filter((e) => e.trim()));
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
    if (m.role === "event") {
      // 任务通知：对模型来说就是一条用户消息，开头写明是通知。
      for (const p of m.parts) {
        if (p.type === "task") out.push({ role: "user", content: taskEventText(p) });
      }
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
    if (p.type === "reasoning" || p.type === "task") continue;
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

/** 任务通知给模型看的文字。带上 task_id，模型回答、取消时要用。 */
export function taskEventText(p: TaskPart): string {
  const head = `【任务通知】（task_id: ${p.taskId}）`;
  switch (p.event) {
    case "done":
      return `${head}${p.agentName} 完成了任务。\n任务：${p.brief}\n结果：\n${p.text}`;
    case "failed":
      return `${head}${p.agentName} 的任务失败了。\n任务：${p.brief}\n原因：${p.text}`;
    case "needs_input":
      return `${head}${p.agentName} 做任务时提了个问题：${p.text}\n任务：${p.brief}\n能回答就用 reply_task 回答；答不了就问用户，用户答了再用 reply_task 转过去。`;
  }
}

/** 侧栏预览用的一句话（任务通知没有正文）。 */
export function taskEventSummary(p: TaskPart): string {
  switch (p.event) {
    case "done":
      return `${p.agentName} 完成了任务：${p.brief}`;
    case "failed":
      return `${p.agentName} 的任务失败了：${p.text}`;
    case "needs_input":
      return `${p.agentName} 在问：${p.text}`;
  }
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
  live:
    | { messageId: string; parts: MessagePart[] }
    | Iterable<{ messageId: string; parts: MessagePart[] }>
    | null,
): ChatMessage[] {
  if (!live) return history;
  const runs = Symbol.iterator in live ? [...live] : [live];
  const byId = new Map(runs.map((r) => [r.messageId, r.parts]));
  return history.map((m) => {
    const parts = byId.get(m.id);
    return parts && m.status === "streaming" ? { ...m, parts } : m;
  });
}

/** 侧栏预览：前 100 个字，换行换成空格。 */
export const PREVIEW_LENGTH = 100;

export function toPreview(m: Pick<ChatMessage, "role" | "parts" | "createdAt">): MessagePreview {
  const task = m.parts.find((p) => p.type === "task");
  const text = m.role === "event" && task ? taskEventSummary(task) : messageText(m);
  return {
    role: m.role,
    text: text.replace(/\s+/g, " ").trim().slice(0, PREVIEW_LENGTH),
    at: m.createdAt,
  };
}
