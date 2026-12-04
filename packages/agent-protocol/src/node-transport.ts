/**
 * Node 子进程 stdio 传输：给测试和验证脚本用。
 * Electron 主进程使用更完整的 AgentBridge（带进程组清理与 stderr 环形缓冲）。
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { lineTransportToStream, withLoopbackNoProxy } from "./stream.ts";
import type { LineTransport, Stream } from "./types.ts";

export type SpawnAcpServerOptions = {
  /** 要执行的可执行文件，比如 "agy" 或 "/Users/hugo/.local/bin/agy"。 */
  bin: string;
  /** 命令参数，比如 ["acp"]。 */
  args?: string[];
  /** 工作目录。 */
  cwd?: string;
  /** 环境变量，会自动合并回环 NO_PROXY。 */
  env?: NodeJS.ProcessEnv;
  /** stderr 行日志回调。 */
  onStderr?: (line: string) => void;
};

export type SpawnedAcpServer = {
  child: ChildProcessWithoutNullStreams;
  transport: LineTransport;
  stream: Stream;
  close: () => void;
};

export function spawnAcpServer(options: SpawnAcpServerOptions): SpawnedAcpServer {
  const child = spawn(options.bin, options.args ?? [], {
    cwd: options.cwd,
    env: withLoopbackNoProxy(options.env ?? process.env),
    stdio: ["pipe", "pipe", "pipe"],
  });

  const messageListeners = new Set<(line: string) => void>();
  const closeListeners = new Set<(reason: string) => void>();
  let closed = false;

  const finish = (reason: string) => {
    if (closed) return;
    closed = true;
    for (const listener of closeListeners) listener(reason);
  };

  createInterface({ input: child.stdout, crlfDelay: Number.POSITIVE_INFINITY }).on(
    "line",
    (line) => {
      if (line.trim() === "") return;
      for (const listener of messageListeners) listener(line);
    },
  );
  createInterface({ input: child.stderr, crlfDelay: Number.POSITIVE_INFINITY }).on(
    "line",
    (line) => {
      options.onStderr?.(line);
    },
  );

  child.stdin.on("error", () => {});
  child.on("error", (error) => finish(`无法启动 ACP 服务：${error.message}`));
  child.on("close", (code, signal) =>
    finish(`ACP 服务已退出（${signal ? `信号 ${signal}` : `退出码 ${code}`}）`),
  );

  const transport: LineTransport = {
    send(line) {
      if (closed || child.stdin.destroyed) return;
      child.stdin.write(`${line}\n`);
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
      finish("客户端主动关闭");
      child.stdin.end();
      child.kill();
    },
  };

  return {
    child,
    transport,
    stream: lineTransportToStream(transport),
    close: () => transport.close(),
  };
}
