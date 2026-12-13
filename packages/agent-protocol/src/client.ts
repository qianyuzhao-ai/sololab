/**
 * ACP 客户端封装：基于官方 `@agentclientprotocol/sdk/unstable` 的 ClientApp。
 *
 * 为什么包一层而不是在业务里直接调 SDK：
 * 1. 统一把 `session/update` 和 `session/request_permission` 做前向兼容的轻量校验，
 *    不会因为某个 ACP Agent 新增了扩展更新类型或字段而把整条消息直接扔掉；
 * 2. 暴露与 SoloLab 需求完全对齐的强类型方法（initialize / session/* / authenticate）；
 * 3. 把 SDK 的 RequestError 与断连错误统一归一化成 AgentRpcError / AgentDisconnectedError。
 */
import {
  type ClientConnection,
  client as createClientApp,
} from "@agentclientprotocol/sdk/unstable";
import { lineTransportToStream } from "./stream.ts";
import {
  AGENT_METHODS,
  AgentDisconnectedError,
  AgentRpcError,
  type AnyMessage,
  type AuthenticateRequest,
  type AuthenticateResponse,
  type CancelNotification,
  CLIENT_METHODS,
  type CloseSessionRequest,
  type CloseSessionResponse,
  type DeleteSessionRequest,
  type DeleteSessionResponse,
  type ForkSessionRequest,
  type ForkSessionResponse,
  type InitializeRequest,
  type InitializeResponse,
  type JsonRpcId,
  type LineTransport,
  type ListSessionsRequest,
  type ListSessionsResponse,
  type LoadSessionRequest,
  type LoadSessionResponse,
  type NewSessionRequest,
  type NewSessionResponse,
  PROTOCOL_VERSION,
  type PromptRequest,
  type PromptResponse,
  RequestError,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type ResumeSessionRequest,
  type ResumeSessionResponse,
  type SendRequestOptions,
  type SessionNotification,
  type SetSessionConfigOptionRequest,
  type SetSessionConfigOptionResponse,
  type SetSessionModeRequest,
  type SetSessionModeResponse,
  type Stream,
} from "./types.ts";

export type AcpInitializeParams = Omit<InitializeRequest, "protocolVersion"> & {
  protocolVersion?: number;
};

export type PermissionHandlerContext = {
  requestId: JsonRpcId;
  signal: AbortSignal;
};

export type PermissionRequestHandler = (
  request: RequestPermissionRequest,
  context: PermissionHandlerContext,
) => Promise<RequestPermissionResponse> | RequestPermissionResponse;

export type AcpClientOptions = {
  /** 诊断用的客户端名称，默认 "sololab"。 */
  name?: string;
  /** 收到无法解析的协议行时触发。 */
  onProtocolError?: (error: Error, raw: string) => void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 轻量校验 session/update：确保有 sessionId 和 update.sessionUpdate，保留未知扩展字段。 */
function parseSessionNotification(raw: unknown): SessionNotification {
  if (!isRecord(raw) || typeof raw.sessionId !== "string" || !isRecord(raw.update)) {
    throw RequestError.invalidParams(raw, "session/update 缺少 sessionId 或 update");
  }
  if (typeof raw.update.sessionUpdate !== "string") {
    throw RequestError.invalidParams(raw, "session/update 缺少 update.sessionUpdate");
  }
  return raw as unknown as SessionNotification;
}

/** 轻量校验 session/request_permission：保留工具调用里的附加元数据。 */
function parsePermissionRequest(raw: unknown): RequestPermissionRequest {
  if (
    !isRecord(raw) ||
    typeof raw.sessionId !== "string" ||
    !isRecord(raw.toolCall) ||
    !Array.isArray(raw.options)
  ) {
    throw RequestError.invalidParams(
      raw,
      "session/request_permission 缺少 sessionId、toolCall 或 options",
    );
  }
  return raw as unknown as RequestPermissionRequest;
}

function normalizeError(error: unknown, method: string, closedReason?: string): Error {
  if (error instanceof AgentRpcError || error instanceof AgentDisconnectedError) return error;
  if (error instanceof RequestError) {
    return new AgentRpcError(error.code, error.message, error.data);
  }
  if (closedReason !== undefined) {
    return new AgentDisconnectedError(`${method} 未完成：${closedReason}`);
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/closed|disconnect|eof|abort|stream/i.test(message)) {
    return new AgentDisconnectedError(`${method} 未完成：${message}`);
  }
  return error instanceof Error ? error : new Error(message);
}

function interceptSessionUpdates(
  stream: Stream,
  onUpdate: (notification: SessionNotification) => void,
  onProtocolError: (error: Error, raw: string) => void,
): Stream {
  const tap = new TransformStream<AnyMessage, AnyMessage>({
    transform(message, controller) {
      if (
        "method" in message &&
        !("id" in message) &&
        message.method === CLIENT_METHODS.session_update
      ) {
        try {
          onUpdate(parseSessionNotification(message.params));
        } catch (error) {
          onProtocolError(
            error instanceof Error ? error : new Error(String(error)),
            JSON.stringify(message),
          );
        }
        return;
      }
      controller.enqueue(message);
    },
  });
  return {
    readable: stream.readable.pipeThrough(tap),
    writable: stream.writable,
  };
}

export class AcpClient {
  readonly #connection: ClientConnection;
  readonly #updateListeners = new Set<(notification: SessionNotification) => void>();
  readonly #closeListeners = new Set<(reason: string) => void>();
  #permissionHandler: PermissionRequestHandler | undefined;
  #closedReason: string | undefined;
  #unsubTransportClose: (() => void) | undefined;

  private constructor(
    stream: Stream,
    options: AcpClientOptions,
    subscribeTransportClose?: (listener: (reason: string) => void) => () => void,
  ) {
    const app = createClientApp({ name: options.name ?? "sololab" });

    app.onRequest(
      CLIENT_METHODS.session_request_permission,
      parsePermissionRequest,
      async ({ params, requestId, signal }) => {
        const handler = this.#permissionHandler;
        if (!handler) {
          return { outcome: { outcome: "cancelled" } };
        }
        return handler(params, { requestId, signal });
      },
    );

    const tappedStream = interceptSessionUpdates(
      stream,
      (notification) => {
        for (const listener of this.#updateListeners) listener(notification);
      },
      options.onProtocolError ?? (() => {}),
    );

    this.#connection = app.connect(tappedStream);
    if (subscribeTransportClose) {
      this.#unsubTransportClose = subscribeTransportClose((reason) => {
        this.#markClosed(reason);
      });
    }
    void this.#connection.closed.then(() => {
      this.#markClosed("ACP 连接已关闭");
    });
  }

  /** 从按行收发的 LineTransport 创建客户端（主进程 AgentBridge、测试桩均用这个）。 */
  static fromLineTransport(transport: LineTransport, options: AcpClientOptions = {}): AcpClient {
    const stream = lineTransportToStream(transport, {
      onProtocolError: options.onProtocolError,
    });
    return new AcpClient(stream, options, (listener) => transport.onClose(listener));
  }

  /** 直接从 ACP SDK 的 Stream 创建客户端（例如 ndJsonStream 或内存 Stream）。 */
  static fromStream(stream: Stream, options: AcpClientOptions = {}): AcpClient {
    return new AcpClient(stream, options);
  }

  get closed(): boolean {
    return this.#closedReason !== undefined || this.#connection.signal.aborted;
  }

  initialize(
    params: AcpInitializeParams,
    options?: SendRequestOptions,
  ): Promise<InitializeResponse> {
    const payload: InitializeRequest = {
      ...params,
      protocolVersion: params.protocolVersion ?? PROTOCOL_VERSION,
    };
    return this.#call(AGENT_METHODS.initialize, payload, options);
  }

  newSession(params: NewSessionRequest, options?: SendRequestOptions): Promise<NewSessionResponse> {
    return this.#call(AGENT_METHODS.session_new, params, options);
  }

  listSessions(
    params: ListSessionsRequest = {},
    options?: SendRequestOptions,
  ): Promise<ListSessionsResponse> {
    return this.#call(AGENT_METHODS.session_list, params, options);
  }

  loadSession(
    params: LoadSessionRequest,
    options?: SendRequestOptions,
  ): Promise<LoadSessionResponse> {
    return this.#call(AGENT_METHODS.session_load, params, options);
  }

  resumeSession(
    params: ResumeSessionRequest,
    options?: SendRequestOptions,
  ): Promise<ResumeSessionResponse> {
    return this.#call(AGENT_METHODS.session_resume, params, options);
  }

  forkSession(
    params: ForkSessionRequest,
    options?: SendRequestOptions,
  ): Promise<ForkSessionResponse> {
    return this.#call(AGENT_METHODS.session_fork, params, options);
  }

  closeSession(
    params: CloseSessionRequest,
    options?: SendRequestOptions,
  ): Promise<CloseSessionResponse> {
    return this.#call(AGENT_METHODS.session_close, params, options);
  }

  deleteSession(
    params: DeleteSessionRequest,
    options?: SendRequestOptions,
  ): Promise<DeleteSessionResponse> {
    return this.#call(AGENT_METHODS.session_delete, params, options);
  }

  prompt(params: PromptRequest, options?: SendRequestOptions): Promise<PromptResponse> {
    return this.#call(AGENT_METHODS.session_prompt, params, options);
  }

  async cancel(params: CancelNotification): Promise<void> {
    if (this.closed) throw new AgentDisconnectedError(this.#closedReason ?? "ACP 连接已关闭");
    try {
      await this.#connection.agent.notify(AGENT_METHODS.session_cancel, params);
    } catch (error) {
      throw normalizeError(error, AGENT_METHODS.session_cancel, this.#closedReason);
    }
  }

  setConfigOption(
    params: SetSessionConfigOptionRequest,
    options?: SendRequestOptions,
  ): Promise<SetSessionConfigOptionResponse> {
    return this.#call(AGENT_METHODS.session_set_config_option, params, options);
  }

  setMode(
    params: SetSessionModeRequest,
    options?: SendRequestOptions,
  ): Promise<SetSessionModeResponse> {
    return this.#call(AGENT_METHODS.session_set_mode, params, options);
  }

  authenticate(
    params: AuthenticateRequest,
    options?: SendRequestOptions,
  ): Promise<AuthenticateResponse> {
    return this.#call(AGENT_METHODS.authenticate, params, options);
  }

  /** 兜底通用 RPC 调用，便于未来扩展新方法。 */
  request<R = unknown>(method: string, params?: unknown, options?: SendRequestOptions): Promise<R> {
    return this.#call<R>(method, params, options);
  }

  /** 订阅 session/update 流式通知。 */
  onSessionUpdate(listener: (notification: SessionNotification) => void): () => void {
    this.#updateListeners.add(listener);
    return () => this.#updateListeners.delete(listener);
  }

  /** 注册 session/request_permission 处理器（同一连接只允许一个主处理器）。 */
  onPermissionRequest(handler: PermissionRequestHandler): () => void {
    this.#permissionHandler = handler;
    return () => {
      if (this.#permissionHandler === handler) this.#permissionHandler = undefined;
    };
  }

  /** 订阅连接关闭事件。如果已经关闭，会立刻异步回调一次。 */
  onClose(listener: (reason: string) => void): () => void {
    if (this.#closedReason !== undefined) {
      const reason = this.#closedReason;
      queueMicrotask(() => listener(reason));
      return () => {};
    }
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  close(reason = "客户端主动关闭"): void {
    this.#markClosed(reason);
    this.#connection.close(new AgentDisconnectedError(reason));
  }

  async #call<R>(method: string, params?: unknown, options?: SendRequestOptions): Promise<R> {
    if (this.closed) {
      throw new AgentDisconnectedError(
        `${method} 未完成：${this.#closedReason ?? "ACP 连接已关闭"}`,
      );
    }
    try {
      return await this.#connection.agent.request<R>(method, params, options);
    } catch (error) {
      throw normalizeError(error, method, this.#closedReason);
    }
  }

  #markClosed(reason: string): void {
    if (this.#closedReason !== undefined) return;
    this.#closedReason = reason;
    this.#unsubTransportClose?.();
    this.#unsubTransportClose = undefined;
    for (const listener of this.#closeListeners) listener(reason);
    this.#closeListeners.clear();
  }
}
