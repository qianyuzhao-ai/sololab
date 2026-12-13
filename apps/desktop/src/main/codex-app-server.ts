/**
 * 官方 `codex app-server --stdio` 子进程管理器。
 *
 * 负责拉起并维护一条双向 JSON-RPC 2.0 NDJSON 通道：
 * - 严格按 LF（\n）切帧，防止字符串里的 U+2028/U+2029 把消息拆碎；
 * - 客户端请求（request）按递增整数 id 关联响应，支持按调用自定义超时；
 * - 分发服务端推送的通知（notification）和服务端反向发起的请求（如审批、用户提问）；
 * - 启动时自动补齐 loopback `NO_PROXY`，确保本机 HTTP MCP 不绕道系统代理；
 * - 子进程放进独立进程组（detached: true），关闭时先关 stdin + SIGTERM，超时后 SIGKILL 整组清理。
 */
import { type ChildProcess, spawn } from "node:child_process";
import { withLoopbackNoProxy } from "@sololab/agent-protocol";
import { createStrictLineSplitter, MAX_AGENT_MESSAGE_BYTES } from "./agent-bridge.ts";

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const STOP_GRACE_MS = 5_000;

export type CodexAppServerNotification = {
  method: string;
  params: unknown;
};

export type CodexAppServerRequest = {
  id: string | number;
  method: string;
  params: unknown;
};

export type CodexAppServerProcessOptions = {
  bin: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  onNotification?: (notification: CodexAppServerNotification) => void;
  onServerRequest?: (request: CodexAppServerRequest) => void;
  onStderrLine?: (line: string) => void;
  onClose?: (reason: string) => void;
};

export class CodexAppServerRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "CodexAppServerRpcError";
    this.code = code;
    this.data = data;
  }
}

type PendingRequest = {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer?: NodeJS.Timeout;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // 进程组已不存在时静默忽略。
  }
}

export class CodexAppServerProcess {
  readonly #child: ChildProcess;
  readonly #closed: Promise<void>;
  readonly #pending = new Map<string, PendingRequest>();
  readonly #notificationListeners = new Set<(notification: CodexAppServerNotification) => void>();
  readonly #serverRequestListeners = new Set<(request: CodexAppServerRequest) => void>();
  readonly #closeListeners = new Set<(reason: string) => void>();
  #nextId = 1;
  #closedReason: string | undefined;
  #stopping = false;

  private constructor(
    child: ChildProcess,
    options: CodexAppServerProcessOptions,
    resolveClosed: () => void,
    closed: Promise<void>,
  ) {
    this.#child = child;
    this.#closed = closed;
    if (options.onNotification) this.#notificationListeners.add(options.onNotification);
    if (options.onServerRequest) this.#serverRequestListeners.add(options.onServerRequest);
    if (options.onClose) this.#closeListeners.add(options.onClose);

    const { stdout, stderr, stdin } = child;
    if (!stdout || !stderr || !stdin) {
      throw new Error("无法接管 Codex App-Server 进程的标准输入输出");
    }

    const finish = (reason: string) => {
      if (this.#closedReason !== undefined) return;
      this.#closedReason = reason;
      this.#rejectAllPending(new Error(reason));
      killGroup(child, "SIGKILL");
      resolveClosed();
      for (const listener of this.#closeListeners) listener(reason);
      this.#closeListeners.clear();
      this.#notificationListeners.clear();
      this.#serverRequestListeners.clear();
    };

    const stdoutSplitter = createStrictLineSplitter((line) => {
      if (this.#closedReason !== undefined) return;
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (!isRecord(parsed)) return;

      const hasId =
        parsed.id !== undefined &&
        parsed.id !== null &&
        (typeof parsed.id === "string" || typeof parsed.id === "number");
      const hasMethod = typeof parsed.method === "string" && parsed.method.length > 0;

      // 1. 服务端对客户端请求的响应
      if (hasId && !hasMethod) {
        const key = String(parsed.id);
        const entry = this.#pending.get(key);
        if (!entry) return;
        this.#pending.delete(key);
        if (entry.timer) clearTimeout(entry.timer);
        if ("error" in parsed && isRecord(parsed.error)) {
          const code = typeof parsed.error.code === "number" ? parsed.error.code : -32603;
          const message =
            typeof parsed.error.message === "string" && parsed.error.message.trim()
              ? parsed.error.message.trim()
              : "Codex App-Server 请求失败";
          entry.reject(new CodexAppServerRpcError(code, message, parsed.error.data));
        } else {
          entry.resolve(parsed.result);
        }
        return;
      }

      // 2. 服务端反向发起的请求（审批、用户提问等）
      if (hasId && hasMethod) {
        const request: CodexAppServerRequest = {
          id: parsed.id as string | number,
          method: parsed.method as string,
          params: parsed.params,
        };
        for (const listener of this.#serverRequestListeners) {
          listener(request);
        }
        return;
      }

      // 3. 服务端单向通知（流式增量、状态变更、用量等）
      if (hasMethod) {
        const notification: CodexAppServerNotification = {
          method: parsed.method as string,
          params: parsed.params,
        };
        for (const listener of this.#notificationListeners) {
          listener(notification);
        }
      }
    });

    const stderrSplitter = createStrictLineSplitter((line) => {
      options.onStderrLine?.(line);
    });

    stdout.on("data", (chunk: Buffer | string) => stdoutSplitter.push(chunk));
    stdout.on("end", () => stdoutSplitter.flush());
    stderr.on("data", (chunk: Buffer | string) => stderrSplitter.push(chunk));
    stderr.on("end", () => stderrSplitter.flush());

    stdin.on("error", () => {});
    child.on("close", (code, signal) => {
      finish(`Codex App-Server 已退出（${signal ? `信号 ${signal}` : `退出码 ${code}`}）`);
    });
    child.on("error", (error) => {
      finish(`Codex App-Server 错误：${error.message}`);
    });
  }

  static async spawn(options: CodexAppServerProcessOptions): Promise<CodexAppServerProcess> {
    const env = withLoopbackNoProxy(options.env ?? process.env);
    const child = spawn(options.bin, options.args, {
      cwd: options.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });

    await new Promise<void>((resolve, reject) => {
      const onSpawn = () => {
        child.off("error", onError);
        resolve();
      };
      const onError = (error: Error) => {
        child.off("spawn", onSpawn);
        reject(new Error(`无法启动 Codex：${error.message}`));
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    });

    let resolveClosed!: () => void;
    const closed = new Promise<void>((resolve) => {
      resolveClosed = resolve;
    });
    return new CodexAppServerProcess(child, options, resolveClosed, closed);
  }

  get running(): boolean {
    return this.#closedReason === undefined && !this.#stopping;
  }

  onNotification(listener: (notification: CodexAppServerNotification) => void): () => void {
    this.#notificationListeners.add(listener);
    return () => this.#notificationListeners.delete(listener);
  }

  onServerRequest(listener: (request: CodexAppServerRequest) => void): () => void {
    this.#serverRequestListeners.add(listener);
    return () => this.#serverRequestListeners.delete(listener);
  }

  onClose(listener: (reason: string) => void): () => void {
    if (this.#closedReason !== undefined) {
      const reason = this.#closedReason;
      queueMicrotask(() => listener(reason));
      return () => {};
    }
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  async request<T = unknown>(
    method: string,
    params?: unknown,
    options: { timeoutMs?: number } = {},
  ): Promise<T> {
    if (this.#closedReason !== undefined || this.#stopping) {
      throw new Error(this.#closedReason ?? "Codex App-Server 已停止");
    }

    const id = this.#nextId++;
    const key = String(id);
    const payload =
      params !== undefined
        ? { jsonrpc: "2.0", id, method, params }
        : { jsonrpc: "2.0", id, method };
    const line = JSON.stringify(payload);
    if (Buffer.byteLength(line) > MAX_AGENT_MESSAGE_BYTES) {
      throw new Error("发送给 Codex 的消息超过 8 MB");
    }

    const timeoutMs =
      options.timeoutMs === undefined ? DEFAULT_REQUEST_TIMEOUT_MS : options.timeoutMs;

    const promise = new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timer = setTimeout(() => {
          if (this.#pending.delete(key)) {
            reject(new Error(`Codex 请求超时：${method}`));
          }
        }, timeoutMs);
      }
      this.#pending.set(key, {
        resolve: (result) => resolve(result as T),
        reject,
        timer,
      });
    });

    try {
      await this.#writeLine(line);
    } catch (error) {
      const entry = this.#pending.get(key);
      if (entry) {
        this.#pending.delete(key);
        if (entry.timer) clearTimeout(entry.timer);
      }
      throw error;
    }

    return promise;
  }

  async notify(method: string, params?: unknown): Promise<void> {
    if (this.#closedReason !== undefined || this.#stopping) return;
    const payload =
      params !== undefined ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", method };
    const line = JSON.stringify(payload);
    if (Buffer.byteLength(line) > MAX_AGENT_MESSAGE_BYTES) {
      throw new Error("发送给 Codex 的通知超过 8 MB");
    }
    await this.#writeLine(line);
  }

  async respondToServerRequest(id: string | number, result: unknown): Promise<void> {
    if (this.#closedReason !== undefined) return;
    const line = JSON.stringify({ jsonrpc: "2.0", id, result });
    await this.#writeLine(line);
  }

  async rejectServerRequest(
    id: string | number,
    code: number,
    message: string,
    data?: unknown,
  ): Promise<void> {
    if (this.#closedReason !== undefined) return;
    const line = JSON.stringify({
      jsonrpc: "2.0",
      id,
      error: {
        code,
        message,
        ...(data !== undefined ? { data } : {}),
      },
    });
    await this.#writeLine(line);
  }

  async stop(reason = "Codex App-Server 已停止", graceMs = STOP_GRACE_MS): Promise<void> {
    if (this.#closedReason !== undefined) {
      await this.#closed;
      return;
    }
    if (!this.#stopping) {
      this.#stopping = true;
      this.#rejectAllPending(new Error(reason));
      try {
        this.#child.stdin?.end();
      } catch {
        // 忽略关闭失败。
      }
      killGroup(this.#child, "SIGTERM");
    }

    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.#closed,
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            killGroup(this.#child, "SIGKILL");
            resolve();
          }, graceMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    await this.#closed;
  }

  async #writeLine(line: string): Promise<void> {
    const stdin = this.#child.stdin;
    if (!stdin || stdin.destroyed) {
      throw new Error("Codex App-Server 标准输入已关闭");
    }
    await new Promise<void>((resolve, reject) => {
      stdin.write(`${line}\n`, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  #rejectAllPending(error: Error): void {
    for (const entry of this.#pending.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.#pending.clear();
  }
}
