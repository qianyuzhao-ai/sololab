/**
 * 拉起 `codex app-server`，按行转发 stdin / stdout，不解析内容。
 *
 * 跟原来 Rust 版（src-tauri/src/codex/mod.rs）的规矩一样：
 * - 全应用只有一份 app-server，重复 start 什么都不做；
 * - 每条消息必须是单行，不超过 8 MB；
 * - stderr 只留最近 500 行，排查问题用；
 * - 子进程放进自己的进程组，停的时候整组一起杀，免得留下孤儿进程。
 *
 * 它是 Codex 中心（codex-center.ts）的传输层：中心里的 CodexClient 经它收发每一行。
 */
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";

export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
export const STDERR_LINES = 500;
const IO_TIMEOUT_MS = 5000;

/** 要拉起的命令。拆出来是为了测试时换成假的 app-server。 */
export type Launch = { bin: string; args: string[]; env?: NodeJS.ProcessEnv };

type Session = {
  child: ChildProcess;
  /** 进程和管道都关掉以后 resolve。 */
  closed: Promise<void>;
  /** 主动停的时候先记下原因，关闭通知就用这个原因。 */
  stopReason?: string;
};

export class CodexBridge {
  #session: Session | undefined;
  #starting: Promise<void> | undefined;
  #shuttingDown = false;
  #stderr: string[] = [];

  readonly #events: { onMessage: (line: string) => void; onClose: (reason: string) => void };

  constructor(events: { onMessage: (line: string) => void; onClose: (reason: string) => void }) {
    this.#events = events;
  }

  get running(): boolean {
    return this.#session !== undefined;
  }

  stderr(): string[] {
    return [...this.#stderr];
  }

  /** prepare 负责检查运行时、返回要拉起的命令。已经在跑就不调用它。 */
  start(prepare: () => Promise<Launch>): Promise<void> {
    if (this.#shuttingDown) return Promise.reject(new Error("SoloLab 正在退出"));
    if (this.#session) return Promise.resolve();
    this.#starting ??= this.#spawn(prepare).finally(() => {
      this.#starting = undefined;
    });
    return this.#starting;
  }

  async #spawn(prepare: () => Promise<Launch>): Promise<void> {
    const launch = await prepare();
    if (this.#shuttingDown) throw new Error("SoloLab 正在退出");
    const child = spawn(launch.bin, launch.args, {
      env: launch.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
      // 自己当进程组组长，停的时候用负的 pid 把整组杀掉。
      detached: true,
    });
    const stdout = child.stdout;
    const stderr = child.stderr;
    const stdin = child.stdin;
    if (!stdout || !stderr || !stdin) throw new Error("无法接管 Codex 的输入输出");

    let resolveClosed!: () => void;
    const session: Session = {
      child,
      closed: new Promise((resolve) => {
        resolveClosed = resolve;
      }),
    };
    let reported = false;
    const finish = (reason: string) => {
      if (reported) return;
      reported = true;
      if (this.#session === session) this.#session = undefined;
      killGroup(child, "SIGKILL");
      resolveClosed();
      this.#events.onClose(session.stopReason ?? reason);
    };

    this.#stderr = [];
    createInterface({ input: stdout, crlfDelay: Number.POSITIVE_INFINITY }).on("line", (line) => {
      if (!reported && session.stopReason === undefined) this.#events.onMessage(line);
    });
    createInterface({ input: stderr, crlfDelay: Number.POSITIVE_INFINITY }).on("line", (line) => {
      if (this.#stderr.length === STDERR_LINES) this.#stderr.shift();
      this.#stderr.push(line);
    });
    // 进程已经退了还往里写会触发 EPIPE，交给 close 处理，不让它变成未捕获异常。
    stdin.on("error", () => {});
    // close 在进程退出、而且 stdout 读完以后才触发，最后几行消息不会丢。
    child.on("close", (code, signal) =>
      finish(`Codex 已退出（${signal ? `信号 ${signal}` : `退出码 ${code}`}）`),
    );

    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", (error) => {
        finish(`无法启动 Codex：${error.message}`);
        reject(new Error(`无法启动 Codex：${error.message}`));
      });
    });
    this.#session = session;
  }

  async send(message: string): Promise<void> {
    if (Buffer.byteLength(message) > MAX_MESSAGE_BYTES) throw new Error("Codex 消息超过 8 MB");
    if (message === "" || /[\r\n]/.test(message)) throw new Error("Codex 消息必须是单行");
    const stdin = this.#session?.child.stdin;
    if (!stdin || stdin.destroyed) throw new Error("Codex 没有运行");
    try {
      await withTimeout(
        new Promise<void>((resolve, reject) =>
          stdin.write(`${message}\n`, (error) => (error ? reject(error) : resolve())),
        ),
        "超时",
      );
    } catch (error) {
      throw new Error(`写入 Codex 失败：${error instanceof Error ? error.message : error}`);
    }
  }

  /** 先礼后兵：先发 SIGTERM，5 秒还没退就 SIGKILL。 */
  async stop(): Promise<void> {
    await this.#starting?.catch(() => {});
    const session = this.#session;
    if (!session) return;
    session.stopReason ??= "Codex 已停止";
    killGroup(session.child, "SIGTERM");
    await withTimeout(session.closed, "停止超时").catch(() => {
      killGroup(session.child, "SIGKILL");
      return session.closed;
    });
  }

  /** App 退出时调用：停掉进程，之后不能再启动。 */
  async shutdown(): Promise<void> {
    this.#shuttingDown = true;
    await this.stop();
  }
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // 整组已经没了。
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
