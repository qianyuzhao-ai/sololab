/**
 * Codex 中心：全应用只有一份 app-server，所有 Codex 会话都经过这里。
 *
 * 界面是第一个使用方（经 IPC，见 index.ts），以后 personal agent 是第二个（直接在主进程里调）。
 * 两边看到的是同一份 app-server，不会各起一份互相抢。
 *
 * 中心负责：
 * - 拉起 app-server、握手；
 * - 转发请求和通知；
 * - 服务端请求（审批、提问）先存着，推给订阅方，等人回答。审批永远交给人。
 *   界面刷新了也不丢：重新订阅时会把还没回答的再发一遍；
 * - 记下每个会话是谁发起的；
 * - app-server 意外退出时自动重启（退避，最多连续 5 次）。
 */
import {
  type CenterEvent,
  type ClientInfo,
  type ClientMethod,
  CodexClient,
  CodexError,
  type CodexTransport,
  type InitializeResponse,
  type RequestId,
  type ServerReply,
  type ServerRequest,
} from "@sololab/codex-protocol";
import { CodexBridge, type Launch } from "./codex-bridge.ts";
import type { ThreadOrigin, ThreadOrigins } from "./thread-origins.ts";

/** 意外退出后的重启间隔。用完了就不再自动重启，等用户手动重连。 */
const RESTART_DELAYS_MS = [500, 1000, 2000, 4000, 8000];
/** 跑了这么久才退出，就不算「连续崩溃」，重启次数从头算。 */
const STABLE_MS = 60_000;

type Pending = {
  request: ServerRequest;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
};

export type CodexCenterOptions = {
  launch: () => Promise<Launch>;
  clientInfo: ClientInfo;
  origins: ThreadOrigins;
  /** 测试用：换掉重启间隔和「稳定」的时长。 */
  restartDelaysMs?: number[];
  stableMs?: number;
};

export class CodexCenter {
  readonly #options: CodexCenterOptions;
  readonly #bridge: CodexBridge;
  readonly #listeners = new Set<(event: CenterEvent) => void>();
  readonly #pending = new Map<RequestId, Pending>();
  /** 当前这份 app-server 对应的传输，bridge 的消息和关闭都转给它。 */
  #transport: { messages: Set<(line: string) => void>; closes: Set<(reason: string) => void> } = {
    messages: new Set(),
    closes: new Set(),
  };
  #client: CodexClient | undefined;
  #ready: Promise<InitializeResponse> | undefined;
  #startedAt = 0;
  #restartAttempts = 0;
  #restartTimer: NodeJS.Timeout | undefined;
  /** 是我们自己停的（重启、退出），不算崩溃。 */
  #stopping = false;
  #shuttingDown = false;

  constructor(options: CodexCenterOptions) {
    this.#options = options;
    this.#bridge = new CodexBridge({
      onMessage: (line) => {
        for (const listener of this.#transport.messages) listener(line);
      },
      onClose: (reason) => this.#onClosed(reason),
    });
  }

  /** 确保 app-server 在跑、握过手。并发调用共用同一次启动。 */
  ready(): Promise<InitializeResponse> {
    if (this.#shuttingDown) return Promise.reject(new Error("SoloLab 正在退出"));
    this.#ready ??= this.#start().catch((error: unknown) => {
      this.#ready = undefined;
      throw error;
    });
    return this.#ready;
  }

  /**
   * 发请求。origin 是发起方：界面发的是 user，以后 agent 发的是 agent。
   * 新建、分叉会话成功后，记下这个会话的发起方。
   */
  async request(method: string, params: unknown, origin: ThreadOrigin = "user"): Promise<unknown> {
    await this.ready();
    const client = this.#client;
    if (!client) throw new Error("Codex 没有运行");
    const result = await client.request(method as ClientMethod, params as never);
    if (method === "thread/start" || method === "thread/fork") {
      const id = (result as { thread?: { id?: unknown } } | null)?.thread?.id;
      if (typeof id === "string") await this.#options.origins.record(id, origin).catch(() => {});
    }
    return result;
  }

  /** 回答服务端请求。已经被别处回答、或者已经失效的，直接忽略。 */
  respond(id: RequestId, reply: ServerReply): void {
    const pending = this.#pending.get(id);
    if (!pending) return;
    this.#pending.delete(id);
    if ("result" in reply) pending.resolve(reply.result);
    else pending.reject(new CodexError(reply.error.code, reply.error.message));
  }

  /** 订阅事件。订阅时先把还没人回答的服务端请求补发一遍。 */
  subscribe(listener: (event: CenterEvent) => void): () => void {
    this.#listeners.add(listener);
    for (const { request } of this.#pending.values()) listener({ kind: "serverRequest", request });
    return () => this.#listeners.delete(listener);
  }

  stderr(): string[] {
    return this.#bridge.stderr();
  }

  /** 主动重启，比如登录状态变了要让 app-server 重新读。 */
  async restart(): Promise<InitializeResponse> {
    clearTimeout(this.#restartTimer);
    this.#restartTimer = undefined;
    this.#restartAttempts = 0;
    if (this.#bridge.running) {
      this.#stopping = true;
      await this.#bridge.stop();
    }
    return this.ready();
  }

  async shutdown(): Promise<void> {
    this.#shuttingDown = true;
    clearTimeout(this.#restartTimer);
    await this.#bridge.shutdown();
  }

  async #start(): Promise<InitializeResponse> {
    this.#stopping = false;
    const transport = {
      messages: new Set<(line: string) => void>(),
      closes: new Set<(reason: string) => void>(),
    };
    this.#transport = transport;
    await this.#bridge.start(this.#options.launch);

    const bridge = this.#bridge;
    const codexTransport: CodexTransport = {
      send: (message) => {
        bridge.send(message).catch(() => {
          // 写不进去说明进程已经不对劲了，停掉它，交给重启逻辑。
          void bridge.stop();
        });
      },
      onMessage: (listener) => {
        transport.messages.add(listener);
        return () => transport.messages.delete(listener);
      },
      onClose: (listener) => {
        transport.closes.add(listener);
        return () => transport.closes.delete(listener);
      },
      close: () => void bridge.stop(),
    };
    const client = new CodexClient(codexTransport);
    client.handleAny(
      (request) =>
        new Promise((resolve, reject) => {
          this.#pending.set(request.id, { request, resolve, reject });
          this.#emit({ kind: "serverRequest", request });
        }),
    );
    client.onAny((notification) => {
      // 服务端说这个请求已经不用回答了（比如轮次被打断），中心这边也不再等。
      if (notification.method === "serverRequest/resolved") {
        this.#pending.delete(notification.params.requestId);
      }
      this.#emit({ kind: "notification", notification });
    });
    this.#client = client;
    const initialized = await client.initialize(this.#options.clientInfo);
    if (client.closed) throw new Error("Codex 在握手期间退出");
    this.#startedAt = Date.now();
    return initialized;
  }

  #onClosed(reason: string): void {
    for (const listener of this.#transport.closes) listener(reason);
    this.#client = undefined;
    this.#ready = undefined;
    for (const pending of this.#pending.values()) pending.reject(new Error(reason));
    this.#pending.clear();
    this.#emit({ kind: "closed", reason });

    if (this.#stopping || this.#shuttingDown) {
      this.#stopping = false;
      return;
    }
    if (this.#startedAt && Date.now() - this.#startedAt >= (this.#options.stableMs ?? STABLE_MS)) {
      this.#restartAttempts = 0;
    }
    this.#scheduleRestart();
  }

  #scheduleRestart(): void {
    const delays = this.#options.restartDelaysMs ?? RESTART_DELAYS_MS;
    if (this.#restartTimer || this.#shuttingDown) return;
    const delay = delays[this.#restartAttempts];
    if (delay === undefined) return;
    this.#restartAttempts += 1;
    this.#restartTimer = setTimeout(() => {
      this.#restartTimer = undefined;
      this.ready().then(
        () => this.#emit({ kind: "ready" }),
        // 启动前就失败了（比如版本检查没过），不会有关闭通知，在这里排下一次。
        () => this.#scheduleRestart(),
      );
    }, delay);
  }

  #emit(event: CenterEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
