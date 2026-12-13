/**
 * 托管本机 `cloudflared` 子进程，把 `127.0.0.1:<port>` 的本地网关通过出站 HTTP/2 隧道暴露成 HTTPS / WSS。
 *
 * 设计要点：
 * - 强制加 `--protocol http2`，避开 UDP / QUIC 在部分运营商环境下的断流问题；
 * - 自动兼容 Clash / Surge / Mihomo 等 TUN Fake-IP（`198.18.0.0/15`）透明代理环境：
 *   一旦检测到 `region1.v2.argotunnel.com` 被解析为 Fake-IP（代理节点通常会拦截 7844 端口导致隧道假启动），
 *   自动改用公共 DNS 解析 Cloudflare 真实边缘 IP，并通过 `--edge-bind-address` 绑定本机物理网卡直连 7844 端口；
 * - 必须等日志真正出现 `Registered tunnel connection` 才将状态标为 `running`，防止隧道尚未连通就提前展示二维码；
 * - Named Tunnel 密钥通过环境变量 `TUNNEL_TOKEN` 注入，不出现在命令行参数中。
 */
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { lookup, Resolver } from "node:dns/promises";
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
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
  "/opt/homebrew/opt/cloudflared/bin/cloudflared",
  "/usr/local/bin/cloudflared",
  "/usr/local/opt/cloudflared/bin/cloudflared",
] as const;

/** Cloudflare Tunnel 官方固定 Anycast 边缘 IP 兜底表（公共 DNS 查询超时时使用）。 */
const FALLBACK_CLOUDFLARE_EDGE_IPS = ["198.41.192.7", "198.41.200.13"] as const;

const MAX_LOG_LINES = 200;
const MAX_RESTART_ATTEMPTS = 5;
const STABLE_RESET_MS = 60_000;
const STOP_TIMEOUT_MS = 2_500;

const QUICK_TUNNEL_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i;
const TUNNEL_REGISTERED_RE = /Registered tunnel connection|Connection [0-9a-f-]+ registered/i;
const PRECHECK_HARD_FAIL_RE = /precheck complete hard_fail=true/i;

/** 判断 IPv4 是否属于 RFC 2544 / Clash / Surge 常用的 Fake-IP 网段 `198.18.0.0/15`。 */
export function isFakeIpAddress(ip: string): boolean {
  const parts = ip.trim().split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  return parts[0] === 198 && (parts[1] === 18 || parts[1] === 19);
}

/** 获取本机物理局域网网卡（如 en0 / en1）的 IPv4 地址，用于绕开 utun 透明代理虚拟网卡。 */
export function findPhysicalLanIpv4(): string | null {
  const nets = networkInterfaces();
  const preferredNames = ["en0", "en1", "en2", "eth0"];

  const pickFromList = (name: string): string | null => {
    const entries = nets[name];
    if (!entries) return null;
    for (const entry of entries) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      if (isFakeIpAddress(entry.address)) continue;
      if (entry.address.startsWith("169.254.")) continue;
      // 避开 Tailscale 等 CGNAT 100.64.0.0/10 虚拟地址
      const octets = entry.address.split(".").map(Number);
      if (octets[0] === 100 && (octets[1] ?? 0) >= 64 && (octets[1] ?? 0) <= 127) continue;
      return entry.address;
    }
    return null;
  };

  for (const name of preferredNames) {
    const hit = pickFromList(name);
    if (hit) return hit;
  }

  for (const name of Object.keys(nets)) {
    if (/^(lo|utun|tun|tap|bridge|awdl|llw|gif|stf)/i.test(name)) continue;
    const hit = pickFromList(name);
    if (hit) return hit;
  }
  return null;
}

type EdgeBypassConfig = {
  bindAddress: string | null;
  edgeEndpoints: string[];
};

/**
 * 检测本机是否开启了劫持 `argotunnel.com` 的 Fake-IP 代理。
 * 若检测到（或调用方显式要求强制直连），通过纯净公共 DNS 解析真实边缘节点 IP 并绑定物理网卡。
 */
async function resolveEdgeBypassIfNeeded(forceBypass: boolean): Promise<EdgeBypassConfig | null> {
  let needsBypass = forceBypass;
  if (!needsBypass) {
    try {
      const sys = await lookup("region1.v2.argotunnel.com", { family: 4 });
      if (isFakeIpAddress(sys.address)) {
        needsBypass = true;
      }
    } catch {
      needsBypass = true;
    }
  }
  if (!needsBypass) return null;

  const resolver = new Resolver();
  resolver.setServers(["223.5.5.5", "119.29.29.29", "1.1.1.1"]);

  const ips = new Set<string>();
  const resolveWithTimeout = async (host: string) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const list = await Promise.race([
        resolver.resolve4(host),
        new Promise<string[]>((_, reject) => {
          timer = setTimeout(() => reject(new Error("dns timeout")), 2_500);
        }),
      ]);
      for (const ip of list) {
        if (!isFakeIpAddress(ip)) ips.add(ip);
      }
    } catch {
      // 忽略单个域名超时，后面有固定 Anycast IP 兜底。
    } finally {
      clearTimeout(timer);
    }
  };

  await Promise.all([
    resolveWithTimeout("region1.v2.argotunnel.com"),
    resolveWithTimeout("region2.v2.argotunnel.com"),
  ]);

  const selectedIps = ips.size > 0 ? [...ips].slice(0, 4) : [...FALLBACK_CLOUDFLARE_EDGE_IPS];

  return {
    bindAddress: findPhysicalLanIpv4(),
    edgeEndpoints: selectedIps.map((ip) => `${ip}:7844`),
  };
}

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
    // PATH 未包含 Homebrew 时走常见安装路径兜底。
  }

  if (!resolvedPath) {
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
  #pendingQuickUrl: string | null = null;
  #registered = false;
  #forceDirectBypass = false;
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
    this.#forceDirectBypass = false;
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
    this.#pendingQuickUrl = null;
    this.#registered = false;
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
    this.#pendingQuickUrl = null;
    this.#registered = false;
    this.#error = undefined;
    this.#onChange();

    const bypass = await resolveEdgeBypassIfNeeded(this.#forceDirectBypass);
    if (bypass) {
      this.#appendLog(
        `[sololab] 检测到 TUN / Fake-IP 代理环境，启用物理网卡直连 Cloudflare 边缘节点 (${bypass.bindAddress ?? "default"} -> ${bypass.edgeEndpoints[0] ?? ""})`,
      );
    }

    const args = this.#buildArgs(options, bypass);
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

  #buildArgs(options: TunnelStartOptions, bypass: EdgeBypassConfig | null): string[] {
    const common = ["tunnel", "--protocol", "http2", "--no-autoupdate"];
    if (bypass?.bindAddress) {
      common.push("--edge-bind-address", bypass.bindAddress);
    }
    if (bypass && bypass.edgeEndpoints.length > 0) {
      for (const ep of bypass.edgeEndpoints) {
        common.push("--edge", ep);
      }
    }
    if (options.mode === "quick") {
      return [...common, "--url", `http://127.0.0.1:${options.localPort}`];
    }
    return [...common, "run"];
  }

  #handleLogLine(line: string, mode: RemoteTunnelMode): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    this.#appendLog(trimmed);

    if (mode === "quick") {
      const detectedUrl = extractQuickTunnelUrl(trimmed);
      if (detectedUrl) {
        this.#pendingQuickUrl = detectedUrl;
        if (this.#registered) {
          this.#publicUrl = detectedUrl;
          this.#markRunning();
        }
        return;
      }
    }

    if (TUNNEL_REGISTERED_RE.test(trimmed)) {
      this.#registered = true;
      if (mode === "quick") {
        if (this.#pendingQuickUrl) {
          this.#publicUrl = this.#pendingQuickUrl;
          this.#markRunning();
        }
      } else {
        this.#markRunning();
      }
      return;
    }

    if (!this.#registered && PRECHECK_HARD_FAIL_RE.test(trimmed)) {
      // 如果常规路由没通过 7844 端口自检，立刻标记启用物理网卡直连模式重拉一次。
      if (!this.#forceDirectBypass && this.#activeOptions && this.#child) {
        this.#forceDirectBypass = true;
        const currentChild = this.#child;
        this.#child = null;
        void this.#terminateChild(currentChild).then(() => {
          if (!this.#stopping && this.#activeOptions) {
            void this.#spawnTunnel(this.#activeOptions);
          }
        });
        return;
      }
      this.#state = "error";
      this.#error = "无法连接 Cloudflare 边缘 7844 端口，请检查防火墙或网络设置";
      this.#onChange();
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
