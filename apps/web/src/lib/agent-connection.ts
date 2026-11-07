/**
 * 跟某个 agent 的 WebSocket 连接。
 *
 * 负责：连上后握手、握手成功后定时心跳、断线自动重连、版本太老时停下来提示更新。
 * 不依赖 React，React 那边通过 subscribe / getSnapshot 订阅状态。
 *
 * 只说 packages/protocol 里定义的协议，不认识的消息一律忽略。
 */
import {
  type ClientApp,
  type ClientMessage,
  decodeServerMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type ServerMessage,
} from "@sololab/protocol";

export type ConnectionStatus =
  | { kind: "idle" }
  | { kind: "connecting"; attempt: number }
  | { kind: "handshaking" }
  | { kind: "ready"; protocol: number; rttMs: number | null }
  | { kind: "upgrade_required"; minProtocol: number }
  | { kind: "disconnected"; retryInMs: number };

export interface LogEntry {
  at: number;
  direction: "in" | "out" | "info";
  text: string;
}

/** 对话相关的服务端消息，交给对话那一层处理。 */
export type ChatServerMessage = Extract<ServerMessage, { type: `chat.${string}` }>;
/** 用户级事件（UserDO 推的）。 */
export type UserServerMessage = Extract<ServerMessage, { type: `user.${string}` }>;
/** 握手、心跳以外的业务消息：这一层不处理，交给上层。 */
export type AppServerMessage =
  | ChatServerMessage
  | UserServerMessage
  | Extract<ServerMessage, { type: `local.${string}` }>;
/** 上层发的业务消息。 */
export type AppClientMessage = Extract<
  ClientMessage,
  { type: `chat.${string}` | `user.${string}` | `device.${string}` | `local.${string}` }
>;

export interface ConnectionSnapshot {
  status: ConnectionStatus;
  /** 最近的事件，调试页面用。 */
  log: readonly LogEntry[];
}

/** 能被注入的最小 WebSocket 接口，测试时换成假的。 */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface AgentConnectionOptions {
  /** 连接地址。Mac App 每次连之前要先换票据，所以也可以是一个现取地址的函数。 */
  url: string | (() => Promise<string>);
  app: ClientApp;
  appVersion: string;
  /** 心跳间隔，默认 15 秒。 */
  heartbeatMs?: number;
  /** 创建 socket 的函数，测试时注入假的。 */
  createSocket?: (url: string) => SocketLike;
  /** 当前时间，测试时可替换。 */
  now?: () => number;
}

const OPEN = 1;
const MAX_LOG = 50;
const MAX_RETRY_MS = 30_000;

/** 第 n 次重连前等多久：1s、2s、4s……最多 30s。 */
export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** (attempt - 1), MAX_RETRY_MS);
}

export class AgentConnection {
  private readonly url: string | (() => Promise<string>);
  private readonly app: ClientApp;
  private readonly appVersion: string;
  private readonly heartbeatMs: number;
  private readonly createSocket: (url: string) => SocketLike;
  private readonly now: () => number;

  private socket: SocketLike | null = null;
  private snapshot: ConnectionSnapshot = { status: { kind: "idle" }, log: [] };
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(message: AppServerMessage) => void>();
  private readonly readyListeners = new Set<() => void>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private stopped = true;
  private pingSeq = 0;
  private lastPongAt = 0;
  /** 每次 open / stop 加一。异步拿地址回来时对不上，说明中间停过或重开过，丢掉。 */
  private openSeq = 0;

  constructor(options: AgentConnectionOptions) {
    this.url = options.url;
    this.app = options.app;
    this.appVersion = options.appVersion;
    this.heartbeatMs = options.heartbeatMs ?? 15_000;
    this.createSocket =
      options.createSocket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
    this.now = options.now ?? Date.now;
  }

  // ---- 给 React 用的订阅接口 ----

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ConnectionSnapshot => this.snapshot;

  /** 订阅业务消息（chat.*、user.*）。 */
  onEvent(listener: (message: AppServerMessage) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /** 每次握手成功（包括断线重连后）都会调用，对话那一层在这里补消息。 */
  onReady(listener: () => void): () => void {
    this.readyListeners.add(listener);
    return () => this.readyListeners.delete(listener);
  }

  /** 发一条业务消息。还没握手成功就发不出去，返回 false。 */
  sendEvent(message: AppClientMessage): boolean {
    if (this.snapshot.status.kind !== "ready") return false;
    return this.send(message);
  }

  // ---- 生命周期 ----

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.openSeq += 1;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    socket?.close(1000, "client stop");
    this.setStatus({ kind: "idle" }, "已断开");
  }

  // ---- 内部 ----

  private open(): void {
    this.attempt += 1;
    this.setStatus({ kind: "connecting", attempt: this.attempt }, `第 ${this.attempt} 次连接`);
    const url = this.url;
    if (typeof url === "string") {
      this.connect(url);
      return;
    }
    const seq = ++this.openSeq;
    url().then(
      (resolved) => {
        if (seq === this.openSeq && !this.stopped) this.connect(resolved);
      },
      (e: unknown) => {
        if (seq !== this.openSeq || this.stopped) return;
        this.log("info", `拿不到连接地址：${e instanceof Error ? e.message : String(e)}`);
        this.scheduleRetry();
      },
    );
  }

  private connect(url: string): void {
    const socket = this.createSocket(url);
    this.socket = socket;

    socket.onopen = () => {
      if (socket !== this.socket) return;
      this.setStatus({ kind: "handshaking" }, "已连上，开始握手");
      this.send({
        type: "hello",
        protocol: PROTOCOL_VERSION,
        app: this.app,
        appVersion: this.appVersion,
      });
    };

    socket.onmessage = (ev) => {
      if (socket !== this.socket) return;
      this.handleMessage(String(ev.data));
    };

    socket.onclose = (ev) => {
      if (socket !== this.socket) return;
      this.socket = null;
      this.clearTimers();
      this.log("info", `连接关闭（${ev.code}）`);
      if (this.stopped || this.snapshot.status.kind === "upgrade_required") return;
      this.scheduleRetry();
    };

    // 出错后浏览器一定会接着触发 close，统一在 onclose 里处理重连。
    socket.onerror = () => {};
  }

  private handleMessage(raw: string): void {
    const decoded = decodeServerMessage(raw);
    if (!decoded.ok) {
      this.log(
        "in",
        decoded.reason === "unknown_type" ? `忽略未知消息：${decoded.type}` : "无法解析的消息",
      );
      return;
    }
    const message = decoded.message;
    // 流式回复的每一小段不进调试日志，不然一条回复就把日志刷满了。
    if (message.type !== "chat.delta") this.log("in", raw);

    if (
      message.type.startsWith("chat.") ||
      message.type.startsWith("user.") ||
      message.type.startsWith("local.")
    ) {
      for (const listener of this.eventListeners) listener(message as AppServerMessage);
      return;
    }

    switch (message.type) {
      case "hello_ok":
        this.attempt = 0;
        this.lastPongAt = this.now();
        this.setStatus({ kind: "ready", protocol: message.protocol, rttMs: null }, "握手成功");
        this.startHeartbeat();
        for (const listener of this.readyListeners) listener();
        return;

      case "pong": {
        this.lastPongAt = this.now();
        const status = this.snapshot.status;
        if (status.kind === "ready") {
          this.setStatus({ ...status, rttMs: this.now() - message.sentAt });
        }
        return;
      }

      case "upgrade_required":
        this.setStatus(
          { kind: "upgrade_required", minProtocol: message.minProtocol },
          "版本太老，需要更新",
        );
        return;

      case "error":
        // 错误先记下来，不断开。具体怎么处理等有了业务消息再说。
        return;
    }
  }

  private startHeartbeat(): void {
    this.sendPing();
    this.heartbeatTimer = setInterval(() => {
      // 超过两个半心跳周期没收到 pong，认为连接已经僵死，主动断开触发重连。
      if (this.now() - this.lastPongAt > this.heartbeatMs * 2.5) {
        this.log("info", "心跳超时");
        this.socket?.close(4000, "heartbeat timeout");
        return;
      }
      this.sendPing();
    }, this.heartbeatMs);
  }

  private sendPing(): void {
    this.pingSeq += 1;
    this.send({ type: "ping", id: `p${this.pingSeq}`, sentAt: this.now() });
  }

  private scheduleRetry(): void {
    // attempt 在握手成功时清零，这时断线算第 1 次重连。
    const delay = retryDelay(Math.max(this.attempt, 1));
    this.setStatus({ kind: "disconnected", retryInMs: delay }, `${delay / 1000} 秒后重连`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false;
    const raw = encodeMessage(message);
    this.socket.send(raw);
    this.log("out", raw);
    return true;
  }

  private clearTimers(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.heartbeatTimer = null;
    this.retryTimer = null;
  }

  private setStatus(status: ConnectionStatus, note?: string): void {
    this.snapshot = { ...this.snapshot, status };
    if (note) this.log("info", note);
    else this.emit();
  }

  private log(direction: LogEntry["direction"], text: string): void {
    const log = [...this.snapshot.log, { at: this.now(), direction, text }].slice(-MAX_LOG);
    this.snapshot = { ...this.snapshot, log };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
