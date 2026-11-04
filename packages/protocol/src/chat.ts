import { z } from "zod";

/**
 * 对话相关的 WebSocket 消息。跟握手、心跳走同一条连接。
 * 加这些新类型不用升协议版本：旧客户端会忽略不认识的类型。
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

export const ChatRole = z.enum(["user", "assistant"]);
export type ChatRole = z.infer<typeof ChatRole>;

/** 一条消息的状态。用户消息永远是 done。 */
export const ChatStatus = z.enum(["streaming", "done", "stopped", "error"]);
export type ChatStatus = z.infer<typeof ChatStatus>;

export const ChatMessage = z.object({
  id: z.string(),
  /** 在这个 agent 里一直往上加的序号。断线重连时靠它补缺的消息。 */
  seq: z.number().int().positive(),
  role: ChatRole,
  text: z.string(),
  status: ChatStatus,
  error: ChatError.nullable(),
  /** 生成这条回复用的模型，用户消息是 null。 */
  model: z.string().nullable(),
  createdAt: z.number().int(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

// ---- 客户端 → 服务端 ----

/** 握手后发一次：我已经有到 afterSeq 的消息了，把后面的发给我。新打开的页面传 0。 */
export const ClientChatSync = z.object({
  type: z.literal("chat.sync"),
  afterSeq: z.number().int().nonnegative(),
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
});

/** 新消息出现：用户发的（回显给所有标签页），或者 agent 开始回复。 */
export const ServerChatMessage = z.object({
  type: z.literal("chat.message"),
  message: ChatMessage,
});

/** 回复的新一段文字，追加到 messageId 那条后面。 */
export const ServerChatDelta = z.object({
  type: z.literal("chat.delta"),
  messageId: z.string(),
  text: z.string(),
});

/** 一条回复结束。 */
export const ServerChatDone = z.object({
  type: z.literal("chat.done"),
  messageId: z.string(),
  status: z.enum(["done", "stopped", "error"]),
  error: ChatError.nullable(),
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
