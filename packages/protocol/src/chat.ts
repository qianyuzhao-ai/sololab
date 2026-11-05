import { z } from "zod";
import { TaskPart } from "./tasks.ts";

/**
 * 对话相关的 WebSocket 消息。跟握手、心跳走同一条连接。
 * 协议 v2：消息从一段文字（text）改成一串片段（parts），加了 chat.tool。
 * 协议 v3：加了 event 角色（任务通知）和 task 片段。
 */

/** 回复出错的原因，网页按这个显示对应的话。 */
export const ChatErrorCode = z.enum([
  /** 模型服务说 Key 不对或没权限 */
  "unauthorized",
  /** 被模型服务限流了 */
  "rate_limited",
  /** 模型服务返回了错误 */
  "provider_error",
  /** 连不上模型服务 */
  "unreachable",
  /** 这个 agent 没配好模型，或者选的 Provider 已经删了 */
  "no_model",
  /** 已经在生成一条回复了，这次不处理 */
  "busy",
  /** 已达到预算，或启用预算后无法核对用量。 */
  "budget_exceeded",
  /** 服务端自己出错 */
  "internal",
]);
export type ChatErrorCode = z.infer<typeof ChatErrorCode>;

export const ChatError = z.object({
  code: ChatErrorCode,
  /** 给人看的说明，比如「服务返回 429」。 */
  detail: z.string(),
});
export type ChatError = z.infer<typeof ChatError>;

/** event：系统插进对话的通知（比如任务完成了），不是用户也不是 agent 说的。 */
export const ChatRole = z.enum(["user", "assistant", "event"]);
export type ChatRole = z.infer<typeof ChatRole>;

/** 一条消息的状态。用户消息永远是 done。 */
export const ChatStatus = z.enum(["streaming", "done", "stopped", "error"]);
export type ChatStatus = z.infer<typeof ChatStatus>;

/** 正文。 */
export const TextPart = z.object({ type: z.literal("text"), text: z.string() });
export type TextPart = z.infer<typeof TextPart>;

/** 思考过程（模型先想后答时）。 */
export const ReasoningPart = z.object({ type: z.literal("reasoning"), text: z.string() });
export type ReasoningPart = z.infer<typeof ReasoningPart>;

export const ToolState = z.enum(["running", "done", "error"]);
export type ToolState = z.infer<typeof ToolState>;

/** 一次工具调用。调用和结果放在同一个片段里，按 toolCallId 更新。 */
export const ToolPart = z.object({
  type: z.literal("tool"),
  toolCallId: z.string(),
  toolName: z.string(),
  /** 远程 MCP 的连接名和原工具名；toolName 仍用稳定且隔离的机器名。 */
  displayName: z.string().max(180).optional(),
  /** 调用参数（JSON）。 */
  input: z.unknown(),
  state: ToolState,
  /** 结果（JSON），state 是 done 时有。 */
  output: z.unknown().optional(),
  /** 出错说明，state 是 error 时有。 */
  error: z.string().optional(),
  /** 从开始调用到有结果用了多久（毫秒），结束时才有。 */
  durationMs: z.number().int().nonnegative().optional(),
});
export type ToolPart = z.infer<typeof ToolPart>;

/** 消息由一串片段组成，按出现的顺序排。 */
export const MessagePart = z.discriminatedUnion("type", [
  TextPart,
  ReasoningPart,
  ToolPart,
  TaskPart,
]);
export type MessagePart = z.infer<typeof MessagePart>;

/** 厂商没有返回的指标用 null，不能当成 0。 */
export const TokenUsage = z.object({
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  totalTokens: z.number().int().nonnegative().nullable(),
});
export type TokenUsage = z.infer<typeof TokenUsage>;

export const ChatMessage = z.object({
  id: z.string(),
  /** 在这个 agent 里一直往上加的序号。断线重连时靠它补缺的消息。 */
  seq: z.number().int().positive(),
  /**
   * 属于哪个会话：跟用户的主对话是 "main"；工作 agent 做主 agent 派的任务时，每个任务一个会话，id 就是 task id。
   * 工作 agent 的对话窗口里两种都显示，用这个区分。
   */
  sessionId: z.string(),
  role: ChatRole,
  parts: z.array(MessagePart),
  status: ChatStatus,
  error: ChatError.nullable(),
  /** 生成这条回复用的模型，用户消息是 null。 */
  model: z.string().nullable(),
  createdAt: z.number().int(),
  usage: TokenUsage.nullable().optional(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

// ---- 客户端 → 服务端 ----

/** 握手后发一次：我已经有到 afterSeq 的消息了，把后面的发给我。新打开的页面传 0。 */
export const ClientChatSync = z.object({
  type: z.literal("chat.sync"),
  afterSeq: z.number().int().nonnegative(),
  /** 指定任务时，从最早的消息开始分页；省略时仍返回所有会话的近期消息。 */
  sessionId: z.string().min(1).max(128).optional(),
});

/** 发一条消息。clientId 是客户端自己生成的，服务端在回显的消息里不带它，只在被拒绝时带回来。 */
export const ClientChatSend = z.object({
  type: z.literal("chat.send"),
  clientId: z.string().min(1).max(64),
  text: z.string().trim().min(1).max(20_000),
});

/** 停止正在生成的回复。 */
export const ClientChatStop = z.object({ type: z.literal("chat.stop") });

/** 重新生成最后一条回复。 */
export const ClientChatRetry = z.object({ type: z.literal("chat.retry") });

// ---- 服务端 → 客户端 ----

/** 回复 chat.sync：一批完整的消息，按 seq 从小到大。 */
export const ServerChatHistory = z.object({
  type: z.literal("chat.history"),
  messages: z.array(ChatMessage),
  sessionId: z.string().optional(),
  hasMore: z.boolean().optional(),
  error: ChatError.optional(),
});

/** 新消息出现：用户发的（回显给所有标签页），或者 agent 开始回复。 */
export const ServerChatMessage = z.object({
  type: z.literal("chat.message"),
  message: ChatMessage,
});

/**
 * 回复的新一段文字。最后一个片段是同类（kind）就往后接，不是就新开一个片段。
 * 怎么应用见 parts.ts 的 applyDelta。
 */
export const ServerChatDelta = z.object({
  type: z.literal("chat.delta"),
  messageId: z.string(),
  kind: z.enum(["text", "reasoning"]),
  text: z.string(),
});

/** 工具调用开始或有结果了：按 toolCallId 更新这个片段，没有就追加。 */
export const ServerChatTool = z.object({
  type: z.literal("chat.tool"),
  messageId: z.string(),
  part: ToolPart,
});

/** 一条回复结束。 */
export const ServerChatDone = z.object({
  type: z.literal("chat.done"),
  messageId: z.string(),
  status: z.enum(["done", "stopped", "error"]),
  error: ChatError.nullable(),
  usage: TokenUsage.nullable().optional(),
});

/** 一次 chat.send / chat.retry 没被接受（比如正在生成），什么都没存。 */
export const ServerChatRejected = z.object({
  type: z.literal("chat.rejected"),
  /** chat.send 带来的 clientId；chat.retry 是 null。 */
  clientId: z.string().nullable(),
  error: ChatError,
});

/** 一条消息被删掉了（重新生成时删掉旧回复）。所有标签页都把它去掉。 */
export const ServerChatRemoved = z.object({
  type: z.literal("chat.removed"),
  messageId: z.string(),
});
