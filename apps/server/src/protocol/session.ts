/**
 * 协议转换层：一条 WebSocket 连接上的握手和消息处理。
 *
 * 这里是纯函数，不碰 Durable Object、不碰网络，方便单元测试。
 * AgentDO 收到消息后交给 handleClientFrame，再把返回的回复发出去。
 *
 * 以后接 SDK（AIChatAgent）时，SDK 吐出来的东西也在这一层翻译成我们的协议。
 */
import {
  type ClientApp,
  type ClientMessage,
  decodeClientMessage,
  PROTOCOL_VERSION,
  type ServerMessage,
} from "@sololab/protocol";

/** 一条连接的会话状态，存在连接上，DO 休眠后醒来也还在。 */
export type SessionState =
  | { phase: "awaiting_hello"; desktop?: boolean }
  | {
      phase: "ready";
      protocol: number;
      app: ClientApp;
      appVersion: string;
      desktop?: boolean;
      deviceId?: string;
      deviceSynced?: boolean;
    };

export const INITIAL_SESSION: SessionState = { phase: "awaiting_hello" };

/** 服务端支持哪些协议版本。 */
export interface ProtocolPolicy {
  /** 服务端当前说的版本。 */
  current: number;
  /** 最低还支持的版本，比它老的客户端要求更新。 */
  minSupported: number;
}

/** 要求关闭连接时用的关闭码。4000–4999 是留给应用自定义的。 */
export const CLOSE_UPGRADE_REQUIRED = 4426; // 借用 HTTP 426 Upgrade Required 的意思

/** 对话相关的客户端消息。握手、心跳由这一层处理，对话消息转交给 AgentDO。 */
export type ChatClientMessage = Extract<ClientMessage, { type: `chat.${string}` }>;
/** 用户级事件的客户端消息，转交给 UserDO。 */
export type UserClientMessage = Extract<
  ClientMessage,
  { type: `user.${string}` | `device.${string}` | `local.${string}` }
>;

export interface FrameResult {
  state: SessionState;
  replies: ServerMessage[];
  close?: { code: number; reason: string };
  /** 握手后的业务消息：这一层不处理，交给调用方（AgentDO 处理 chat.*，UserDO 处理 user.*）。 */
  forward?: ChatClientMessage | UserClientMessage;
}

/**
 * 从环境变量读协议策略。
 * MIN_PROTOCOL_VERSION 没配就默认等于当前版本。
 * 配错了（不是正整数，或者比当前版本还高）直接抛错，宁可启动失败也别悄悄放错版本进来。
 */
export function readProtocolPolicy(minProtocolVar: string | undefined): ProtocolPolicy {
  const current = PROTOCOL_VERSION;
  if (minProtocolVar === undefined || minProtocolVar === "") {
    return { current, minSupported: current };
  }
  const minSupported = Number(minProtocolVar);
  if (!Number.isInteger(minSupported) || minSupported < 1 || minSupported > current) {
    throw new Error(
      `MIN_PROTOCOL_VERSION 配置错误：${minProtocolVar}（必须是 1 到 ${current} 之间的整数）`,
    );
  }
  return { current, minSupported };
}

/**
 * 处理客户端发来的一帧。
 *
 * @param raw 收到的文本；二进制帧传 null
 * @param now 当前时间（毫秒），从外面传进来方便测试
 */
export function handleClientFrame(
  state: SessionState,
  raw: string | null,
  policy: ProtocolPolicy,
  now: number,
): FrameResult {
  if (raw === null) {
    return reply(state, error("bad_message", "只接受文本帧"));
  }

  const decoded = decodeClientMessage(raw);

  if (!decoded.ok) {
    if (decoded.reason === "unknown_type") {
      // 客户端比服务端新，发了我们还不认识的消息。
      // 握手前不认识的消息一律要求先握手；握手后就忽略，不报错。
      return state.phase === "awaiting_hello"
        ? reply(state, error("handshake_required", "请先发送 hello"))
        : { state, replies: [] };
    }
    return reply(state, error("bad_message", decoded.error));
  }

  const message = decoded.message;

  switch (message.type) {
    case "hello": {
      if (message.protocol < policy.minSupported) {
        return {
          state: INITIAL_SESSION,
          replies: [{ type: "upgrade_required", minProtocol: policy.minSupported }],
          close: { code: CLOSE_UPGRADE_REQUIRED, reason: "upgrade required" },
        };
      }
      // 客户端比服务端新时，按服务端的版本说话。
      // 正常发布顺序是先部署服务端再发 App，这种情况只会短暂出现。
      const protocol = Math.min(message.protocol, policy.current);
      return reply(
        {
          phase: "ready",
          protocol,
          app: message.app,
          appVersion: message.appVersion,
          ...(state.desktop ? { desktop: true } : {}),
        },
        { type: "hello_ok", protocol, serverTime: now },
      );
    }

    case "ping": {
      if (state.phase !== "ready") {
        return reply(state, error("handshake_required", "请先发送 hello"));
      }
      return reply(state, {
        type: "pong",
        id: message.id,
        sentAt: message.sentAt,
        serverTime: now,
      });
    }

    case "chat.sync":
    case "chat.send":
    case "chat.stop":
    case "chat.retry":
    case "device.hello":
    case "device.tools":
    case "local.confirm":
    case "local.result":
    case "user.sync": {
      if (state.phase !== "ready") {
        return reply(state, error("handshake_required", "请先发送 hello"));
      }
      return { state, replies: [], forward: message };
    }
  }
}

function reply(state: SessionState, message: ServerMessage): FrameResult {
  return { state, replies: [message] };
}

function error(code: "bad_message" | "handshake_required", message: string): ServerMessage {
  return { type: "error", code, message };
}
