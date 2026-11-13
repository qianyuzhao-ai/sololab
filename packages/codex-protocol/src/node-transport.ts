/**
 * Node 里用的传输：拉起 `codex app-server`，走 stdio，一行一条 JSON。
 * 给验证脚本和测试用。Mac App 里由主进程的 CodexBridge 拉起进程，不走这里。
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { CodexTransport } from "./client.ts";

export type NodeTransportOptions = {
  /** codex 可执行文件的路径。 */
  bin: string;
  /** 追加在 app-server 后面的参数，比如 ["-c", 'model="gpt-5"']。 */
  args?: string[];
  /** 子进程的环境变量，默认继承当前进程。想跟本机的 Codex 分开登录，就设 CODEX_HOME。 */
  env?: NodeJS.ProcessEnv;
  /** app-server 往 stderr 打的日志。默认丢掉。 */
  onStderr?: (line: string) => void;
};

export function spawnAppServer(options: NodeTransportOptions): CodexTransport {
  const child: ChildProcessWithoutNullStreams = spawn(
    options.bin,
    ["app-server", ...(options.args ?? [])],
    { env: options.env ?? process.env, stdio: ["pipe", "pipe", "pipe"] },
  );
  const messageListeners = new Set<(message: string) => void>();
  const closeListeners = new Set<(reason: string) => void>();
  let closed = false;
  const finish = (reason: string) => {
    if (closed) return;
    closed = true;
    for (const listener of closeListeners) listener(reason);
  };

  createInterface({ input: child.stdout }).on("line", (line) => {
    if (line.trim() === "") return;
    for (const listener of messageListeners) listener(line);
  });
  createInterface({ input: child.stderr }).on("line", (line) => options.onStderr?.(line));
  child.on("error", (error) => finish(`无法启动 codex：${error.message}`));
  child.on("exit", (code, signal) => finish(`codex 已退出（${signal ?? `退出码 ${code}`}）`));
  // 进程已经退了还往里写，会触发 EPIPE；交给上面的 exit 处理，这里不让它变成未捕获异常。
  child.stdin.on("error", () => {});

  return {
    send(message) {
      if (!closed) child.stdin.write(`${message}\n`);
    },
    onMessage(listener) {
      messageListeners.add(listener);
      return () => messageListeners.delete(listener);
    },
    onClose(listener) {
      closeListeners.add(listener);
      return () => closeListeners.delete(listener);
    },
    close() {
      child.stdin.end();
      child.kill();
    },
  };
}
