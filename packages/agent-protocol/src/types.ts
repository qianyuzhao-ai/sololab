/**
 * ACP（Agent Client Protocol）协议类型、错误与事件模型。
 *
 * 协议本身基于官方 `@agentclientprotocol/sdk`（v1 + unstable 中的 session/fork 等能力），
 * 这里统一导出前后端与主进程需要的类型，并补上跨进程错误序列化与中心事件定义。
 */
import {
  AGENT_METHODS,
  type AgentCapabilities,
  type AnyMessage,
  type AuthenticateRequest,
  type AuthenticateResponse,
  type AuthMethod,
  type AuthMethodId,
  type AvailableCommand,
  type AvailableCommandsUpdate,
  type CancelNotification,
  CLIENT_METHODS,
  type ClientCapabilities,
  type CloseSessionRequest,
  type CloseSessionResponse,
  type ConfigOptionUpdate,
  type ContentBlock,
  type ContentChunk,
  type CurrentModeUpdate,
  type DeleteSessionRequest,
  type DeleteSessionResponse,
  type EmbeddedResource,
  type ErrorResponse,
  type ForkSessionRequest,
  type ForkSessionResponse,
  type HttpHeader,
  type ImageContent,
  type Implementation,
  type InitializeRequest,
  type InitializeResponse,
  type JsonRpcId,
  type ListSessionsRequest,
  type ListSessionsResponse,
  type LoadSessionRequest,
  type LoadSessionResponse,
  type McpServer,
  type McpServerHttp,
  type McpServerSse,
  type McpServerStdio,
  type NewSessionRequest,
  type NewSessionResponse,
  type PermissionOption,
  type PermissionOptionId,
  type PermissionOptionKind,
  type Plan,
  type PlanEntry,
  PROTOCOL_METHODS,
  PROTOCOL_VERSION,
  type PromptCapabilities,
  type PromptRequest,
  type PromptResponse,
  RequestError,
  type RequestPermissionOutcome,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type ResourceLink,
  type ResumeSessionRequest,
  type ResumeSessionResponse,
  type SelectedPermissionOutcome,
  type SendRequestOptions,
  type SessionCapabilities,
  type SessionConfigBoolean,
  type SessionConfigOption,
  type SessionConfigOptionCategory,
  type SessionConfigSelect,
  type SessionConfigSelectGroup,
  type SessionConfigSelectOption,
  type SessionId,
  type SessionInfo,
  type SessionInfoUpdate,
  type SessionMessage,
  type SessionMessageChunk,
  type SessionMode,
  type SessionModeId,
  type SessionModeState,
  type SessionNotification,
  type SessionUpdate,
  type SetSessionConfigOptionRequest,
  type SetSessionConfigOptionResponse,
  type SetSessionModeRequest,
  type SetSessionModeResponse,
  type StateUpdate,
  type StopReason,
  type Stream,
  type SubagentCapabilities,
  type SubagentUpdate,
  type TextContent,
  type ToolCall,
  type ToolCallContent,
  type ToolCallId,
  type ToolCallLocation,
  type ToolCallStatus,
  type ToolCallUpdate,
  type ToolKind,
  type UsageUpdate,
} from "@agentclientprotocol/sdk/unstable";

export type {
  AgentCapabilities,
  AnyMessage,
  AuthenticateRequest,
  AuthenticateResponse,
  AuthMethod,
  AuthMethodId,
  AvailableCommand,
  AvailableCommandsUpdate,
  CancelNotification,
  ClientCapabilities,
  CloseSessionRequest,
  CloseSessionResponse,
  ConfigOptionUpdate,
  ContentBlock,
  ContentChunk,
  CurrentModeUpdate,
  DeleteSessionRequest,
  DeleteSessionResponse,
  EmbeddedResource,
  ErrorResponse,
  ForkSessionRequest,
  ForkSessionResponse,
  HttpHeader,
  ImageContent,
  Implementation,
  InitializeRequest,
  InitializeResponse,
  JsonRpcId,
  ListSessionsRequest,
  ListSessionsResponse,
  LoadSessionRequest,
  LoadSessionResponse,
  McpServer,
  McpServerHttp,
  McpServerSse,
  McpServerStdio,
  NewSessionRequest,
  NewSessionResponse,
  PermissionOption,
  PermissionOptionId,
  PermissionOptionKind,
  Plan,
  PlanEntry,
  PromptCapabilities,
  PromptRequest,
  PromptResponse,
  RequestPermissionOutcome,
  RequestPermissionRequest,
  RequestPermissionResponse,
  ResourceLink,
  ResumeSessionRequest,
  ResumeSessionResponse,
  SelectedPermissionOutcome,
  SendRequestOptions,
  SessionCapabilities,
  SessionConfigBoolean,
  SessionConfigOption,
  SessionConfigOptionCategory,
  SessionConfigSelect,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionId,
  SessionInfo,
  SessionInfoUpdate,
  SessionMessage,
  SessionMessageChunk,
  SessionMode,
  SessionModeId,
  SessionModeState,
  SessionNotification,
  SessionUpdate,
  SetSessionConfigOptionRequest,
  SetSessionConfigOptionResponse,
  SetSessionModeRequest,
  SetSessionModeResponse,
  StateUpdate,
  StopReason,
  Stream,
  SubagentCapabilities,
  SubagentUpdate,
  TextContent,
  ToolCall,
  ToolCallContent,
  ToolCallId,
  ToolCallLocation,
  ToolCallStatus,
  ToolCallUpdate,
  ToolKind,
  UsageUpdate,
};
export { AGENT_METHODS, CLIENT_METHODS, PROTOCOL_METHODS, PROTOCOL_VERSION, RequestError };

/** ACP 规范约定的「需要登录认证」错误码（对应 RequestError.authRequired）。 */
export const ACP_AUTH_REQUIRED_CODE = -32000;

/** 按行收发 NDJSON 的传输抽象。主进程的 AgentBridge 与测试桩都实现它。 */
export interface LineTransport {
  /** 发一条 JSON 字符串，不带换行。 */
  send(line: string): void | Promise<void>;
  /** 收到一条 JSON 字符串（不带换行）。返回取消订阅函数。 */
  onMessage(listener: (line: string) => void): () => void;
  /** 底层连接关闭（进程退出或管道断开）。 */
  onClose(listener: (reason: string) => void): () => void;
  close(): void;
}

/** ACP 服务端返回的 JSON-RPC 错误。 */
export class AgentRpcError extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "AgentRpcError";
    this.code = code;
    this.data = data;
  }
}

/** 进程未启动、管道断开、超时等非服务端协议错误。 */
export class AgentDisconnectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentDisconnectedError";
  }
}

/** 错误跨 Electron IPC 传不了类实例，拆成纯对象传输。 */
export type SerializedAgentError =
  | { kind: "rpc"; code: number; message: string; data?: unknown }
  | { kind: "disconnected"; message: string }
  | { kind: "other"; message: string };

export type AgentRequestOutcome<T = unknown> =
  | { ok: true; result: T }
  | { ok: false; error: SerializedAgentError };

export function serializeAgentError(error: unknown): SerializedAgentError {
  if (error instanceof AgentRpcError) {
    return { kind: "rpc", code: error.code, message: error.message, data: error.data };
  }
  if (error instanceof RequestError) {
    return { kind: "rpc", code: error.code, message: error.message, data: error.data };
  }
  if (error instanceof AgentDisconnectedError) {
    return { kind: "disconnected", message: error.message };
  }
  return { kind: "other", message: error instanceof Error ? error.message : String(error) };
}

export function deserializeAgentError(error: SerializedAgentError): Error {
  if (error.kind === "rpc") return new AgentRpcError(error.code, error.message, error.data);
  if (error.kind === "disconnected") return new AgentDisconnectedError(error.message);
  return new Error(error.message);
}

/** 判断是不是 ACP 的「未登录 / 需要认证」错误（兼容跨 Electron contextBridge 的 Error.name）。 */
export function isAuthRequiredError(error: unknown): boolean {
  if (error instanceof AgentRpcError || error instanceof RequestError) {
    return error.code === ACP_AUTH_REQUIRED_CODE;
  }
  if (typeof error === "object" && error !== null) {
    if ("code" in error && (error as { code?: unknown }).code === ACP_AUTH_REQUIRED_CODE) {
      return true;
    }
    if ("name" in error && (error as { name?: unknown }).name === "AgentAuthRequiredError") {
      return true;
    }
  }
  return false;
}

/** AgentCenter 连接生命周期状态。 */
export type AgentConnectionState = "idle" | "connecting" | "ready" | "closed" | "error";

/** 主进程暂存的待审批权限请求，界面刷新重连后可完整补发。 */
export type PendingPermission = {
  /** 主进程生成的唯一请求 id，避免跨重启 JSON-RPC id 撞车。 */
  requestId: string;
  sessionId: SessionId;
  toolCall: ToolCallUpdate;
  options: PermissionOption[];
  meta?: Record<string, unknown> | null;
};

/** AgentCenter 推给订阅方（界面、远程操控网关、后续 personal agent 等）的事件。 */
export type AgentEvent =
  | { kind: "sessionUpdate"; presetId?: string; notification: SessionNotification }
  | { kind: "permissionRequested"; presetId?: string; permission: PendingPermission }
  | {
      kind: "permissionResolved";
      presetId?: string;
      requestId: string;
      sessionId: SessionId;
      reason: "responded" | "cancelled" | "closed";
    }
  | { kind: "stateChanged"; presetId?: string; state: AgentConnectionState; reason?: string }
  | { kind: "authRequired"; presetId?: string; message: string; data?: unknown }
  | {
      kind: "sessionCreated";
      presetId?: string;
      sessionId: SessionId;
      cwd: string;
      origin?: "desktop" | "remote";
      configOptions?: SessionConfigOption[] | null;
      modes?: SessionModeState | null;
    }
  | {
      kind: "sessionLoadStarted";
      presetId?: string;
      sessionId: SessionId;
      cwd: string;
      origin?: "desktop" | "remote";
    }
  | {
      kind: "sessionLoadFinished";
      presetId?: string;
      sessionId: SessionId;
      cwd: string;
      origin?: "desktop" | "remote";
      configOptions?: SessionConfigOption[] | null;
      modes?: SessionModeState | null;
    }
  | {
      kind: "promptStarted";
      presetId?: string;
      sessionId: SessionId;
      turnId: string;
      origin: "desktop" | "remote";
      text: string;
      imageCount?: number;
    }
  | {
      kind: "promptFinished";
      presetId?: string;
      sessionId: SessionId;
      turnId: string;
      origin: "desktop" | "remote";
      ok: boolean;
      stopReason?: StopReason;
      error?: string;
      cancelled?: boolean;
    };
