/**
 * 托管本机 `cloudflared` 子进程，把 `127.0.0.1:<port>` 的本地网关通过出站 HTTP/2 隧道暴露成 HTTPS / WSS。
 *
 * 设计要点：
 * - 强制加 `--protocol http2`，避开 UDP / QUIC 在部分运营商或代理环境下的断流问题；
 * - Named Tunnel 的密钥通过环境变量 `TUNNEL_TOKEN` 传给子进程，不放进命令行参数，防止 `ps` 泄露；
 * - Quick Tunnel 启动后实时解析日志里的 `https://*.trycloudflare.com` 域名并通知上层；
 * - 子进程放入独立进程组（`detached: true`），退出时先 SIGTERM、超时兜底 SIGKILL 整组清理。
 */
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { withLoopbackNoProxy } from "@sololab/agent-protocol";
import type {
  CloudflaredProbeResult,
  RemoteTunnelMode,
  RemoteTunnelState,
} from "../shared/remote-control.ts";
import { createStrictLineSplitter } from "./agent-bridge.ts";

const execFileAsync = promisify(execFile);

const FALLBACK_CLOUDFLARED_PATHS = [
  "/opt/homebrew/bin/cloudflared",
  "/usr/local/bin/cloudflared",
] as const;

const MAX_LOG_LINES = 200;
const MAX_RESTART_ATTEMPTS = 5;
const STABLE_RESET_MS = 60_000;
const STOP_TIMEOUT_MS = 2_500;

const QUICK_TUNNEL_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i;
const NAMED_TUNNEL_READY_RE = /Registered tunnel connection|Connection [0-9a-f-]+ registered/i;

/** 从 cloudflared 输出行里提取临时隧道的 trycloudflare.com 公网地址。 */
export function extractQuickTunnelUrl(line: string): string | null {
  const match = QUICK_TUNNEL_URL_RE.exec(line);
  return match?.[0] ? match[0].toLowerCase() : null;
}

/** 探测本机是否已安装 `cloudflared`，返回可执行文件路径与版本号。 */
export async function probeCloudflared(): Promise<CloudflaredProbeResult> {
  let resolvedPath: string | null = null;

  try {
    const { stdout } = await execFileAsync("/usr/bin/which", ["cloudflared"], { timeout: 3_000 });
    const found = stdout.trim().split("\n")[0]?.trim();
    if (found) resolvedPath = found;
  } catch {
    for (const candidate of FALLBACK_CLOUDFLARED_PATHS) {
      if (existsSync(candidate)) {
        resolvedPath = candidate;
        break;
      }
    }
  }

  if (!resolvedPath) {
    return {
      installed: false,
      resolvedPath: null,
      version: null,
    };
  }

  try {
    const { stdout, stderr } = await execFileAsync(resolvedPath, ["--version"], {
      timeout: 4_000,
    });
    const combined = `${stdout}\n${stderr}`.trim();
    const firstLine = combined.split("\n")[0]?.trim() || null;
    return {
      installed: true,
      resolvedPath,
      version: firstLine,
    };
  } catch (error) {
    return {
      installed: false,
      resolvedPath,
      version: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export type TunnelStartOptions =
  | {
      mode: "quick";
      localPort: number;
    }
  | {
      mode: "named";
      hostname: string;
      tunnelToken: string;
    };

export class CloudflaredTunnelManager {
  readonly #onChange: () => void;
  #state: RemoteTunnelState = "stopped";
  #publicUrl: string | null = null;
  #error: string | undefined;
  #logs: string[] = [];
  #child: ChildProcess | null = null;
  #activeOptions: TunnelStartOptions | null = null;
  #stopping = false;
  #restartAttempts = 0;
  #restartTimer: NodeJS.Timeout | undefined;
  #stableTimer: NodeJS.Timeout | undefined;

  constructor(options: { onChange: () => void }) {
    this.#onChange = options.onChange;
  }

  get state(): RemoteTunnelState {
    return this.#state;
  }

  get publicUrl(): string | null {
    return this.#publicUrl;
  }

  get error(): string | undefined {
    return this.#error;
  }

  logs(): string[] {
    return [...this.#logs];
  }

  async start(options: TunnelStartOptions): Promise<void> {
    await this.stop();
    this.#stopping = false;
    this.#activeOptions = options;
    this.#restartAttempts = 0;
    this.#logs = [];
    await this.#spawnTunnel(options);
  }

  async stop(): Promise<void> {
    this.#stopping = true;
    this.#activeOptions = null;
    clearTimeout(this.#restartTimer);
    this.#restartTimer = undefined;
    clearTimeout(this.#stableTimer);
    this.#stableTimer = undefined;

    const child = this.#child;
    this.#child = null;
    if (child && child.exitCode === null && !child.killed) {
      await this.#terminateChild(child);
    }
    this.#state = "stopped";
    this.#publicUrl = null;
    this.#error = undefined;
    this.#onChange();
  }

  async #spawnTunnel(options: TunnelStartOptions): Promise<void> {
    const probe = await probeCloudflared();
    if (!probe.installed || !probe.resolvedPath) {
      this.#state = "error";
      this.#publicUrl = null;
      this.#error = "未检测到 cloudflared，请先在终端运行 brew install cloudflared";
      this.#onChange();
      return;
    }

    this.#state = "starting";
    this.#publicUrl = options.mode === "named" ? options.hostname : null;
    this.#error = undefined;
    this.#onChange();

    const args = this.#buildArgs(options);
    const baseEnv = withLoopbackNoProxy(process.env);
    const env: NodeJS.ProcessEnv =
      options.mode === "named" ? { ...baseEnv, TUNNEL_TOKEN: options.tunnelToken } : baseEnv;

    const child = spawn(probe.resolvedPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
      env,
    });
    this.#child = child;

    const splitter = createStrictLineSplitter((line) => this.#handleLogLine(line, options.mode));
    child.stdout?.on("data", (chunk: Buffer) => splitter.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => splitter.push(chunk));

    child.on("error", (err) => {
      if (this.#child !== child) return;
      this.#appendLog(`[error] ${err.message}`);
      this.#state = "error";
      this.#error = `cloudflared 启动失败：${err.message}`;
      this.#onChange();
    });

    child.on("close", (code, signal) => {
      splitter.flush();
      if (this.#child !== child) return;
      this.#child = null;
      clearTimeout(this.#stableTimer);
      this.#stableTimer = undefined;

      if (this.#stopping) {
        this.#state = "stopped";
        this.#publicUrl = null;
        this.#onChange();
        return;
      }

      const reason = signal ? `信号 ${signal}` : `退出码 ${code ?? "未知"}`;
      this.#appendLog(`[exit] cloudflared 进程已退出（${reason}）`);
      this.#scheduleRestart(reason);
    });
  }

  #buildArgs(options: TunnelStartOptions): string[] {
    if (options.mode === "quick") {
      return [
        "tunnel",
        "--protocol",
        "http2",
        "--no-autoupdate",
        "--url",
        `http://127.0.0.1:${options.localPort}`,
      ];
    }
    return ["tunnel", "--protocol", "http2", "--no-autoupdate", "run"];
  }

  #handleLogLine(line: string, mode: RemoteTunnelMode): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    this.#appendLog(trimmed);

    if (mode === "quick") {
      const detectedUrl = extractQuickTunnelUrl(trimmed);
      if (detectedUrl && this.#publicUrl !== detectedUrl) {
        this.#publicUrl = detectedUrl;
        this.#markRunning();
        return;
      }
    } else if (this.#state === "starting" && NAMED_TUNNEL_READY_RE.test(trimmed)) {
      this.#markRunning();
      return;
    }
  }

  #markRunning(): void {
    this.#state = "running";
    this.#error = undefined;
    clearTimeout(this.#stableTimer);
    this.#stableTimer = setTimeout(() => {
      this.#restartAttempts = 0;
    }, STABLE_RESET_MS);
    this.#onChange();
  }

  #scheduleRestart(reason: string): void {
    const active = this.#activeOptions;
    if (!active || this.#stopping || this.#restartAttempts >= MAX_RESTART_ATTEMPTS) {
      this.#state = "error";
      if (active?.mode === "quick") this.#publicUrl = null;
      this.#error = `隧道连接断开（${reason}），已停止自动重试`;
      this.#onChange();
      return;
    }

    const delayMs = Math.min(15_000, 1_000 * 2 ** this.#restartAttempts);
    this.#restartAttempts += 1;
    this.#state = "starting";
    if (active.mode === "quick") this.#publicUrl = null;
    this.#error = `隧道意外断开（${reason}），正在第 ${this.#restartAttempts} 次重连…`;
    this.#onChange();

    this.#restartTimer = setTimeout(() => {
      this.#restartTimer = undefined;
      if (this.#stopping || !this.#activeOptions) return;
      void this.#spawnTunnel(this.#activeOptions);
    }, delayMs);
  }

  #appendLog(line: string): void {
    this.#logs.push(line);
    if (this.#logs.length > MAX_LOG_LINES) {
      this.#logs.splice(0, this.#logs.length - MAX_LOG_LINES);
    }
  }

  #terminateChild(child: ChildProcess): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        resolve();
      };
      child.once("close", done);
      const pid = child.pid;
      try {
        if (pid) process.kill(-pid, "SIGTERM");
        else child.kill("SIGTERM");
      } catch {
        done();
        return;
      }
      const killTimer = setTimeout(() => {
        try {
          if (pid) process.kill(-pid, "SIGKILL");
          else child.kill("SIGKILL");
        } catch {
          // 已经退出的进程忽略。
        }
        done();
      }, STOP_TIMEOUT_MS);
    });
  }
}
