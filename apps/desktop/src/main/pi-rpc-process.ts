/**
 * 单个 `pi --mode rpc` 子进程管理器。
 *
 * 负责拉起并管理一条 Pi RPC stdio 通道：
 * - 严格按 LF 切分 JSONL，避免字符串里的 U+2028/U+2029 破坏协议帧；
 * - 通过递增 id 关联异步命令与 `response`；
 * - 分发实时事件流与扩展 UI 请求（`extension_ui_request`）；
 * - 停止时关闭 stdin 并按进程组优雅退出，超时后 SIGKILL 兜底。
 */
import { type ChildProcess, spawn } from "node:child_process";
import { withLoopbackNoProxy } from "@sololab/agent-protocol";
import { createStrictLineSplitter, MAX_AGENT_MESSAGE_BYTES } from "./agent-bridge.ts";

const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
const STOP_GRACE_MS = 5_000;

export type PiRpcProcessOptions = {
  bin: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  onEvent?: (event: Record<string, unknown>) => void;
  onExtensionUiRequest?: (request: Record<string, unknown>) => void;
  onStderrLine?: (line: string) => void;
  onClose?: (reason: string) => void;
};

type PendingCommand = {
  resolve: (data: unknown) => void;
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
    // 进程组已退出时忽略。
  }
}

export class PiRpcProcess {
  readonly #child: ChildProcess;
  readonly #closed: Promise<void>;
  readonly #pending = new Map<string, PendingCommand>();
  readonly #eventListeners = new Set<(event: Record<string, unknown>) => void>();
  readonly #uiListeners = new Set<(request: Record<string, unknown>) => void>();
  readonly #closeListeners = new Set<(reason: string) => void>();
  #nextId = 1;
  #closedReason: string | undefined;
  #stopping = false;

  private constructor(
    child: ChildProcess,
    options: PiRpcProcessOptions,
    resolveClosed: () => void,
    closed: Promise<void>,
  ) {
    this.#child = child;
    this.#closed = closed;
    if (options.onEvent) this.#eventListeners.add(options.onEvent);
    if (options.onExtensionUiRequest) this.#uiListeners.add(options.onExtensionUiRequest);
    if (options.onClose) this.#closeListeners.add(options.onClose);

    const { stdout, stderr, stdin } = child;
    if (!stdout || !stderr || !stdin) {
      throw new Error("无法接管 Pi RPC 进程的标准输入输出");
    }

    const finish = (reason: string) => {
      if (this.#closedReason !== undefined) return;
      this.#closedReason = reason;
      this.#rejectAllPending(new Error(reason));
      killGroup(child, "SIGKILL");
      resolveClosed();
      for (const listener of this.#closeListeners) listener(reason);
      this.#closeListeners.clear();
      this.#eventListeners.clear();
      this.#uiListeners.clear();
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

      if (parsed.type === "response") {
        const id = typeof parsed.id === "string" ? parsed.id : "";
        if (!id) return;
        const entry = this.#pending.get(id);
        if (!entry) return;
        this.#pending.delete(id);
        if (entry.timer) clearTimeout(entry.timer);
        if (parsed.success === true) {
          entry.resolve(parsed.data);
        } else {
          const cmd = typeof parsed.command === "string" ? parsed.command : "";
          const errText =
            typeof parsed.error === "string" && parsed.error.trim()
              ? parsed.error.trim()
              : `Pi RPC 命令失败${cmd ? `（${cmd}）` : ""}`;
          entry.reject(new Error(errText));
        }
        return;
      }

      if (parsed.type === "extension_ui_request") {
        for (const listener of this.#uiListeners) listener(parsed);
        return;
      }

      for (const listener of this.#eventListeners) listener(parsed);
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
      finish(`Pi 进程已退出（${signal ? `信号 ${signal}` : `退出码 ${code}`}）`);
    });
    child.on("error", (error) => {
      finish(`Pi 进程错误：${error.message}`);
    });
  }

  static async spawn(options: PiRpcProcessOptions): Promise<PiRpcProcess> {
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
        reject(new Error(`无法启动 Pi：${error.message}`));
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    });

    let resolveClosed!: () => void;
    const closed = new Promise<void>((resolve) => {
      resolveClosed = resolve;
    });
    return new PiRpcProcess(child, options, resolveClosed, closed);
  }

  get running(): boolean {
    return this.#closedReason === undefined && !this.#stopping;
  }

  onEvent(listener: (event: Record<string, unknown>) => void): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  onExtensionUiRequest(listener: (request: Record<string, unknown>) => void): () => void {
    this.#uiListeners.add(listener);
    return () => this.#uiListeners.delete(listener);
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
    command: Record<string, unknown>,
    options: { timeoutMs?: number } = {},
  ): Promise<T> {
    if (this.#closedReason !== undefined || this.#stopping) {
      throw new Error(this.#closedReason ?? "Pi RPC 进程已停止");
    }

    const id = `pi-rpc-${this.#nextId++}`;
    const payload = { ...command, id };
    const line = JSON.stringify(payload);
    if (Buffer.byteLength(line) > MAX_AGENT_MESSAGE_BYTES) {
      throw new Error("发送给 Pi 的消息超过 8 MB");
    }

    const timeoutMs =
      options.timeoutMs === undefined ? DEFAULT_COMMAND_TIMEOUT_MS : options.timeoutMs;

    const promise = new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timer = setTimeout(() => {
          if (this.#pending.delete(id)) {
            reject(new Error(`Pi RPC 命令超时：${String(command.type ?? "unknown")}`));
          }
        }, timeoutMs);
      }
      this.#pending.set(id, {
        resolve: (data) => resolve(data as T),
        reject,
        timer,
      });
    });

    try {
      await this.#writeLine(line);
    } catch (error) {
      const entry = this.#pending.get(id);
      if (entry) {
        this.#pending.delete(id);
        if (entry.timer) clearTimeout(entry.timer);
      }
      throw error;
    }

    return promise;
  }

  async sendExtensionUiResponse(response: Record<string, unknown>): Promise<void> {
    if (this.#closedReason !== undefined) return;
    const line = JSON.stringify({ ...response, type: "extension_ui_response" });
    await this.#writeLine(line);
  }

  async stop(reason = "Pi RPC 进程已停止", graceMs = STOP_GRACE_MS): Promise<void> {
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
      throw new Error("Pi RPC 标准输入已关闭");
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
