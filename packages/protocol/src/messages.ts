import { z } from "zod";
import {
  ClientChatRetry,
  ClientChatSend,
  ClientChatStop,
  ClientChatSync,
  ServerChatDelta,
  ServerChatDone,
  ServerChatHistory,
  ServerChatMessage,
  ServerChatRejected,
  ServerChatRemoved,
  ServerChatTool,
} from "./chat.ts";
import {
  DeviceHello,
  DeviceTools,
  LocalCall,
  LocalCancel,
  LocalConfirm,
  LocalResult,
} from "./devices.ts";
import {
  ClientUserSync,
  ServerUserActivity,
  ServerUserChanged,
  ServerUserSnapshot,
  ServerUserTask,
} from "./user-events.ts";

// ---------------------------------------------------------------------------
// 公共字段
// ---------------------------------------------------------------------------

/** 客户端是哪一端。服务端可以据此做兼容处理或统计。 */
export const ClientApp = z.enum(["web", "macos", "ios", "ipados"]);
export type ClientApp = z.infer<typeof ClientApp>;

/** 协议版本号：正整数。 */
const ProtocolVersion = z.number().int().positive();

/** 毫秒时间戳。 */
const Timestamp = z.number().int().nonnegative();

// ---------------------------------------------------------------------------
// 客户端 → 服务端
// ---------------------------------------------------------------------------

/**
 * 握手：WebSocket 连上后客户端发的第一条消息。
 * 服务端靠它判断这个客户端说的是哪个版本的协议。
 */
export const ClientHello = z.object({
  type: z.literal("hello"),
  protocol: ProtocolVersion,
  app: ClientApp,
  /** App 自己的版本号，比如 "1.2.0"。用来排查问题，不参与协议判断。 */
  appVersion: z.string().min(1).max(32),
});
export type ClientHello = z.infer<typeof ClientHello>;

/** 心跳：确认连接还活着，顺便量一下往返延迟。 */
export const ClientPing = z.object({
  type: z.literal("ping"),
  /** 客户端自己生成的 id，服务端在 pong 里原样带回来，用来配对。 */
  id: z.string().min(1).max(64),
  sentAt: Timestamp,
});
export type ClientPing = z.infer<typeof ClientPing>;

export const ClientMessage = z.discriminatedUnion("type", [
  ClientHello,
  ClientPing,
  ClientChatSync,
  ClientChatSend,
  ClientChatStop,
  ClientChatRetry,
  ClientUserSync,
  DeviceHello,
  DeviceTools,
  LocalConfirm,
  LocalResult,
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

// ---------------------------------------------------------------------------
// 服务端 → 客户端
// ---------------------------------------------------------------------------

/** 握手成功。protocol 是双方接下来实际使用的版本。 */
export const ServerHelloOk = z.object({
  type: z.literal("hello_ok"),
  protocol: ProtocolVersion,
  serverTime: Timestamp,
});
export type ServerHelloOk = z.infer<typeof ServerHelloOk>;

/**
 * 客户端的协议版本太老，服务端已经不支持了。
 * 客户端收到后应该提示用户去更新 App，而不是直接报错。
 */
export const ServerUpgradeRequired = z.object({
  type: z.literal("upgrade_required"),
  /** 服务端目前最低支持的协议版本。 */
  minProtocol: ProtocolVersion,
});
export type ServerUpgradeRequired = z.infer<typeof ServerUpgradeRequired>;

/** 心跳回复。 */
export const ServerPong = z.object({
  type: z.literal("pong"),
  /** 原样带回 ping 的 id。 */
  id: z.string().min(1).max(64),
  /** 原样带回 ping 的 sentAt，客户端用它算往返延迟。 */
  sentAt: Timestamp,
  serverTime: Timestamp,
});
export type ServerPong = z.infer<typeof ServerPong>;

/** 通用错误码。以后按需要往里加，加新值不用升协议版本。 */
export const ErrorCode = z.enum([
  /** 消息格式不对，解析失败。 */
  "bad_message",
  /** 还没握手就发了别的消息。 */
  "handshake_required",
  /** 服务端内部出错。 */
  "internal",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ServerError = z.object({
  type: z.literal("error"),
  code: ErrorCode,
  /** 给开发者看的说明，不直接展示给用户。 */
  message: z.string(),
});
export type ServerError = z.infer<typeof ServerError>;

export const ServerMessage = z.discriminatedUnion("type", [
  ServerHelloOk,
  ServerUpgradeRequired,
  ServerPong,
  ServerError,
  ServerChatHistory,
  ServerChatMessage,
  ServerChatDelta,
  ServerChatTool,
  ServerChatDone,
  ServerChatRejected,
  ServerChatRemoved,
  ServerUserSnapshot,
  ServerUserActivity,
  ServerUserChanged,
  ServerUserTask,
  LocalCall,
  LocalCancel,
]);
export type ServerMessage = z.infer<typeof ServerMessage>;
