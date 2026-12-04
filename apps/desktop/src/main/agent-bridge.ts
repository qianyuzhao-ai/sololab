/**
 * 拉起本机 ACP Agent 子进程（默认 `agy acp`），按行转发 stdio NDJSON。
 *
 * 与 CodexBridge 同等严谨的进程管理约束：
 * - 单例进程管理，重复 start 不重复拉起；
 * - 每条出站消息必须是单行且不超过 8 MB；
 * - stderr 环形缓冲只保留最近 500 行；
 * - 子进程独立进程组（detached: true），停止时先 SIGTERM、5 秒兜底 SIGKILL 整组清理；
 * - 启动时自动注入 `NO_PROXY=127.0.0.1,localhost,::1`（保留已有值），保证本机 HTTP MCP 不走系统代理。
 */
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { withLoopbackNoProxy } from "@sololab/agent-protocol";

export const MAX_AGENT_MESSAGE_BYTES = 8 * 1024 * 1024;
export const AGENT_STDERR_LINES = 500;
const IO_TIMEOUT_MS = 5000;

export type AgentLaunch = {
  bin: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
};

type RunningProcess = {
  child: ChildProcess;
  closed: Promise<void>;
  stopReason?: string;
};

export type AgentBridgeEvents = {
  onMessage: (line: string) => void;
  onClose: (reason: string) => void;
};

export class AgentBridge {
  #running: RunningProcess | undefined;
  #starting: Promise<void> | undefined;
  #shuttingDown = false;
  #stderr: string[] = [];

  readonly #events: AgentBridgeEvents;

  constructor(events: AgentBridgeEvents) {
    this.#events = events;
  }

  get running(): boolean {
    return this.#running !== undefined;
  }

  stderr(): string[] {
    return [...this.#stderr];
  }

  /** prepare 负责解析可执行文件与参数；若进程已在运行则直接返回。 */
  start(prepare: () => Promise<AgentLaunch>): Promise<void> {
    if (this.#shuttingDown) return Promise.reject(new Error("SoloLab 正在退出"));
    if (this.#running) return Promise.resolve();
    this.#starting ??= this.#spawn(prepare).finally(() => {
      this.#starting = undefined;
    });
    return this.#starting;
  }

  async #spawn(prepare: () => Promise<AgentLaunch>): Promise<void> {
    const launch = await prepare();
    if (this.#shuttingDown) throw new Error("SoloLab 正在退出");

    const env = withLoopbackNoProxy(launch.env ?? process.env);
    const child = spawn(launch.bin, launch.args, {
      cwd: launch.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      // 独立进程组，停的时候用 -pid 整组杀掉，避免残留子进程。
      detached: true,
    });

    const { stdout, stderr, stdin } = child;
    if (!stdout || !stderr || !stdin) {
      throw new Error("无法接管 ACP Agent 的标准输入输出");
    }

    let resolveClosed!: () => void;
    const proc: RunningProcess = {
      child,
      closed: new Promise((resolve) => {
        resolveClosed = resolve;
      }),
    };

    let reported = false;
    const finish = (reason: string) => {
      if (reported) return;
      reported = true;
      if (this.#running === proc) this.#running = undefined;
      killGroup(child, "SIGKILL");
      resolveClosed();
      this.#events.onClose(proc.stopReason ?? reason);
    };

    this.#stderr = [];
    createInterface({ input: stdout, crlfDelay: Number.POSITIVE_INFINITY }).on("line", (line) => {
      if (!reported && proc.stopReason === undefined) this.#events.onMessage(line);
    });
    createInterface({ input: stderr, crlfDelay: Number.POSITIVE_INFINITY }).on("line", (line) => {
      if (this.#stderr.length === AGENT_STDERR_LINES) this.#stderr.shift();
      this.#stderr.push(line);
    });

    // 进程已退出后写入会触发 EPIPE，交给 close 处理，不让它冒泡成未捕获异常。
    stdin.on("error", () => {});
    child.on("close", (code, signal) =>
      finish(`ACP Agent 已退出（${signal ? `信号 ${signal}` : `退出码 ${code}`}）`),
    );

    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", (error) => {
        finish(`无法启动 ACP Agent：${error.message}`);
        reject(new Error(`无法启动 ACP Agent：${error.message}`));
      });
    });

    this.#running = proc;
  }

  async send(message: string): Promise<void> {
    if (Buffer.byteLength(message) > MAX_AGENT_MESSAGE_BYTES) {
      throw new Error("ACP 消息超过 8 MB");
    }
    if (message === "" || /[\r\n]/.test(message)) {
      throw new Error("ACP 消息必须是单行");
    }
    const stdin = this.#running?.child.stdin;
    if (!stdin || stdin.destroyed) throw new Error("ACP Agent 没有运行");
    try {
      await withTimeout(
        new Promise<void>((resolve, reject) =>
          stdin.write(`${message}\n`, (error) => (error ? reject(error) : resolve())),
        ),
        "超时",
      );
    } catch (error) {
      throw new Error(`写入 ACP Agent 失败：${error instanceof Error ? error.message : error}`);
    }
  }

  /** 先 SIGTERM，5 秒未退出则 SIGKILL 清理进程组。 */
  async stop(reason = "ACP Agent 已停止"): Promise<void> {
    await this.#starting?.catch(() => {});
    const proc = this.#running;
    if (!proc) return;
    proc.stopReason ??= reason;
    killGroup(proc.child, "SIGTERM");
    await withTimeout(proc.closed, "停止超时").catch(() => {
      killGroup(proc.child, "SIGKILL");
      return proc.closed;
    });
  }

  /** App 退出时调用：停止子进程，之后拒绝再次启动。 */
  async shutdown(): Promise<void> {
    this.#shuttingDown = true;
    await this.stop();
  }
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // 进程组已不存在。
  }
}

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), IO_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}
