/**
 * Codex 中心的「替身」：Electron 里界面用它，调用全部转给主进程里的 Codex 中心。
 *
 * 为什么要中心：全应用只跑一份 app-server，界面是它的第一个使用方，以后 personal agent 是第二个。
 * 真正的 CodexClient 放在主进程（apps/desktop/src/main/codex-center.ts），界面这边只是转发。
 *
 * 替身跟 CodexClient 实现同一个 CodexConnection 接口，界面代码不用区分是哪一种。
 * 它不依赖 Electron，只认一个 CodexCenterPort：发请求、回服务端请求、收事件。
 */
import type {
  ClientInfo,
  InitializeResponse,
  RequestId,
  ServerNotification,
  ServerRequest,
} from "../generated/index.ts";
import {
  type ClientMethod,
  type CodexConnection,
  CodexDisconnectedError,
  CodexError,
  INTERNAL_ERROR,
  METHOD_NOT_FOUND,
  type NotificationMethod,
  type NotificationParams,
  type ParamsOf,
  type ServerReply,
  type ServerRequestMethod,
  type ServerRequestParams,
} from "./client.ts";

/** 中心推给使用方的事件。按发生顺序排，一批一批送。 */
export type CenterEvent =
  | { kind: "notification"; notification: ServerNotification }
  | { kind: "serverRequest"; request: ServerRequest }
  /** app-server 断了。中心会自己重启，重启好了再发 ready。 */
  | { kind: "closed"; reason: string }
  | { kind: "ready" };

/** 错误跨进程传不了类型，拆成普通对象，到那边再拼回来。 */
export type SerializedError =
  | { kind: "codex"; code: number; message: string; data?: unknown }
  | { kind: "disconnected"; message: string }
  | { kind: "other"; message: string };

export type RequestOutcome = { ok: true; result: unknown } | { ok: false; error: SerializedError };

export interface CodexCenterPort {
  /** 确保中心已经拉起 app-server 并握完手，返回握手结果。 */
  connect(): Promise<InitializeResponse>;
  request(method: string, params: unknown): Promise<RequestOutcome>;
  /** 回答服务端请求（审批、提问）。 */
  respond(id: RequestId, reply: ServerReply): Promise<void>;
  /** 订阅中心的事件。订阅时，中心会把还没人回答的服务端请求重新发一遍。 */
  onEvents(listener: (events: CenterEvent[]) => void): () => void;
}

export function serializeError(error: unknown): SerializedError {
  if (error instanceof CodexError) {
    return { kind: "codex", code: error.code, message: error.message, data: error.data };
  }
  if (error instanceof CodexDisconnectedError)
    return { kind: "disconnected", message: error.message };
  return { kind: "other", message: error instanceof Error ? error.message : String(error) };
}

export function deserializeError(error: SerializedError): Error {
  if (error.kind === "codex") return new CodexError(error.code, error.message, error.data);
  if (error.kind === "disconnected") return new CodexDisconnectedError(error.message);
  return new Error(error.message);
}

/**
 * 没有 handler 的服务端请求等多久再回「方法不存在」。
 * 页面刚刷新时，中心会马上补发还没回答的审批，这时界面的审批组件可能还没挂上。
 * 等一会儿，等它注册了 handler 再交给它；真没人处理，才回「方法不存在」，不让 Codex 一直干等。
 */
export const UNHANDLED_WAIT_MS = 5000;

type NotificationListener = (params: unknown) => void;
type ServerRequestHandler = (params: unknown, id: RequestId) => unknown | Promise<unknown>;

export class RemoteCodexClient implements CodexConnection {
  readonly #port: CodexCenterPort;
  readonly #initialized: InitializeResponse;
  readonly #listeners = new Map<string, Set<NotificationListener>>();
  readonly #anyListeners = new Set<(notification: ServerNotification) => void>();
  readonly #requestListeners = new Set<(request: ServerRequest) => void>();
  readonly #handlers = new Map<string, ServerRequestHandler>();
  readonly #closeListeners = new Set<(reason: string) => void>();
  /** 已经交给界面处理、还没回的服务端请求。中心重发同一个请求时不重复处理。 */
  readonly #answering = new Set<RequestId>();
  /** 还没有 handler 的服务端请求，等 handler 注册，或者超时。 */
  readonly #waiting = new Map<
    RequestId,
    { request: ServerRequest; timer: ReturnType<typeof setTimeout> }
  >();
  readonly #unsubscribe: () => void;
  #closed: string | undefined;

  private constructor(port: CodexCenterPort, initialized: InitializeResponse) {
    this.#port = port;
    this.#initialized = initialized;
    this.#unsubscribe = port.onEvents((events) => {
      for (const event of events) this.#receive(event);
    });
  }

  /** 先订阅再连接，免得漏掉连接时补发的审批。 */
  static async connect(port: CodexCenterPort): Promise<RemoteCodexClient> {
    const buffered: CenterEvent[] = [];
    const stopBuffering = port.onEvents((events) => buffered.push(...events));
    try {
      const initialized = await port.connect();
      const client = new RemoteCodexClient(port, initialized);
      for (const event of buffered) client.#receive(event);
      return client;
    } finally {
      stopBuffering();
    }
  }

  /** 中心已经握过手了，直接给握手结果。 */
  initialize(_clientInfo: ClientInfo): Promise<InitializeResponse> {
    return Promise.resolve(this.#initialized);
  }

  async request<R = unknown, M extends ClientMethod = ClientMethod>(
    method: M,
    params: ParamsOf<M>,
  ): Promise<R> {
    if (this.#closed) throw new CodexDisconnectedError(this.#closed);
    let outcome: RequestOutcome;
    try {
      outcome = await this.#port.request(method, params);
    } catch (error) {
      throw new CodexDisconnectedError(error instanceof Error ? error.message : String(error));
    }
    if (!outcome.ok) throw deserializeError(outcome.error);
    return outcome.result as R;
  }

  /** 界面不发通知（握手后的 initialized 由中心发）。保留这个方法只是为了接口一致。 */
  notify(): void {}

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

  onAny(listener: (notification: ServerNotification) => void): () => void {
    this.#anyListeners.add(listener);
    return () => this.#anyListeners.delete(listener);
  }

  onServerRequest(listener: (request: ServerRequest) => void): () => void {
    this.#requestListeners.add(listener);
    return () => this.#requestListeners.delete(listener);
  }

  handle<M extends ServerRequestMethod>(
    method: M,
    handler: (params: ServerRequestParams<M>, id: RequestId) => unknown | Promise<unknown>,
  ): () => void {
    this.#handlers.set(method, handler as ServerRequestHandler);
    // 之前到了、正在等 handler 的同类请求，现在交给它。
    for (const [id, waiting] of this.#waiting) {
      if (waiting.request.method !== method) continue;
      clearTimeout(waiting.timer);
      this.#waiting.delete(id);
      void this.#run(waiting.request);
    }
    return () => {
      if (this.#handlers.get(method) === handler) this.#handlers.delete(method);
    };
  }

  /** app-server 断了，或者这个替身被关掉。 */
  onClose(listener: (reason: string) => void): () => void {
    if (this.#closed) {
      const reason = this.#closed;
      queueMicrotask(() => listener(reason));
    } else this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  get closed(): boolean {
    return this.#closed !== undefined;
  }

  /** 只断开这个替身，不停中心里的 app-server。 */
  close(): void {
    this.#shutdown("客户端主动关闭");
  }

  #receive(event: CenterEvent): void {
    if (this.#closed) return;
    switch (event.kind) {
      case "notification": {
        const { notification } = event;
        if (notification.method === "serverRequest/resolved") {
          const id = notification.params.requestId;
          this.#answering.delete(id);
          clearTimeout(this.#waiting.get(id)?.timer);
          this.#waiting.delete(id);
        }
        for (const listener of this.#anyListeners) listener(notification);
        const set = this.#listeners.get(notification.method);
        if (set) {
          for (const listener of set) listener((notification as { params?: unknown }).params);
        }
        return;
      }
      case "serverRequest":
        this.#answer(event.request);
        return;
      case "closed":
        this.#shutdown(event.reason);
        return;
      case "ready":
        return;
    }
  }

  #answer(request: ServerRequest): void {
    if (this.#answering.has(request.id) || this.#waiting.has(request.id)) return;
    for (const listener of this.#requestListeners) listener(request);
    if (this.#handlers.has(request.method)) {
      void this.#run(request);
      return;
    }
    const timer = setTimeout(() => {
      if (!this.#waiting.delete(request.id) || this.#closed) return;
      void this.#port
        .respond(request.id, {
          error: { code: METHOD_NOT_FOUND, message: `没有处理 ${request.method}` },
        })
        .catch(() => {});
    }, UNHANDLED_WAIT_MS);
    this.#waiting.set(request.id, { request, timer });
  }

  async #run(request: ServerRequest): Promise<void> {
    const handler = this.#handlers.get(request.method);
    if (!handler) return;
    this.#answering.add(request.id);
    let reply: ServerReply;
    try {
      reply = { result: (await handler(request.params, request.id)) ?? {} };
    } catch (error) {
      reply = { error: { code: INTERNAL_ERROR, message: (error as Error).message } };
    }
    if (!this.#answering.delete(request.id) || this.#closed) return;
    await this.#port.respond(request.id, reply).catch(() => {});
  }

  #shutdown(reason: string): void {
    if (this.#closed) return;
    this.#closed = reason;
    this.#unsubscribe();
    this.#answering.clear();
    for (const { timer } of this.#waiting.values()) clearTimeout(timer);
    this.#waiting.clear();
    for (const listener of this.#closeListeners) listener(reason);
    this.#closeListeners.clear();
  }
}
