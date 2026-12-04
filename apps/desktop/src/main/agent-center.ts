/**
 * ACP Agent 中心：全应用统一管理当前活跃的 ACP Agent 连接与会话。
 *
 * 界面经 IPC（Block 2 接入）是第一个使用方，以后的 personal agent 可以直接在主进程里调。
 * 中心负责：
 * - 按 `AgentConfigStore` 选中的预设（默认 `agy acp`）拉起子进程并完成 ACP 握手；
 * - 转发会话 RPC（new/list/load/fork/close/prompt/cancel/setConfigOption/setMode），
 *   并在 new/load/fork 时自动挂载本机 `sololab_notes` HTTP MCP；
 * - 暂存尚未答复的 `session/request_permission` 请求，界面刷新或重新订阅时自动补发；
 * - 记录每个新建/分叉会话的发起方（`ThreadOrigins`）；
 * - 进程意外退出时自动退避重启（最多连续 5 次，稳定运行 60 秒后计数清零）；
 * - 检测到 ACP `auth_required`（-32000）错误时推送 `authRequired` 事件，引导用户用官方 CLI 登录。
 */
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, isAbsolute, resolve } from "node:path";
import {
  AcpClient,
  type AgentConnectionState,
  type AgentEvent,
  type CloseSessionResponse,
  type ContentBlock,
  type ForkSessionResponse,
  type Implementation,
  type InitializeResponse,
  isAuthRequiredError,
  type LineTransport,
  type ListSessionsResponse,
  type LoadSessionResponse,
  type McpServer,
  type PendingPermission,
  type PromptResponse,
  type RequestPermissionOutcome,
  type RequestPermissionResponse,
  type SetSessionConfigOptionRequest,
  type SetSessionConfigOptionResponse,
  type SetSessionModeResponse,
} from "@sololab/agent-protocol";
import type {
  AgentCancelParams,
  AgentCloseSessionParams,
  AgentConfigInput,
  AgentConfigSnapshot,
  AgentConnectResult,
  AgentForkSessionParams,
  AgentListSessionsParams,
  AgentLoadSessionParams,
  AgentNewSessionParams,
  AgentNewSessionResult,
  AgentPreset,
  AgentPresetId,
  AgentProbeResult,
  AgentPromptInput,
  AgentPromptParams,
  AgentSetConfigOptionParams,
  AgentSetModeParams,
  AgentStatus,
} from "../shared/agent.ts";
import { AgentBridge, type AgentLaunch } from "./agent-bridge.ts";
import type { AgentConfigStore } from "./agent-config.ts";
import { NOTES_MCP_NAME } from "./notes-mcp.ts";
import type { ThreadOrigin, ThreadOrigins } from "./thread-origins.ts";
import type { UsageTracker } from "./usage-tracker.ts";

/** 意外退出后的重启退避间隔。用完后停止自动重启，等待用户手动重连。 */
const RESTART_DELAYS_MS = [500, 1000, 2000, 4000, 8000];
/** 稳定运行满 60 秒后退出不算连续崩溃，重启次数归零。 */
const STABLE_MS = 60_000;
/** 单张本地图片附件最大 5 MB，避免 base64 编码后超过 stdio 8 MB 单行消息限制。 */
const MAX_LOCAL_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
};

type PendingPermissionEntry = {
  permission: PendingPermission;
  resolve: (response: RequestPermissionResponse) => void;
  cleanup: () => void;
};

export type AgentCenterOptions = {
  config: AgentConfigStore;
  clientInfo: Implementation;
  origins: ThreadOrigins;
  /** 可选：读取当前本机 sololab_notes HTTP MCP 地址。 */
  getNotesMcpUrl?: () => Promise<string | undefined>;
  /** 可选：「无项目新聊天」省略 cwd 时的回退工作目录，默认 os.homedir()。 */
  defaultCwd?: string;
  /** 可选：ACP 会话用量与活跃任务跟踪器。 */
  usageTracker?: UsageTracker;
  /** 测试用：自定义子进程启动命令，跳过本机 CLI 路径解析。 */
  launchOverride?: () => Promise<AgentLaunch & { preset?: AgentPreset }>;
  /** 测试用：覆盖自动重启退避序列与稳定时长。 */
  restartDelaysMs?: number[];
  stableMs?: number;
};

async function resolvePromptBlocks(inputs: AgentPromptInput[]): Promise<ContentBlock[]> {
  const blocks: ContentBlock[] = [];
  for (const item of inputs) {
    if (item.type !== "localImage") {
      blocks.push(item);
      continue;
    }
    if (!item.path || !isAbsolute(item.path)) {
      throw new Error("本地图片路径必须是绝对路径");
    }
    const bytes = await readFile(item.path);
    if (bytes.byteLength > MAX_LOCAL_IMAGE_BYTES) {
      throw new Error("图片体积超过 5 MB，无法直接发给 ACP Agent");
    }
    const mimeType =
      IMAGE_MIME_BY_EXT[extname(item.path).toLowerCase()] ?? "application/octet-stream";
    blocks.push({
      type: "image",
      data: bytes.toString("base64"),
      mimeType,
    });
  }
  return blocks;
}

export class AgentCenter {
  readonly #options: AgentCenterOptions;
  readonly #bridge: AgentBridge;
  readonly #listeners = new Set<(event: AgentEvent) => void>();
  readonly #pending = new Map<string, PendingPermissionEntry>();
  #transport: {
    messages: Set<(line: string) => void>;
    closes: Set<(reason: string) => void>;
  } = {
    messages: new Set(),
    closes: new Set(),
  };
  #client: AcpClient | undefined;
  #initialized: InitializeResponse | undefined;
  #activePreset: AgentPreset | undefined;
  #connecting: Promise<AgentConnectResult> | undefined;
  #state: AgentConnectionState = "idle";
  #lastReason: string | undefined;
  #startedAt = 0;
  #restartAttempts = 0;
  #restartTimer: NodeJS.Timeout | undefined;
  #nextPermissionId = 1;
  #stopping = false;
  #shuttingDown = false;

  constructor(options: AgentCenterOptions) {
    this.#options = options;
    this.#bridge = new AgentBridge({
      onMessage: (line) => {
        for (const listener of this.#transport.messages) listener(line);
      },
      onClose: (reason) => this.#onClosed(reason),
    });
  }

  /** 确保当前 ACP Agent 进程已拉起并完成握手。并发调用共用同一次启动。 */
  connect(): Promise<AgentConnectResult> {
    if (this.#shuttingDown) return Promise.reject(new Error("SoloLab 正在退出"));
    if (this.#client && !this.#client.closed && this.#initialized && this.#activePreset) {
      return Promise.resolve(this.#connectResult(this.#initialized, this.#activePreset));
    }
    this.#connecting ??= this.#start().catch((error: unknown) => {
      this.#connecting = undefined;
      this.#setState("error", error instanceof Error ? error.message : String(error));
      throw error;
    });
    return this.#connecting;
  }

  /** 返回当前连接状态、预设、CLI 探测结果和 sololab_notes MCP 状态。 */
  async status(): Promise<AgentStatus> {
    const [snapshot, probe, mcpUrl] = await Promise.all([
      this.#options.config.load(),
      this.#options.config.probe(),
      this.#notesMcpUrl(),
    ]);
    return {
      state: this.#state,
      reason: this.#lastReason,
      activePreset: this.#activePreset ?? snapshot.activePreset,
      probe,
      agentInfo: this.#initialized?.agentInfo ?? null,
      agentCapabilities: this.#initialized?.agentCapabilities ?? null,
      authMethods: this.#initialized?.authMethods ?? [],
      notesMcp: {
        name: NOTES_MCP_NAME,
        running: Boolean(mcpUrl),
        url: mcpUrl ?? null,
      },
      scratchCwd: this.#scratchCwd(),
    };
  }

  async listSessions(params: AgentListSessionsParams = {}): Promise<ListSessionsResponse> {
    const client = await this.#ensureClient();
    return this.#runRpc(() =>
      client.listSessions({
        cwd: params.cwd,
        cursor: params.cursor,
      }),
    );
  }

  async newSession(
    params: AgentNewSessionParams = {},
    origin: ThreadOrigin = "user",
  ): Promise<AgentNewSessionResult> {
    const client = await this.#ensureClient();
    const mcpServers = await this.#mcpServers();
    const rawCwd = params.cwd?.trim();
    if (rawCwd && !isAbsolute(rawCwd)) throw new Error("会话工作目录必须是绝对路径");
    let cwd: string;
    if (rawCwd) {
      cwd = resolve(rawCwd);
    } else {
      cwd = this.#scratchCwd();
      await mkdir(cwd, { recursive: true });
    }
    const response = await this.#runRpc(() =>
      client.newSession({
        cwd,
        additionalDirectories: params.additionalDirectories,
        mcpServers,
      }),
    );
    this.#options.usageTracker?.recordSessionConfig(response.sessionId, response.configOptions);
    await this.#options.origins.record(response.sessionId, origin).catch(() => {});
    return { ...response, cwd };
  }

  async loadSession(params: AgentLoadSessionParams): Promise<LoadSessionResponse> {
    const client = await this.#ensureClient();
    const mcpServers = await this.#mcpServers();
    const response = await this.#runRpc(() =>
      client.loadSession({
        sessionId: params.sessionId,
        cwd: params.cwd,
        additionalDirectories: params.additionalDirectories,
        mcpServers,
      }),
    );
    this.#options.usageTracker?.recordSessionConfig(params.sessionId, response.configOptions);
    return response;
  }

  async forkSession(
    params: AgentForkSessionParams,
    origin: ThreadOrigin = "user",
  ): Promise<ForkSessionResponse> {
    const client = await this.#ensureClient();
    const mcpServers = await this.#mcpServers();
    const response = await this.#runRpc(() =>
      client.forkSession({
        sessionId: params.sessionId,
        cwd: params.cwd,
        additionalDirectories: params.additionalDirectories,
        mcpServers,
      }),
    );
    this.#options.usageTracker?.recordSessionConfig(response.sessionId, response.configOptions);
    await this.#options.origins.record(response.sessionId, origin).catch(() => {});
    return response;
  }

  async closeSession(params: AgentCloseSessionParams): Promise<CloseSessionResponse> {
    const client = await this.#ensureClient();
    return this.#runRpc(() => client.closeSession({ sessionId: params.sessionId }));
  }

  async prompt(params: AgentPromptParams): Promise<PromptResponse> {
    const client = await this.#ensureClient();
    const blocks = await resolvePromptBlocks(params.prompt);
    const finish = this.#options.usageTracker?.beginPrompt(
      params.sessionId,
      this.#activePreset?.id ?? "agy",
    );
    try {
      const response = await this.#runRpc(() =>
        client.prompt({
          sessionId: params.sessionId,
          prompt: blocks,
        }),
      );
      finish?.(response);
      return response;
    } catch (error) {
      finish?.();
      throw error;
    }
  }

  async cancel(params: AgentCancelParams): Promise<void> {
    const client = this.#client;
    if (!client || client.closed) return;
    await this.#runRpc(() => client.cancel({ sessionId: params.sessionId }));
  }

  async setConfigOption(
    params: AgentSetConfigOptionParams,
  ): Promise<SetSessionConfigOptionResponse> {
    const client = await this.#ensureClient();
    const request: SetSessionConfigOptionRequest =
      typeof params.value === "boolean"
        ? {
            sessionId: params.sessionId,
            configId: params.configId,
            type: "boolean",
            value: params.value,
          }
        : {
            sessionId: params.sessionId,
            configId: params.configId,
            value: params.value,
          };
    const response = await this.#runRpc(() => client.setConfigOption(request));
    this.#options.usageTracker?.recordSessionConfig(params.sessionId, response.configOptions);
    return response;
  }

  async setMode(params: AgentSetModeParams): Promise<SetSessionModeResponse> {
    const client = await this.#ensureClient();
    return this.#runRpc(() =>
      client.setMode({
        sessionId: params.sessionId,
        modeId: params.modeId,
      }),
    );
  }

  /** 回复暂存中的权限审批请求。若已失效或已处理则静默忽略。 */
  respondPermission(requestId: string, outcome: RequestPermissionOutcome): void {
    const entry = this.#pending.get(requestId);
    if (!entry) return;
    this.#pending.delete(requestId);
    entry.cleanup();
    entry.resolve({ outcome });
    this.#emit({
      kind: "permissionResolved",
      requestId,
      sessionId: entry.permission.sessionId,
      reason: "responded",
    });
  }

  /** 获取当前尚未答复的权限审批快照。 */
  pendingPermissions(): PendingPermission[] {
    return Array.from(this.#pending.values(), (entry) => entry.permission);
  }

  /** 订阅中心事件。订阅时立即把所有未答复的权限审批补发一遍，防止界面刷新丢审批。 */
  subscribe(listener: (event: AgentEvent) => void): () => void {
    this.#listeners.add(listener);
    for (const entry of this.#pending.values()) {
      listener({ kind: "permissionRequested", permission: entry.permission });
    }
    return () => this.#listeners.delete(listener);
  }

  stderr(): string[] {
    return this.#bridge.stderr();
  }

  getConfig(): Promise<AgentConfigSnapshot> {
    return this.#options.config.load();
  }

  async saveConfig(input: AgentConfigInput | unknown): Promise<AgentConfigSnapshot> {
    const before = await this.#options.config.load();
    const after = await this.#options.config.save(input);
    const launchChanged =
      before.activePreset.id !== after.activePreset.id ||
      before.activePreset.command !== after.activePreset.command ||
      JSON.stringify(before.activePreset.args) !== JSON.stringify(after.activePreset.args) ||
      JSON.stringify(before.config.custom.env ?? {}) !==
        JSON.stringify(after.config.custom.env ?? {});
    if (launchChanged && (this.#bridge.running || this.#connecting)) {
      await this.#stopCurrent("已切换 ACP Agent 配置");
    }
    return after;
  }

  probeAgent(presetId?: AgentPresetId): Promise<AgentProbeResult> {
    return this.#options.config.probe(presetId);
  }

  /** 主动重启当前 ACP Agent，不算崩溃，不触发退避。 */
  async restart(): Promise<AgentConnectResult> {
    clearTimeout(this.#restartTimer);
    this.#restartTimer = undefined;
    this.#restartAttempts = 0;
    await this.#stopCurrent("正在重启 ACP Agent");
    return this.connect();
  }

  async shutdown(): Promise<void> {
    this.#shuttingDown = true;
    clearTimeout(this.#restartTimer);
    this.#restartTimer = undefined;
    this.#clearPending("closed");
    this.#options.usageTracker?.clearActive();
    await this.#bridge.shutdown();
  }

  async #ensureClient(): Promise<AcpClient> {
    await this.connect();
    const client = this.#client;
    if (!client || client.closed) throw new Error("ACP Agent 没有运行");
    return client;
  }

  async #stopCurrent(reason: string): Promise<void> {
    if (!this.#bridge.running && !this.#connecting) return;
    this.#stopping = true;
    try {
      await this.#bridge.stop(reason);
    } finally {
      this.#stopping = false;
    }
  }

  async #start(): Promise<AgentConnectResult> {
    this.#stopping = false;
    this.#setState("connecting");

    const snapshot = await this.#options.config.load();
    let launchPreset: AgentPreset = snapshot.activePreset;

    const transportChannel = {
      messages: new Set<(line: string) => void>(),
      closes: new Set<(reason: string) => void>(),
    };
    this.#transport = transportChannel;

    await this.#bridge.start(async () => {
      if (this.#options.launchOverride) {
        const overridden = await this.#options.launchOverride();
        if (overridden.preset) launchPreset = overridden.preset;
        return overridden;
      }
      const resolved = await this.#options.config.resolveLaunch();
      launchPreset = resolved.preset;
      return {
        bin: resolved.bin,
        args: resolved.args,
        env: resolved.env,
      };
    });

    const bridge = this.#bridge;
    const lineTransport: LineTransport = {
      send: (line) =>
        bridge.send(line).catch(() => {
          void bridge.stop("写入 ACP Agent 失败");
        }),
      onMessage: (listener) => {
        transportChannel.messages.add(listener);
        return () => transportChannel.messages.delete(listener);
      },
      onClose: (listener) => {
        transportChannel.closes.add(listener);
        return () => transportChannel.closes.delete(listener);
      },
      close: () => void bridge.stop(),
    };

    const client = AcpClient.fromLineTransport(lineTransport, {
      name: this.#options.clientInfo.name,
    });

    client.onSessionUpdate((notification) => {
      this.#options.usageTracker?.onSessionUpdate(notification);
      this.#emit({ kind: "sessionUpdate", notification });
    });

    client.onPermissionRequest((request, { signal }) => {
      return new Promise<RequestPermissionResponse>((resolve) => {
        const requestId = `perm-${this.#nextPermissionId++}`;
        const permission: PendingPermission = {
          requestId,
          sessionId: request.sessionId,
          toolCall: request.toolCall,
          options: request.options,
          meta: request._meta,
        };
        const onAbort = () => {
          if (!this.#pending.delete(requestId)) return;
          resolve({ outcome: { outcome: "cancelled" } });
          this.#emit({
            kind: "permissionResolved",
            requestId,
            sessionId: request.sessionId,
            reason: "cancelled",
          });
        };
        if (signal.aborted) {
          resolve({ outcome: { outcome: "cancelled" } });
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
        this.#pending.set(requestId, {
          permission,
          resolve,
          cleanup: () => signal.removeEventListener("abort", onAbort),
        });
        this.#emit({ kind: "permissionRequested", permission });
      });
    });

    this.#client = client;
    let initialized: InitializeResponse;
    try {
      initialized = await this.#runRpc(() =>
        client.initialize({
          clientInfo: this.#options.clientInfo,
          clientCapabilities: {},
        }),
      );
      if (client.closed) {
        throw new Error("ACP Agent 在握手期间退出");
      }
    } catch (error) {
      this.#client = undefined;
      this.#initialized = undefined;
      this.#stopping = true;
      try {
        client.close("ACP 握手失败");
        await this.#bridge.stop("ACP 握手失败");
      } finally {
        this.#stopping = false;
      }
      throw error;
    }

    this.#initialized = initialized;
    this.#activePreset = launchPreset;
    this.#startedAt = Date.now();
    this.#setState("ready");
    return this.#connectResult(initialized, launchPreset);
  }

  #onClosed(reason: string): void {
    for (const listener of this.#transport.closes) listener(reason);
    this.#client = undefined;
    this.#initialized = undefined;
    this.#connecting = undefined;
    this.#clearPending("closed");
    this.#options.usageTracker?.clearActive();
    this.#setState("closed", reason);

    if (this.#stopping || this.#shuttingDown) {
      this.#stopping = false;
      return;
    }
    if (
      this.#startedAt > 0 &&
      Date.now() - this.#startedAt >= (this.#options.stableMs ?? STABLE_MS)
    ) {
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
      this.connect().catch(() => {
        // 启动前失败不会触发 bridge onClose，在这里继续排下一次退避。
        this.#scheduleRestart();
      });
    }, delay);
  }

  #clearPending(reason: "cancelled" | "closed"): void {
    for (const [requestId, entry] of this.#pending) {
      entry.cleanup();
      entry.resolve({ outcome: { outcome: "cancelled" } });
      this.#emit({
        kind: "permissionResolved",
        requestId,
        sessionId: entry.permission.sessionId,
        reason,
      });
    }
    this.#pending.clear();
  }

  async #runRpc<T>(op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch (error) {
      if (isAuthRequiredError(error)) {
        const message = error instanceof Error ? error.message : String(error);
        const data =
          typeof error === "object" && error !== null && "data" in error
            ? (error as { data?: unknown }).data
            : undefined;
        this.#emit({ kind: "authRequired", message, data });
      }
      throw error;
    }
  }

  async #notesMcpUrl(): Promise<string | undefined> {
    if (!this.#options.getNotesMcpUrl) return undefined;
    try {
      return await this.#options.getNotesMcpUrl();
    } catch {
      return undefined;
    }
  }

  async #mcpServers(): Promise<McpServer[]> {
    const url = await this.#notesMcpUrl();
    if (!url) return [];
    return [
      {
        type: "http",
        name: NOTES_MCP_NAME,
        url,
        headers: [],
      },
    ];
  }

  #scratchCwd(): string {
    return resolve(this.#options.defaultCwd ?? homedir());
  }

  #connectResult(initialized: InitializeResponse, activePreset: AgentPreset): AgentConnectResult {
    return {
      protocolVersion: initialized.protocolVersion,
      agentInfo: initialized.agentInfo ?? null,
      agentCapabilities: initialized.agentCapabilities ?? null,
      authMethods: initialized.authMethods ?? [],
      activePreset,
      pendingPermissions: this.pendingPermissions(),
      scratchCwd: this.#scratchCwd(),
    };
  }

  #setState(state: AgentConnectionState, reason?: string): void {
    if (this.#state === state && this.#lastReason === reason) return;
    this.#state = state;
    this.#lastReason = reason;
    this.#emit({ kind: "stateChanged", state, ...(reason !== undefined ? { reason } : {}) });
  }

  #emit(event: AgentEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
