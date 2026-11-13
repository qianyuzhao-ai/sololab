/**
 * Codex app-server 的 JSON-RPC 客户端。
 *
 * app-server 用的是去掉了 "jsonrpc" 字段的 JSON-RPC 2.0：一行一条 JSON。
 * 消息分四种：
 * - 我们发请求（有 id 和 method），它回响应（同一个 id，带 result 或 error）；
 * - 我们发通知（只有 method），比如握手后的 initialized；
 * - 它发通知（只有 method），比如流式文字、命令输出、diff；
 * - 它发请求（有 id 和 method），比如「这条命令能跑吗」，我们要回响应。
 *
 * 这里不关心消息怎么送达：测试和脚本里走 node-transport.ts，
 * Mac App 里走主进程的 CodexBridge（apps/desktop/src/main/codex-bridge.ts）。所以客户端只认 CodexTransport。
 */
import type {
  ClientInfo,
  ClientNotification,
  ClientRequest,
  InitializeResponse,
  RequestId,
  ServerNotification,
  ServerRequest,
} from "../generated/index.ts";

export interface CodexTransport {
  /** 发一条消息。message 是一个 JSON 对象的字符串，不带换行。 */
  send(message: string): void;
  /** 收到一条消息（同样不带换行）。返回取消订阅的函数。 */
  onMessage(listener: (message: string) => void): () => void;
  /** 连接断了（进程退出、管道关闭）。 */
  onClose(listener: (reason: string) => void): () => void;
  close(): void;
}

export type ClientMethod = ClientRequest["method"];
export type ParamsOf<M extends ClientMethod> = Extract<ClientRequest, { method: M }>["params"];
export type NotificationMethod = ServerNotification["method"];
export type NotificationParams<M extends NotificationMethod> = Extract<
  ServerNotification,
  { method: M }
>["params"];
export type ServerRequestMethod = ServerRequest["method"];
export type ServerRequestParams<M extends ServerRequestMethod> = Extract<
  ServerRequest,
  { method: M }
>["params"];

/** 服务端回的错误。code 照 JSON-RPC：-32601 方法不存在，-32001 服务端忙（要退避重试）。 */
export class CodexError extends Error {
  readonly code: number;
  readonly data: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "CodexError";
    this.code = code;
    this.data = data;
  }
}

/** 连接断了、超时这类不是服务端回的错。 */
export class CodexDisconnectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CodexDisconnectedError";
  }
}

export type CodexClientOptions = {
  /** 请求多久没回就算超时，默认 60 秒。0 表示不限。turn/start 只是开个头，会很快回。 */
  timeoutMs?: number;
  /** 收到解析不了的消息时调用，方便排查。默认忽略。 */
  onProtocolError?: (error: Error, raw: string) => void;
};

type Pending = {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | undefined;
};

/** 回给服务端请求的内容：要么 result，要么 error。 */
export type ServerReply = { result: unknown } | { error: { code: number; message: string } };
type ServerRequestHandler = (params: unknown, id: RequestId) => unknown | Promise<unknown>;
type NotificationListener = (params: unknown) => void;
type AnyNotificationListener = (notification: ServerNotification) => void;

export const METHOD_NOT_FOUND = -32601;
export const INTERNAL_ERROR = -32603;

/**
 * 用 Codex 的一方依赖的接口。CodexClient 直接连 app-server；
 * Electron 里界面拿到的是 RemoteCodexClient（center.ts），把调用转给主进程里的 Codex 中心。
 */
export interface CodexConnection {
  initialize(clientInfo: ClientInfo): Promise<InitializeResponse>;
  request<R = unknown, M extends ClientMethod = ClientMethod>(
    method: M,
    params: ParamsOf<M>,
  ): Promise<R>;
  notify(method: ClientNotification["method"]): void;
  on<M extends NotificationMethod>(
    method: M,
    listener: (params: NotificationParams<M>) => void,
  ): () => void;
  onAny(listener: (notification: ServerNotification) => void): () => void;
  onServerRequest(listener: (request: ServerRequest) => void): () => void;
  handle<M extends ServerRequestMethod>(
    method: M,
    handler: (params: ServerRequestParams<M>, id: RequestId) => unknown | Promise<unknown>,
  ): () => void;
  readonly closed: boolean;
  close(): void;
}

export class CodexClient implements CodexConnection {
  readonly #transport: CodexTransport;
  readonly #timeoutMs: number;
  readonly #onProtocolError: (error: Error, raw: string) => void;
  readonly #pending = new Map<RequestId, Pending>();
  readonly #listeners = new Map<string, Set<NotificationListener>>();
  readonly #anyListeners = new Set<AnyNotificationListener>();
  readonly #requestListeners = new Set<(request: ServerRequest) => void>();
  readonly #handlers = new Map<string, ServerRequestHandler>();
  #fallback: ((request: ServerRequest) => unknown | Promise<unknown>) | undefined;
  readonly #unanswered = new Map<RequestId, symbol>();
  readonly #unsubscribe: (() => void)[];
  #nextId = 1;
  #closed: string | undefined;

  constructor(transport: CodexTransport, options: CodexClientOptions = {}) {
    this.#transport = transport;
    this.#timeoutMs = options.timeoutMs ?? 60_000;
    this.#onProtocolError = options.onProtocolError ?? (() => {});
    this.#unsubscribe = [
      transport.onMessage((raw) => this.#receive(raw)),
      transport.onClose((reason) => this.#shutdown(reason)),
    ];
  }

  /** 握手：先发 initialize，再发 initialized 通知。之前发别的请求，服务端会拒绝。 */
  async initialize(clientInfo: ClientInfo): Promise<InitializeResponse> {
    const result = await this.request<InitializeResponse>("initialize", {
      clientInfo,
      capabilities: null,
    });
    this.notify("initialized");
    return result;
  }

  /**
   * 发请求，等响应。R 是响应的类型，生成的类型里按方法名找，比如 thread/start 对应 ThreadStartResponse。
   */
  request<R = unknown, M extends ClientMethod = ClientMethod>(
    method: M,
    params: ParamsOf<M>,
  ): Promise<R> {
    if (this.#closed) return Promise.reject(new CodexDisconnectedError(this.#closed));
    const id = this.#nextId++;
    return new Promise<R>((resolve, reject) => {
      const timer =
        this.#timeoutMs > 0
          ? setTimeout(() => {
              this.#pending.delete(id);
              reject(new CodexDisconnectedError(`${method} 超过 ${this.#timeoutMs}ms 没有响应`));
            }, this.#timeoutMs)
          : undefined;
      this.#pending.set(id, {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      this.#send({ id, method, params });
    });
  }

  notify(method: ClientNotification["method"]): void {
    if (this.#closed) return;
    this.#send({ method });
  }

  /** 订阅一种通知，比如 item/agentMessage/delta。返回取消订阅的函数。 */
  on<M extends NotificationMethod>(
    method: M,
    listener: (params: NotificationParams<M>) => void,
  ): () => void {
    let set = this.#listeners.get(method);
    if (!set) {
      set = new Set();
      this.#listeners.set(method, set);
    }
    const wrapped = listener as NotificationListener;
    set.add(wrapped);
    return () => set.delete(wrapped);
  }

  /** 订阅所有通知，适合记日志或者整条存下来。 */
  onAny(listener: AnyNotificationListener): () => void {
    this.#anyListeners.add(listener);
    return () => this.#anyListeners.delete(listener);
  }

  /** 观察服务端请求，不接管审批或回复。 */
  onServerRequest(listener: (request: ServerRequest) => void): () => void {
    this.#requestListeners.add(listener);
    return () => this.#requestListeners.delete(listener);
  }

  /**
   * 处理服务端发来的请求，比如 item/commandExecution/requestApproval。
   * handler 的返回值就是回给服务端的 result；抛错就回 error。
   * 一种方法只能有一个 handler。没注册的方法，一律回「方法不存在」，不让服务端干等。
   */
  handle<M extends ServerRequestMethod>(
    method: M,
    handler: (params: ServerRequestParams<M>, id: RequestId) => unknown | Promise<unknown>,
  ): () => void {
    this.#handlers.set(method, handler as ServerRequestHandler);
    return () => {
      if (this.#handlers.get(method) === handler) this.#handlers.delete(method);
    };
  }

  /**
   * 没有专门 handler 的服务端请求都交给它。Codex 中心用它把所有审批、提问转给界面。
   * 只能有一个；设了它以后，没注册的方法不再自动回「方法不存在」。
   */
  handleAny(handler: (request: ServerRequest) => unknown | Promise<unknown>): () => void {
    this.#fallback = handler;
    return () => {
      if (this.#fallback === handler) this.#fallback = undefined;
    };
  }

  get closed(): boolean {
    return this.#closed !== undefined;
  }

  close(): void {
    this.#shutdown("客户端主动关闭");
    this.#transport.close();
  }

  #send(message: object): void {
    this.#transport.send(JSON.stringify(message));
  }

  #receive(raw: string): void {
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("不是 JSON 对象");
      }
      message = parsed as Record<string, unknown>;
    } catch (error) {
      this.#onProtocolError(error as Error, raw);
      return;
    }

    const id = message.id as RequestId | undefined;
    const method = typeof message.method === "string" ? message.method : undefined;

    if (method !== undefined && id !== undefined) {
      const request = { id, method, params: message.params } as ServerRequest;
      for (const listener of this.#requestListeners) listener(request);
      void this.#answer(id, method, message.params);
    } else if (method !== undefined) {
      this.#dispatch({ method, params: message.params } as ServerNotification);
    } else if (id !== undefined) {
      this.#settle(id, message);
    } else {
      this.#onProtocolError(new Error("既没有 id 也没有 method"), raw);
    }
  }

  #settle(id: RequestId, message: Record<string, unknown>): void {
    const pending = this.#pending.get(id);
    if (!pending) return; // 已经超时或者客户端关了，晚到的响应直接丢掉。
    this.#pending.delete(id);
    if (pending.timer) clearTimeout(pending.timer);
    const error = message.error as { code?: number; message?: string; data?: unknown } | undefined;
    if (error) {
      pending.reject(
        new CodexError(error.code ?? INTERNAL_ERROR, error.message ?? "未知错误", error.data),
      );
    } else {
      pending.resolve(message.result);
    }
  }

  #dispatch(notification: ServerNotification): void {
    if (notification.method === "serverRequest/resolved") {
      this.#unanswered.delete(notification.params.requestId);
    }
    for (const listener of this.#anyListeners) listener(notification);
    const set = this.#listeners.get(notification.method);
    if (!set) return;
    for (const listener of set) listener((notification as { params?: unknown }).params);
  }

  async #answer(id: RequestId, method: string, params: unknown): Promise<void> {
    const fallback = this.#fallback;
    const handler: ServerRequestHandler | undefined =
      this.#handlers.get(method) ??
      (fallback && ((params, id) => fallback({ id, method, params } as ServerRequest)));
    if (!handler) {
      this.#reply(id, { error: { code: METHOD_NOT_FOUND, message: `没有处理 ${method}` } });
      return;
    }
    const request = Symbol();
    this.#unanswered.set(id, request);
    let reply: ServerReply;
    try {
      const result = await handler(params, id);
      reply = { result: result ?? {} };
    } catch (error) {
      // handler 抛 CodexError 时保留它的 code（比如界面那边回的「方法不存在」）。
      const code = error instanceof CodexError ? error.code : INTERNAL_ERROR;
      reply = { error: { code, message: (error as Error).message } };
    }
    if (this.#unanswered.get(id) !== request) return;
    this.#unanswered.delete(id);
    this.#reply(id, reply);
  }

  #reply(id: RequestId, body: ServerReply) {
    if (this.#closed) return;
    this.#send({ id, ...body });
  }

  #shutdown(reason: string): void {
    if (this.#closed) return;
    this.#closed = reason;
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    for (const pending of this.#pending.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(new CodexDisconnectedError(`${pending.method} 未完成：${reason}`));
    }
    this.#pending.clear();
    this.#unanswered.clear();
    this.#requestListeners.clear();
  }
}
