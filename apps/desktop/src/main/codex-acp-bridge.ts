/**
 * 内置 Codex App-Server → 标准 ACP 协议翻译桥。
 *
 * 站在上层 `AcpClient` 与 `AgentCenter` 的视角，它就是一个标准的 ACP stdio 子进程：
 * - 实现 `AgentProcessBridge` 接口，通过 `onMessage` / `onClose` 双向收发单行 JSON-RPC 2.0；
 * - 内部维护单个官方 `codex app-server --stdio` 子进程，天然复用多条 Thread 会话；
 * - 通过每会话 `config` 覆写动态注入 SoloLab 内置与外部 MCP，不改 `~/.codex/config.toml`；
 * - 完整映射模型目录、各模型思考强度、四档权限/Plan 模式、流式思考/回复/工具调用/Diff/子代理/用量、
 *   命令与文件审批以及 `request_user_input` 交互式提问卡片。
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import {
  ACP_AUTH_REQUIRED_CODE,
  AGENT_METHODS,
  type AvailableCommand,
  CLIENT_METHODS,
  type InitializeResponse,
  type PermissionOption,
  type PromptResponse,
  type RequestPermissionOutcome,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionConfigSelectOption,
  type SessionModeState,
  type SessionUpdate,
  type StopReason,
  type ToolCallUpdate,
} from "@sololab/agent-protocol";
import { AGENT_STDERR_LINES, type AgentLaunch, type AgentProcessBridge } from "./agent-bridge.ts";
import {
  type CodexAppServerNotification,
  CodexAppServerProcess,
  type CodexAppServerRequest,
  CodexAppServerRpcError,
} from "./codex-app-server.ts";
import {
  buildCodexCollaborationMode,
  buildCodexDeveloperInstructions,
  type CodexModeId,
  type CodexUserInputQuestion,
  convertAcpMcpServersToCodexConfig,
  convertPromptBlocksToCodex,
  describeCodexCommand,
  describeCodexFileChanges,
  mapCodexItemToToolUpdate,
  mapCodexModeToPolicies,
  mapCodexPlanSteps,
  normalizeAdditionalDirectories,
  parseCodexUserInputAnswers,
  replayCodexTurns,
} from "./codex-items.ts";
import { mt } from "./i18n/index.ts";

const VERSION_TIMEOUT_MS = 3_000;
const DEFAULT_MODEL_CATALOG_TTL_MS = 5_000;
const AUTH_ERROR_RE =
  /unauthorized|not logged in|not authenticated|login required|authentication|invalid api key|missing.*api.?key|\b401\b|sign in/i;

const EFFORT_LABELS: Record<string, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
  ultra: "Ultra",
};

/** Codex 的四档权限控制模式，与 SoloLab 通用权限模式一一对应。 */
export const CODEX_PERMISSION_MODES: SessionModeState = {
  currentModeId: "default",
  availableModes: [
    {
      id: "default",
      name: "default",
      get description() {
        return mt("codex.mode.default");
      },
    },
    {
      id: "accept-edits",
      name: "accept-edits",
      get description() {
        return mt("codex.mode.acceptEdits");
      },
    },
    {
      id: "auto",
      name: "auto",
      get description() {
        return mt("codex.mode.auto");
      },
    },
    {
      id: "plan",
      name: "plan",
      get description() {
        return mt("codex.mode.plan");
      },
    },
  ],
};

export function cloneCodexModes(currentModeId = "default"): SessionModeState {
  const valid = CODEX_PERMISSION_MODES.availableModes.some((mode) => mode.id === currentModeId);
  return {
    currentModeId: valid ? currentModeId : "default",
    availableModes: CODEX_PERMISSION_MODES.availableModes.map((mode) => ({ ...mode })),
  };
}

export type CodexAcpBridgeOptions = {
  onMessage: (line: string) => void;
  onClose: (reason: string) => void;
  clientInfo?: { name: string; title?: string; version: string };
  /** 可选：覆盖模型目录刷新的最小时间间隔（毫秒），测试用。 */
  modelCatalogTtlMs?: number;
  /** 可选：Codex 服务端推送实时配额变更通知时回调（供菜单栏用量即时刷新）。 */
  onRateLimitsUpdated?: (payload: unknown) => void;
};

type CodexModelCatalogEntry = {
  id: string;
  model: string;
  displayName: string;
  description: string;
  isDefault: boolean;
  defaultReasoningEffort: string | null;
  supportedReasoningEfforts: string[];
};

type TokenUsageBreakdown = {
  totalTokens: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
};

type ThreadTokenUsageSnapshot = {
  total: TokenUsageBreakdown;
  last: TokenUsageBreakdown;
  modelContextWindow: number | null;
};

type PendingUserInputState = {
  rpcId: string | number;
  itemId: string;
  turnId: string;
  questions: CodexUserInputQuestion[];
};

type ActiveCodexTurn = {
  codexTurnId: string | null;
  startedItemIds: Set<string>;
  streamedMessageIds: Set<string>;
  streamedPlanIds: Set<string>;
  streamedReasoningSummaryIds: Set<string>;
  streamedReasoningTextIds: Set<string>;
  commandOutputBuffers: Map<string, string>;
  baselineTotalUsage: TokenUsageBreakdown | null;
  latestTokenUsage: ThreadTokenUsageSnapshot | null;
  stopReason: StopReason;
  errorMessage?: string;
  isAuthError: boolean;
  settled: boolean;
  onSettled?: () => void;
  onBroken?: (error: Error) => void;
};

type ManagedCodexSession = {
  threadId: string;
  cwd: string;
  additionalDirectories: string[];
  mode: CodexModeId;
  /** 记录该会话是否进入过原生 Plan 协作模式，切回非 Plan 模式时显式传 default 退出。 */
  usedPlanMode: boolean;
  model: string;
  effort: string | null;
  mcpConfig: Record<string, unknown>;
  developerInstructions?: string;
  lastTotalUsage: TokenUsageBreakdown | null;
  activeTurn: ActiveCodexTurn | null;
  pendingUserInput: PendingUserInputState | null;
  pendingCompact: { resolve: () => void; reject: (error: Error) => void } | null;
};

type PendingClientRequest = {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
};

class AcpBridgeRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function isCodexModeId(value: string): value is CodexModeId {
  return value === "default" || value === "accept-edits" || value === "auto" || value === "plan";
}

function isCodexAuthError(message: string, codexErrorInfo?: unknown): boolean {
  if (codexErrorInfo === "unauthorized") return true;
  return AUTH_ERROR_RE.test(message);
}

function parseTokenBreakdown(raw: unknown): TokenUsageBreakdown | null {
  if (!isRecord(raw)) return null;
  return {
    totalTokens: finiteNonNeg(raw.totalTokens),
    inputTokens: finiteNonNeg(raw.inputTokens),
    cachedInputTokens: finiteNonNeg(raw.cachedInputTokens),
    cacheWriteInputTokens: finiteNonNeg(raw.cacheWriteInputTokens),
    outputTokens: finiteNonNeg(raw.outputTokens),
    reasoningOutputTokens: finiteNonNeg(raw.reasoningOutputTokens),
  };
}

function computeNonOverlappingUsage(
  latest: ThreadTokenUsageSnapshot | null,
  baseline: TokenUsageBreakdown | null,
): PromptResponse["usage"] | undefined {
  if (!latest) return undefined;

  let raw: TokenUsageBreakdown;
  if (baseline && latest.total.totalTokens > baseline.totalTokens) {
    raw = {
      totalTokens: Math.max(0, latest.total.totalTokens - baseline.totalTokens),
      inputTokens: Math.max(0, latest.total.inputTokens - baseline.inputTokens),
      cachedInputTokens: Math.max(0, latest.total.cachedInputTokens - baseline.cachedInputTokens),
      cacheWriteInputTokens: Math.max(
        0,
        latest.total.cacheWriteInputTokens - baseline.cacheWriteInputTokens,
      ),
      outputTokens: Math.max(0, latest.total.outputTokens - baseline.outputTokens),
      reasoningOutputTokens: Math.max(
        0,
        latest.total.reasoningOutputTokens - baseline.reasoningOutputTokens,
      ),
    };
  } else {
    raw = latest.last;
  }

  // Codex 的 inputTokens 包含 cachedInputTokens，outputTokens 包含 reasoningOutputTokens；
  // 折算成与 UsageStore 口径一致的非重叠拆解。
  const cachedReadTokens = Math.round(raw.cachedInputTokens);
  const cachedWriteTokens = Math.round(raw.cacheWriteInputTokens);
  const inputTokens = Math.max(0, Math.round(raw.inputTokens) - cachedReadTokens);
  const thoughtTokens = Math.round(raw.reasoningOutputTokens);
  const outputTokens = Math.max(0, Math.round(raw.outputTokens) - thoughtTokens);
  const totalTokens =
    raw.totalTokens > 0
      ? Math.round(raw.totalTokens)
      : inputTokens + cachedReadTokens + cachedWriteTokens + outputTokens + thoughtTokens;

  if (totalTokens <= 0) return undefined;

  return {
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    thoughtTokens,
    totalTokens,
  };
}

function buildBuiltinCodexCommands(): AvailableCommand[] {
  return [
    {
      name: "compact",
      description: mt("codex.cmd.compactDesc"),
    },
    {
      name: "review",
      description: mt("codex.cmd.reviewDesc"),
      input: { hint: mt("codex.cmd.reviewHint") },
    },
  ];
}

function parseVersionFromUserAgent(userAgent: unknown): string | null {
  if (typeof userAgent !== "string") return null;
  const match = /\/(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(userAgent);
  return match?.[1] ?? null;
}

function normalizeModelCatalog(rawList: unknown): CodexModelCatalogEntry[] {
  if (!Array.isArray(rawList)) return [];
  const entries: CodexModelCatalogEntry[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    if (!isRecord(item) || item.hidden === true) continue;
    const model =
      typeof item.model === "string" && item.model.trim()
        ? item.model.trim()
        : typeof item.id === "string" && item.id.trim()
          ? item.id.trim()
          : "";
    if (!model || seen.has(model)) continue;
    seen.add(model);

    const efforts: string[] = [];
    if (Array.isArray(item.supportedReasoningEfforts)) {
      for (const opt of item.supportedReasoningEfforts) {
        if (
          isRecord(opt) &&
          typeof opt.reasoningEffort === "string" &&
          opt.reasoningEffort.trim()
        ) {
          const val = opt.reasoningEffort.trim();
          if (!efforts.includes(val)) efforts.push(val);
        }
      }
    }

    const defaultEffort =
      typeof item.defaultReasoningEffort === "string" && item.defaultReasoningEffort.trim()
        ? item.defaultReasoningEffort.trim()
        : (efforts[0] ?? null);

    entries.push({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : model,
      model,
      displayName:
        typeof item.displayName === "string" && item.displayName.trim()
          ? item.displayName.trim()
          : model,
      description: typeof item.description === "string" ? item.description.trim() : "",
      isDefault: item.isDefault === true,
      defaultReasoningEffort: defaultEffort,
      supportedReasoningEfforts: efforts,
    });
  }

  return entries;
}

function inferModeFromCodexThread(
  approvalPolicy: unknown,
  sandbox: unknown,
  collaborationMode: unknown,
): CodexModeId {
  if (isRecord(collaborationMode) && collaborationMode.mode === "plan") {
    return "plan";
  }
  if (approvalPolicy === "never") {
    return "auto";
  }
  if (sandbox === "read-only" || (isRecord(sandbox) && sandbox.type === "readOnly")) {
    return "plan";
  }
  return "default";
}

function mergeThreadConfig(
  mcpConfig: Record<string, unknown>,
  additionalDirectories: readonly string[],
): Record<string, unknown> | undefined {
  const merged: Record<string, unknown> = { ...mcpConfig };
  if (additionalDirectories.length > 0) {
    merged["sandbox_workspace_write.writable_roots"] = [...additionalDirectories];
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

export class CodexAcpBridge implements AgentProcessBridge {
  readonly #events: CodexAcpBridgeOptions;
  readonly #sessions = new Map<string, ManagedCodexSession>();
  readonly #pendingClientRequests = new Map<string | number, PendingClientRequest>();
  readonly #stderr: string[] = [];

  #launch: AgentLaunch | undefined;
  #proc: CodexAppServerProcess | undefined;
  #running = false;
  #starting: Promise<void> | undefined;
  #shuttingDown = false;
  #closedReported = false;
  #nextServerRpcId = 1;
  #experimentalEnabled = true;

  #models: CodexModelCatalogEntry[] = [];
  #modelsSignature = "";
  #modelsFetchedAt = 0;
  #refreshingModels: Promise<boolean> | undefined;
  #configuredModel = "";
  #configuredEffort: string | null = null;
  #defaultModel = "";
  #defaultEffort: string | null = null;
  #availableCommands: AvailableCommand[] = buildBuiltinCodexCommands();

  constructor(events: CodexAcpBridgeOptions) {
    this.#events = events;
  }

  get running(): boolean {
    return this.#running && Boolean(this.#proc?.running);
  }

  stderr(): string[] {
    return [...this.#stderr];
  }

  /** 直接复用当前运行中的 `codex app-server` 读取最新账户配额，未运行时返回 undefined。 */
  async readRateLimits(): Promise<unknown | undefined> {
    const proc = this.#proc;
    if (!this.#running || !proc?.running) return undefined;
    return proc.request("account/rateLimits/read", {}, { timeoutMs: 15_000 });
  }

  start(prepare: () => Promise<AgentLaunch>): Promise<void> {
    if (this.#shuttingDown) return Promise.reject(new Error("SoloLab 正在退出"));
    if (this.running) return Promise.resolve();
    this.#starting ??= this.#spawnServer(prepare).finally(() => {
      this.#starting = undefined;
    });
    return this.#starting;
  }

  async #spawnServer(prepare: () => Promise<AgentLaunch>): Promise<void> {
    const launch = await prepare();
    if (this.#shuttingDown) throw new Error("SoloLab 正在退出");

    if (launch.bin.includes("/")) {
      await access(launch.bin, constants.X_OK).catch(() => {
        throw new Error(`无法启动 Codex：${launch.bin} 不存在或不可执行`);
      });
    }

    this.#stderr.length = 0;
    const proc = await CodexAppServerProcess.spawn({
      bin: launch.bin,
      args: [...launch.args, "app-server", "--stdio"],
      cwd: launch.cwd,
      env: launch.env,
      onNotification: (notification) => this.#handleNotification(notification),
      onServerRequest: (request) => {
        void this.#handleServerRequest(request);
      },
      onStderrLine: (line) => this.#pushStderr(line),
      onClose: (reason) => this.#handleProcessClosed(proc, reason),
    });

    this.#launch = launch;
    this.#proc = proc;
    this.#running = true;
    this.#closedReported = false;
  }

  async send(message: string): Promise<void> {
    if (!this.#running || !this.#proc?.running) {
      throw new Error("ACP Agent 没有运行");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    if (!isRecord(parsed)) return;

    const hasId = parsed.id !== undefined && parsed.id !== null;
    const hasMethod = typeof parsed.method === "string";

    // 上层 AcpClient 回复我们发起的 session/request_permission
    if (hasId && !hasMethod) {
      const id = parsed.id as string | number;
      const pending = this.#pendingClientRequests.get(id);
      if (!pending) return;
      this.#pendingClientRequests.delete(id);
      if ("error" in parsed && isRecord(parsed.error)) {
        const msg =
          typeof parsed.error.message === "string" ? parsed.error.message : "客户端拒绝了请求";
        pending.reject(new Error(msg));
      } else {
        pending.resolve(parsed.result);
      }
      return;
    }

    // 单向通知（如 session/cancel）
    if (hasMethod && !hasId) {
      await this.#handleClientNotification(parsed.method as string, parsed.params).catch(() => {});
      return;
    }

    // 标准 ACP 请求
    if (hasMethod && hasId) {
      const id = parsed.id as string | number;
      const method = parsed.method as string;
      void this.#handleClientRequest(method, parsed.params)
        .then((result) => {
          this.#emitJson({ jsonrpc: "2.0", id, result });
        })
        .catch((error: unknown) => {
          const code = error instanceof AcpBridgeRpcError ? error.code : -32603;
          const data = error instanceof AcpBridgeRpcError ? error.data : undefined;
          const errMessage = error instanceof Error ? error.message : String(error);
          this.#emitJson({
            jsonrpc: "2.0",
            id,
            error: {
              code,
              message: errMessage,
              ...(data !== undefined ? { data } : {}),
            },
          });
        });
    }
  }

  async stop(reason = "ACP Agent 已停止", graceMs?: number): Promise<void> {
    await this.#starting?.catch(() => {});
    const proc = this.#proc;
    if (!this.#running && !proc && this.#sessions.size === 0) {
      return;
    }
    this.#running = false;
    this.#proc = undefined;
    this.#cleanupAllState(reason);

    if (proc) {
      await proc.stop(reason, graceMs).catch(() => {});
    }

    if (!this.#closedReported) {
      this.#closedReported = true;
      this.#events.onClose(reason);
    }
  }

  async shutdown(): Promise<void> {
    this.#shuttingDown = true;
    await this.stop("ACP Agent 已停止", 800);
  }

  #handleProcessClosed(proc: CodexAppServerProcess, reason: string): void {
    if (this.#proc !== proc) return;
    this.#proc = undefined;
    this.#running = false;
    this.#cleanupAllState(reason);
    if (!this.#closedReported) {
      this.#closedReported = true;
      this.#events.onClose(reason);
    }
  }

  #cleanupAllState(reason: string): void {
    const error = new Error(reason);
    for (const pending of this.#pendingClientRequests.values()) {
      pending.reject(error);
    }
    this.#pendingClientRequests.clear();

    for (const session of this.#sessions.values()) {
      session.activeTurn?.onBroken?.(error);
      session.activeTurn = null;
      session.pendingUserInput = null;
      session.pendingCompact?.reject(error);
      session.pendingCompact = null;
    }
    this.#sessions.clear();
    this.#modelsFetchedAt = 0;
    this.#refreshingModels = undefined;
  }

  #pushStderr(line: string): void {
    if (this.#stderr.length >= AGENT_STDERR_LINES) {
      this.#stderr.shift();
    }
    this.#stderr.push(line);
  }

  #emitJson(payload: unknown): void {
    if (!this.#running && !this.#starting) return;
    this.#events.onMessage(JSON.stringify(payload));
  }

  #emitSessionUpdate(
    sessionId: string,
    update: SessionUpdate,
    meta?: Record<string, unknown>,
  ): void {
    this.#emitJson({
      jsonrpc: "2.0",
      method: CLIENT_METHODS.session_update,
      params: {
        sessionId,
        update,
        ...(meta ? { _meta: meta } : {}),
      },
    });
  }

  #sendRequestToClient<T = unknown>(method: string, params: unknown): Promise<T> {
    if (!this.#running) {
      return Promise.reject(new Error("Codex ACP 桥接尚未就绪"));
    }
    const id = `codex-acp-req-${this.#nextServerRpcId++}`;
    return new Promise<T>((resolve, reject) => {
      this.#pendingClientRequests.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      this.#emitJson({
        jsonrpc: "2.0",
        id,
        method,
        params,
      });
    });
  }

  #requireProc(): CodexAppServerProcess {
    if (!this.#proc?.running) {
      throw new AcpBridgeRpcError(-32002, "Codex App-Server 未运行");
    }
    return this.#proc;
  }

  async #readCliVersion(launch: AgentLaunch): Promise<string | null> {
    return new Promise((resolve) => {
      execFile(
        launch.bin,
        [...launch.args, "--version"],
        { timeout: VERSION_TIMEOUT_MS, env: launch.env },
        (error, stdout, stderr) => {
          if (error) {
            resolve(null);
            return;
          }
          const line = (stdout || stderr)
            .split(/\r?\n/)
            .map((entry) => entry.trim())
            .find(Boolean);
          resolve(line ?? null);
        },
      );
    });
  }

  async #handleClientNotification(method: string, params: unknown): Promise<void> {
    if (method === AGENT_METHODS.session_cancel && isRecord(params)) {
      const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
      const session = this.#sessions.get(sessionId);
      const proc = this.#proc;
      if (!session || !proc?.running) return;

      // 如果正在等待用户回答阻塞式问题，先释放挂起的 ServerRequest 再中断本轮。
      if (session.pendingUserInput) {
        const pending = session.pendingUserInput;
        session.pendingUserInput = null;
        await proc.respondToServerRequest(pending.rpcId, { answers: {} }).catch(() => {});
      }

      const turnId = session.activeTurn?.codexTurnId;
      if (turnId) {
        await proc
          .request("turn/interrupt", { threadId: session.threadId, turnId })
          .catch(() => {});
      }
    }
  }

  async #handleClientRequest(method: string, params: unknown): Promise<unknown> {
    switch (method) {
      case AGENT_METHODS.initialize:
        return this.#handleInitialize();
      case AGENT_METHODS.authenticate:
        return {};
      case AGENT_METHODS.session_list:
        return this.#handleListSessions(isRecord(params) ? params : {});
      case AGENT_METHODS.session_new:
        return this.#handleNewSession(isRecord(params) ? params : {});
      case AGENT_METHODS.session_load:
        return this.#handleLoadSession(isRecord(params) ? params : {}, true);
      case AGENT_METHODS.session_resume:
        return this.#handleLoadSession(isRecord(params) ? params : {}, false);
      case AGENT_METHODS.session_fork:
        return this.#handleForkSession(isRecord(params) ? params : {});
      case AGENT_METHODS.session_close:
        return this.#handleCloseSession(isRecord(params) ? params : {});
      case AGENT_METHODS.session_delete:
        return this.#handleDeleteSession(isRecord(params) ? params : {});
      case AGENT_METHODS.session_set_config_option:
        return this.#handleSetConfigOption(isRecord(params) ? params : {});
      case AGENT_METHODS.session_set_mode:
        return this.#handleSetMode(isRecord(params) ? params : {});
      case AGENT_METHODS.session_prompt:
        return this.#handlePrompt(isRecord(params) ? params : {});
      default:
        throw new AcpBridgeRpcError(-32601, `Codex ACP 桥接不支持方法：${method}`);
    }
  }

  async #handleInitialize(): Promise<InitializeResponse> {
    const proc = this.#requireProc();
    const clientInfo = this.#events.clientInfo ?? {
      name: "sololab",
      title: "SoloLab",
      version: "0.0.0",
    };

    let initResult: Record<string, unknown> = {};
    try {
      const res = await proc.request("initialize", {
        clientInfo,
        capabilities: { experimentalApi: true },
      });
      if (isRecord(res)) initResult = res;
      this.#experimentalEnabled = true;
    } catch (error) {
      if (error instanceof CodexAppServerRpcError && error.code === -32602) {
        const res = await proc.request("initialize", {
          clientInfo,
          capabilities: null,
        });
        if (isRecord(res)) initResult = res;
        this.#experimentalEnabled = false;
      } else {
        throw error;
      }
    }

    await proc.notify("initialized");

    const [modelsRes, configRes, cliVersion] = await Promise.all([
      proc.request("model/list", { limit: 100, includeHidden: false }).catch(() => ({ data: [] })),
      proc.request("config/read", { includeLayers: false }).catch(() => ({ config: {} })),
      this.#launch ? this.#readCliVersion(this.#launch) : Promise.resolve(null),
    ]);

    const cfg = isRecord(configRes) && isRecord(configRes.config) ? configRes.config : {};
    this.#configuredModel =
      typeof cfg.model === "string" && cfg.model.trim() ? cfg.model.trim() : "";
    this.#configuredEffort =
      typeof cfg.model_reasoning_effort === "string" && cfg.model_reasoning_effort.trim()
        ? cfg.model_reasoning_effort.trim()
        : null;

    const modelsData = isRecord(modelsRes) ? modelsRes.data : [];
    this.#applyModelCatalog(modelsData, { broadcast: false });
    this.#availableCommands = buildBuiltinCodexCommands();

    const availableModelsMeta = this.#models.map((entry) => {
      const efforts = entry.supportedReasoningEfforts;
      const hasEfforts = efforts.length > 0;
      const defaultEffort =
        entry.model === this.#defaultModel &&
        this.#defaultEffort &&
        efforts.includes(this.#defaultEffort)
          ? this.#defaultEffort
          : entry.defaultReasoningEffort && efforts.includes(entry.defaultReasoningEffort)
            ? entry.defaultReasoningEffort
            : (efforts[0] ?? null);

      return {
        modelId: entry.model,
        name: entry.displayName,
        ...(entry.description ? { description: entry.description } : {}),
        _meta: {
          supportsReasoningEffort: hasEfforts,
          ...(hasEfforts && defaultEffort
            ? {
                reasoningEffortId: "thought_level",
                reasoningEffort: defaultEffort,
                reasoningEfforts: efforts.map((value) => ({
                  value,
                  label: EFFORT_LABELS[value] ?? value,
                })),
              }
            : {}),
        },
      };
    });

    const version = parseVersionFromUserAgent(initResult.userAgent) ?? cliVersion ?? "unknown";

    return {
      protocolVersion: 1,
      agentInfo: {
        name: "codex",
        title: "Codex",
        version,
      },
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: {
          image: true,
          embeddedContext: true,
        },
        mcpCapabilities: {
          http: true,
          sse: false,
        },
        sessionCapabilities: {
          list: {},
          fork: {},
          resume: {},
          close: {},
          delete: {},
          systemPrompt: {},
        },
      },
      authMethods: [
        {
          id: "codex-auth",
          name: mt("codex.auth.name"),
          description: mt("codex.auth.desc"),
        },
      ],
      _meta: {
        ...(availableModelsMeta.length > 0
          ? {
              modelState: {
                currentModelId: this.#defaultModel || availableModelsMeta[0]?.modelId,
                availableModels: availableModelsMeta,
              },
            }
          : {}),
        availableCommands: this.#availableCommands,
      },
    };
  }

  async #handleListSessions(params: Record<string, unknown>) {
    const proc = this.#requireProc();
    const cwd = typeof params.cwd === "string" && params.cwd.trim() ? params.cwd.trim() : undefined;
    const cursor =
      typeof params.cursor === "string" && params.cursor.trim() ? params.cursor.trim() : undefined;

    const response = await proc.request("thread/list", {
      ...(cwd ? { cwd } : {}),
      ...(cursor ? { cursor } : {}),
      limit: 50,
      sortKey: "updated_at",
      sortDirection: "desc",
      archived: false,
    });

    const rawThreads = isRecord(response) && Array.isArray(response.data) ? response.data : [];
    const sessions = rawThreads
      .filter((entry): entry is Record<string, unknown> => isRecord(entry))
      .map((thread) => {
        const id = typeof thread.id === "string" ? thread.id : "";
        const threadCwd = typeof thread.cwd === "string" ? thread.cwd : homedir();
        const explicitName = typeof thread.name === "string" ? thread.name.trim() : "";
        const preview = typeof thread.preview === "string" ? thread.preview.trim() : "";
        const updatedSec =
          typeof thread.updatedAt === "number" && Number.isFinite(thread.updatedAt)
            ? thread.updatedAt
            : typeof thread.createdAt === "number" && Number.isFinite(thread.createdAt)
              ? thread.createdAt
              : Math.floor(Date.now() / 1000);
        return {
          sessionId: id,
          cwd: threadCwd,
          title: explicitName || preview || null,
          updatedAt: new Date(updatedSec * 1000).toISOString(),
        };
      })
      .filter((item) => Boolean(item.sessionId));

    const nextCursor =
      isRecord(response) && typeof response.nextCursor === "string" && response.nextCursor.trim()
        ? response.nextCursor.trim()
        : undefined;

    return {
      sessions,
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  async #handleNewSession(params: Record<string, unknown>) {
    const proc = this.#requireProc();
    await this.#refreshModelCatalog({ broadcast: true });
    const cwd = typeof params.cwd === "string" && params.cwd.trim() ? params.cwd.trim() : homedir();
    const additionalDirectories = normalizeAdditionalDirectories(params.additionalDirectories);
    const mcp = convertAcpMcpServersToCodexConfig(params.mcpServers);
    const developerInstructions = buildCodexDeveloperInstructions(
      params.systemPrompt,
      additionalDirectories,
    );
    const mode: CodexModeId = "default";
    const policies = mapCodexModeToPolicies(mode, additionalDirectories);
    const config = mergeThreadConfig(mcp.config, additionalDirectories);

    const response = await proc.request("thread/start", {
      cwd,
      ...(this.#defaultModel ? { model: this.#defaultModel } : {}),
      approvalPolicy: policies.approvalPolicy,
      sandbox: policies.sandbox,
      ...(config ? { config } : {}),
      ...(developerInstructions ? { developerInstructions } : {}),
    });

    const session = this.#registerSessionFromResponse(response, {
      fallbackCwd: cwd,
      additionalDirectories,
      mode,
      mcpConfig: mcp.config,
      developerInstructions,
    });

    this.#emitSessionUpdate(session.threadId, {
      sessionUpdate: "available_commands_update",
      availableCommands: this.#availableCommands,
    });

    return {
      sessionId: session.threadId,
      configOptions: this.#buildConfigOptions(session),
      modes: cloneCodexModes(session.mode),
    };
  }

  async #handleLoadSession(params: Record<string, unknown>, replayHistory: boolean) {
    const proc = this.#requireProc();
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (!sessionId) {
      throw new AcpBridgeRpcError(-32602, "缺少 sessionId");
    }
    await this.#refreshModelCatalog({ broadcast: true });

    const requestedCwd =
      typeof params.cwd === "string" && params.cwd.trim() ? params.cwd.trim() : undefined;
    const additionalDirectories = normalizeAdditionalDirectories(params.additionalDirectories);
    const mcp = convertAcpMcpServersToCodexConfig(params.mcpServers);
    const developerInstructions = buildCodexDeveloperInstructions(
      params.systemPrompt,
      additionalDirectories,
    );
    const existing = this.#sessions.get(sessionId);
    const config = mergeThreadConfig(mcp.config, additionalDirectories);

    const response = await proc.request("thread/resume", {
      threadId: sessionId,
      ...(requestedCwd ? { cwd: requestedCwd } : {}),
      ...(config ? { config } : {}),
      ...(developerInstructions ? { developerInstructions } : {}),
      excludeTurns: !replayHistory,
    });

    const inferredMode =
      existing?.mode ??
      (isRecord(response)
        ? inferModeFromCodexThread(
            response.approvalPolicy,
            response.sandbox,
            response.collaborationMode,
          )
        : "default");

    const session = this.#registerSessionFromResponse(response, {
      fallbackThreadId: sessionId,
      fallbackCwd: requestedCwd ?? existing?.cwd ?? homedir(),
      additionalDirectories:
        additionalDirectories.length > 0
          ? additionalDirectories
          : (existing?.additionalDirectories ?? []),
      mode: inferredMode,
      mcpConfig: mcp.config,
      developerInstructions: developerInstructions ?? existing?.developerInstructions,
    });

    if (replayHistory) {
      const turns = await this.#resolveReplayTurns(session.threadId, response);
      const replayed = replayCodexTurns(turns, session.cwd);
      for (const item of replayed) {
        this.#emitSessionUpdate(session.threadId, item.update, item.meta);
      }
    }

    this.#emitSessionUpdate(session.threadId, {
      sessionUpdate: "available_commands_update",
      availableCommands: this.#availableCommands,
    });

    return {
      configOptions: this.#buildConfigOptions(session),
      modes: cloneCodexModes(session.mode),
    };
  }

  async #resolveReplayTurns(threadId: string, resumeResponse: unknown): Promise<unknown[]> {
    const proc = this.#requireProc();
    if (
      isRecord(resumeResponse) &&
      isRecord(resumeResponse.thread) &&
      Array.isArray(resumeResponse.thread.turns) &&
      resumeResponse.thread.turns.length > 0
    ) {
      return resumeResponse.thread.turns;
    }

    // 新版分页协议：用 thread/turns/list 按正序拉取完整 turns；若服务端不支持再回退 thread/read。
    try {
      const allTurns: unknown[] = [];
      let cursor: string | undefined;
      const seenCursors = new Set<string>();
      for (let page = 0; page < 20; page += 1) {
        const res = await proc.request("thread/turns/list", {
          threadId,
          ...(cursor ? { cursor } : {}),
          limit: 100,
          sortDirection: "asc",
          itemsView: "full",
        });
        if (isRecord(res) && Array.isArray(res.data)) {
          allTurns.push(...res.data);
        }
        const next =
          isRecord(res) && typeof res.nextCursor === "string" && res.nextCursor.trim()
            ? res.nextCursor.trim()
            : undefined;
        if (!next || seenCursors.has(next)) break;
        seenCursors.add(next);
        cursor = next;
      }
      if (allTurns.length > 0) return allTurns;
    } catch {
      // 忽略，下面尝试 thread/read 兜底。
    }

    try {
      const readRes = await proc.request("thread/read", { threadId, includeTurns: true });
      if (isRecord(readRes) && isRecord(readRes.thread) && Array.isArray(readRes.thread.turns)) {
        return readRes.thread.turns;
      }
    } catch {
      // 忽略回放失败。
    }
    return [];
  }

  async #handleForkSession(params: Record<string, unknown>) {
    const proc = this.#requireProc();
    const sourceSessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (!sourceSessionId) {
      throw new AcpBridgeRpcError(-32602, "缺少源会话 sessionId");
    }
    await this.#refreshModelCatalog({ broadcast: true });

    const existing = this.#sessions.get(sourceSessionId);
    const cwd =
      typeof params.cwd === "string" && params.cwd.trim()
        ? params.cwd.trim()
        : (existing?.cwd ?? homedir());
    const additionalDirectories = normalizeAdditionalDirectories(params.additionalDirectories);
    const mcp = convertAcpMcpServersToCodexConfig(params.mcpServers);
    const developerInstructions = buildCodexDeveloperInstructions(
      params.systemPrompt,
      additionalDirectories,
    );
    const config = mergeThreadConfig(mcp.config, additionalDirectories);

    const response = await proc.request("thread/fork", {
      threadId: sourceSessionId,
      cwd,
      ...(config ? { config } : {}),
      ...(developerInstructions ? { developerInstructions } : {}),
      excludeTurns: true,
    });

    const session = this.#registerSessionFromResponse(response, {
      fallbackCwd: cwd,
      additionalDirectories,
      mode: existing?.mode ?? "default",
      mcpConfig: mcp.config,
      developerInstructions,
    });

    this.#emitSessionUpdate(session.threadId, {
      sessionUpdate: "available_commands_update",
      availableCommands: this.#availableCommands,
    });

    return {
      sessionId: session.threadId,
      configOptions: this.#buildConfigOptions(session),
      modes: cloneCodexModes(session.mode),
    };
  }

  async #cleanupLocalSession(sessionId: string, reason: string): Promise<void> {
    const session = this.#sessions.get(sessionId);
    this.#sessions.delete(sessionId);

    const proc = this.#proc;
    if (session?.pendingUserInput && proc?.running) {
      const pending = session.pendingUserInput;
      session.pendingUserInput = null;
      await proc.respondToServerRequest(pending.rpcId, { answers: {} }).catch(() => {});
    }
    if (session?.activeTurn) {
      session.activeTurn.onBroken?.(new Error(reason));
      session.activeTurn = null;
    }
    if (session?.pendingCompact) {
      session.pendingCompact.reject(new Error(reason));
      session.pendingCompact = null;
    }
  }

  async #handleCloseSession(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (!sessionId) return {};
    await this.#cleanupLocalSession(sessionId, "会话已关闭");

    const proc = this.#proc;
    if (proc?.running) {
      await proc.request("thread/unsubscribe", { threadId: sessionId }).catch(() => {});
    }
    return {};
  }

  async #handleDeleteSession(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (!sessionId) {
      throw new AcpBridgeRpcError(-32602, "缺少 sessionId");
    }
    const proc = this.#requireProc();
    await this.#cleanupLocalSession(sessionId, "会话已删除");
    await proc.request("thread/unsubscribe", { threadId: sessionId }).catch(() => {});
    try {
      await proc.request("thread/delete", { threadId: sessionId });
    } catch (error) {
      // 底层会话本身已不存在时视为删除完成；若是旧版 CLI 不支持该方法（-32601）则继续抛错让上层兜底。
      if (
        error instanceof CodexAppServerRpcError &&
        error.code !== -32601 &&
        /\b(?:not found|does not exist|no rollout)\b/i.test(error.message)
      ) {
        return {};
      }
      throw error;
    }
    return {};
  }

  async #handleSetConfigOption(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const configId = typeof params.configId === "string" ? params.configId.trim() : "";
    const value = typeof params.value === "string" ? params.value.trim() : "";
    const session = this.#requireSession(sessionId);

    if (configId === "model") {
      if (!value) throw new AcpBridgeRpcError(-32602, "缺少模型 ID");
      session.model = value;
      session.effort = this.#resolveValidEffort(value, session.effort);
      await this.#syncThreadSettings(session);
    } else if (configId === "thought_level" || configId === "reasoning_effort") {
      session.effort = this.#resolveValidEffort(session.model, value || null);
      await this.#syncThreadSettings(session);
    } else if (configId === "mode") {
      await this.#applyMode(session, value);
    } else {
      throw new AcpBridgeRpcError(-32602, `未知配置项：${configId}`);
    }

    const configOptions = this.#buildConfigOptions(session);
    this.#emitSessionUpdate(session.threadId, {
      sessionUpdate: "config_option_update",
      configOptions,
    });
    return { configOptions };
  }

  async #handleSetMode(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const modeId = typeof params.modeId === "string" ? params.modeId.trim() : "";
    const session = this.#requireSession(sessionId);
    await this.#applyMode(session, modeId);

    const configOptions = this.#buildConfigOptions(session);
    this.#emitSessionUpdate(session.threadId, {
      sessionUpdate: "config_option_update",
      configOptions,
    });
    return {};
  }

  async #applyMode(session: ManagedCodexSession, modeId: string): Promise<void> {
    if (!isCodexModeId(modeId)) {
      throw new AcpBridgeRpcError(-32602, `不支持的权限模式：${modeId}`);
    }
    session.mode = modeId;
    if (modeId === "plan") {
      session.usedPlanMode = true;
    }
    await this.#syncThreadSettings(session);
    this.#emitSessionUpdate(session.threadId, {
      sessionUpdate: "current_mode_update",
      currentModeId: modeId,
    });
  }

  async #syncThreadSettings(session: ManagedCodexSession): Promise<void> {
    const proc = this.#proc;
    if (!proc?.running) return;
    const policies = mapCodexModeToPolicies(session.mode, session.additionalDirectories);
    const shouldIncludeCollab =
      this.#experimentalEnabled && (session.mode === "plan" || session.usedPlanMode);
    const payload: Record<string, unknown> = {
      threadId: session.threadId,
      model: session.model || undefined,
      effort: session.effort,
      approvalPolicy: policies.approvalPolicy,
      sandboxPolicy: policies.sandboxPolicy,
      ...(shouldIncludeCollab && session.model
        ? {
            collaborationMode: buildCodexCollaborationMode(
              policies.collaborationModeKind,
              session.model,
              session.effort,
              session.developerInstructions,
            ),
          }
        : {}),
    };
    try {
      await proc.request("thread/settings/update", payload);
    } catch {
      // 旧版 Codex CLI 可能没有 thread/settings/update，会在下一次 turn/start 携带最新覆盖参数。
    }
  }

  async #handlePrompt(params: Record<string, unknown>): Promise<PromptResponse> {
    const proc = this.#requireProc();
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const session = this.#requireSession(sessionId);
    const { inputs, plainText } = convertPromptBlocksToCodex(params.prompt);

    // 1. 若当前会话正挂起一道阻塞式 `request_user_input`，把本次用户提交作为答案发回 Codex 并恢复等待本轮结束。
    if (session.pendingUserInput && session.activeTurn) {
      const pending = session.pendingUserInput;
      session.pendingUserInput = null;
      const turn = session.activeTurn;
      const answers = parseCodexUserInputAnswers(plainText, pending.questions);

      const resumedPromise = new Promise<void>((resolve, reject) => {
        turn.onSettled = resolve;
        turn.onBroken = reject;
      });

      await proc.respondToServerRequest(pending.rpcId, { answers });
      return this.#awaitTurnCompletion(session, turn, resumedPromise);
    }

    if (session.activeTurn) {
      throw new AcpBridgeRpcError(-32000, "当前会话正在执行中，请等待本轮结束后再发送");
    }

    const trimmedText = plainText.trim();
    const hasOnlyText = inputs.every((item) => item.type === "text");

    // 2. 拦截 `/compact` 斜杠命令 → `thread/compact/start`
    if (hasOnlyText && /^\/compact(?:\s+[\s\S]*)?$/i.test(trimmedText)) {
      await this.#runCompact(session);
      return { stopReason: "end_turn" };
    }

    // 3. 拦截 `/review [instructions]` 斜杠命令 → `review/start`
    const reviewMatch = hasOnlyText ? /^\/review(?:\s+([\s\S]*))?$/i.exec(trimmedText) : null;
    if (reviewMatch) {
      const instructions = reviewMatch[1]?.trim();
      return this.#runReview(session, instructions);
    }

    // 4. 正常对话轮次 → `turn/start`
    const turn = this.#createActiveTurn(session);
    const settledPromise = new Promise<void>((resolve, reject) => {
      turn.onSettled = resolve;
      turn.onBroken = reject;
    });
    session.activeTurn = turn;

    const policies = mapCodexModeToPolicies(session.mode, session.additionalDirectories);
    const shouldIncludeCollab =
      this.#experimentalEnabled && (session.mode === "plan" || session.usedPlanMode);
    if (session.mode === "plan") {
      session.usedPlanMode = true;
    }

    const turnStartParams: Record<string, unknown> = {
      threadId: session.threadId,
      input: inputs.length > 0 ? inputs : [{ type: "text", text: "", text_elements: [] }],
      cwd: session.cwd,
      approvalPolicy: policies.approvalPolicy,
      sandboxPolicy: policies.sandboxPolicy,
      ...(session.model ? { model: session.model } : {}),
      ...(session.effort ? { effort: session.effort } : {}),
      ...(shouldIncludeCollab && session.model
        ? {
            collaborationMode: buildCodexCollaborationMode(
              policies.collaborationModeKind,
              session.model,
              session.effort,
              session.developerInstructions,
            ),
          }
        : {}),
    };

    try {
      const startRes = await proc.request("turn/start", turnStartParams);
      if (isRecord(startRes) && isRecord(startRes.turn) && typeof startRes.turn.id === "string") {
        turn.codexTurnId = startRes.turn.id;
      }
      if (session.mode !== "plan" && session.usedPlanMode) {
        session.usedPlanMode = false;
      }
    } catch (error) {
      if (session.activeTurn === turn) {
        session.activeTurn = null;
      }
      throw this.#toAcpPromptError(error);
    }

    return this.#awaitTurnCompletion(session, turn, settledPromise);
  }

  async #runCompact(session: ManagedCodexSession): Promise<void> {
    const proc = this.#requireProc();
    const waitCompacted = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (session.pendingCompact) {
          session.pendingCompact = null;
          resolve();
        }
      }, 60_000);
      session.pendingCompact = {
        resolve: () => {
          clearTimeout(timer);
          session.pendingCompact = null;
          resolve();
        },
        reject: (error: Error) => {
          clearTimeout(timer);
          session.pendingCompact = null;
          reject(error);
        },
      };
    });

    try {
      await proc.request("thread/compact/start", { threadId: session.threadId });
      await waitCompacted;
    } catch (error) {
      session.pendingCompact = null;
      throw this.#toAcpPromptError(error);
    }
  }

  async #runReview(session: ManagedCodexSession, instructions?: string): Promise<PromptResponse> {
    const proc = this.#requireProc();
    const turn = this.#createActiveTurn(session);
    const settledPromise = new Promise<void>((resolve, reject) => {
      turn.onSettled = resolve;
      turn.onBroken = reject;
    });
    session.activeTurn = turn;

    try {
      const reviewRes = await proc.request("review/start", {
        threadId: session.threadId,
        delivery: "inline",
        target: instructions ? { type: "custom", instructions } : { type: "uncommittedChanges" },
      });
      if (
        isRecord(reviewRes) &&
        isRecord(reviewRes.turn) &&
        typeof reviewRes.turn.id === "string"
      ) {
        turn.codexTurnId = reviewRes.turn.id;
      }
    } catch (error) {
      if (session.activeTurn === turn) {
        session.activeTurn = null;
      }
      throw this.#toAcpPromptError(error);
    }

    return this.#awaitTurnCompletion(session, turn, settledPromise);
  }

  #createActiveTurn(session: ManagedCodexSession): ActiveCodexTurn {
    return {
      codexTurnId: null,
      startedItemIds: new Set(),
      streamedMessageIds: new Set(),
      streamedPlanIds: new Set(),
      streamedReasoningSummaryIds: new Set(),
      streamedReasoningTextIds: new Set(),
      commandOutputBuffers: new Map(),
      baselineTotalUsage: session.lastTotalUsage ? { ...session.lastTotalUsage } : null,
      latestTokenUsage: null,
      stopReason: "end_turn",
      isAuthError: false,
      settled: false,
    };
  }

  async #awaitTurnCompletion(
    session: ManagedCodexSession,
    turn: ActiveCodexTurn,
    settledPromise: Promise<void>,
  ): Promise<PromptResponse> {
    try {
      if (!turn.settled) {
        await settledPromise;
      }
    } catch (error) {
      if (session.activeTurn === turn) {
        session.activeTurn = null;
      }
      throw this.#toAcpPromptError(error);
    }

    // 如果是被阻塞式 `request_user_input` 提前暂停释放，保留 `session.activeTurn` 等下一条 prompt 继续接管。
    if (session.pendingUserInput && !turn.settled) {
      return { stopReason: "end_turn" };
    }

    if (session.activeTurn === turn) {
      session.activeTurn = null;
    }

    if (turn.errorMessage) {
      if (turn.isAuthError) {
        throw new AcpBridgeRpcError(ACP_AUTH_REQUIRED_CODE, turn.errorMessage);
      }
      throw new AcpBridgeRpcError(-32603, turn.errorMessage);
    }

    const usage = computeNonOverlappingUsage(turn.latestTokenUsage, turn.baselineTotalUsage);

    return {
      stopReason: turn.stopReason,
      ...(usage ? { usage } : {}),
      ...(session.model ? { _meta: { modelId: session.model } } : {}),
    };
  }

  #toAcpPromptError(error: unknown): AcpBridgeRpcError {
    if (error instanceof AcpBridgeRpcError) return error;
    const msg = error instanceof Error ? error.message : String(error);
    if (isCodexAuthError(msg)) {
      return new AcpBridgeRpcError(ACP_AUTH_REQUIRED_CODE, msg);
    }
    return new AcpBridgeRpcError(-32603, msg);
  }

  #requireSession(sessionId: string): ManagedCodexSession {
    const session = this.#sessions.get(sessionId);
    if (!session) {
      throw new AcpBridgeRpcError(-32001, `Codex 会话尚未加载或已关闭：${sessionId}`);
    }
    return session;
  }

  #registerSessionFromResponse(
    response: unknown,
    fallback: {
      fallbackThreadId?: string;
      fallbackCwd: string;
      additionalDirectories: string[];
      mode: CodexModeId;
      mcpConfig: Record<string, unknown>;
      developerInstructions?: string;
    },
  ): ManagedCodexSession {
    const record = isRecord(response) ? response : {};
    const thread = isRecord(record.thread) ? record.thread : {};
    const threadId =
      typeof thread.id === "string" && thread.id.trim()
        ? thread.id.trim()
        : (fallback.fallbackThreadId ?? `codex-${Date.now()}`);
    const cwd =
      typeof record.cwd === "string" && record.cwd.trim()
        ? record.cwd.trim()
        : typeof thread.cwd === "string" && thread.cwd.trim()
          ? thread.cwd.trim()
          : fallback.fallbackCwd;
    const model =
      typeof record.model === "string" && record.model.trim()
        ? record.model.trim()
        : typeof thread.model === "string" && thread.model.trim()
          ? thread.model.trim()
          : this.#defaultModel;
    const rawEffort =
      typeof record.reasoningEffort === "string" && record.reasoningEffort.trim()
        ? record.reasoningEffort.trim()
        : typeof thread.reasoningEffort === "string" && thread.reasoningEffort.trim()
          ? thread.reasoningEffort.trim()
          : this.#defaultEffort;
    const effort = this.#resolveValidEffort(model, rawEffort);

    const existing = this.#sessions.get(threadId);
    const session: ManagedCodexSession = {
      threadId,
      cwd,
      additionalDirectories: fallback.additionalDirectories,
      mode: fallback.mode,
      usedPlanMode: fallback.mode === "plan" || Boolean(existing?.usedPlanMode),
      model,
      effort,
      mcpConfig: fallback.mcpConfig,
      developerInstructions: fallback.developerInstructions,
      lastTotalUsage: existing?.lastTotalUsage ?? null,
      activeTurn: existing?.activeTurn ?? null,
      pendingUserInput: existing?.pendingUserInput ?? null,
      pendingCompact: existing?.pendingCompact ?? null,
    };

    this.#sessions.set(threadId, session);
    return session;
  }

  #resolveValidEffort(modelId: string, desired: string | null): string | null {
    const entry = this.#models.find((m) => m.model === modelId || m.id === modelId);
    if (!entry) return desired;
    const supported = entry.supportedReasoningEfforts;
    if (supported.length === 0) return null;
    if (desired && supported.includes(desired)) return desired;
    if (entry.defaultReasoningEffort && supported.includes(entry.defaultReasoningEffort)) {
      return entry.defaultReasoningEffort;
    }
    return supported[0] ?? null;
  }

  #buildConfigOptions(session: ManagedCodexSession): SessionConfigOption[] {
    const configOptions: SessionConfigOption[] = [];

    const modelOptions: SessionConfigSelectOption[] = this.#models.map((entry) => ({
      value: entry.model,
      name: entry.displayName,
      ...(entry.description ? { description: entry.description } : {}),
    }));

    if (session.model && !modelOptions.some((opt) => opt.value === session.model)) {
      modelOptions.unshift({
        value: session.model,
        name: session.model,
      });
    }

    if (modelOptions.length > 0) {
      configOptions.push({
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: session.model || modelOptions[0]?.value || "",
        options: modelOptions,
      });
    }

    const activeModelEntry = this.#models.find((m) => m.model === session.model);
    const efforts = activeModelEntry?.supportedReasoningEfforts ?? [];
    if (efforts.length > 0) {
      const currentEffort =
        session.effort && efforts.includes(session.effort)
          ? session.effort
          : (activeModelEntry?.defaultReasoningEffort ?? efforts[0] ?? "medium");
      configOptions.push({
        id: "thought_level",
        name: "Thinking Level",
        category: "thought_level",
        type: "select",
        currentValue: currentEffort,
        options: efforts.map((value) => ({
          value,
          name: EFFORT_LABELS[value] ?? value,
        })),
      });
    }

    configOptions.push({
      id: "mode",
      name: "Mode",
      category: "mode",
      type: "select",
      currentValue: session.mode,
      options: CODEX_PERMISSION_MODES.availableModes.map((mode) => ({
        value: mode.id,
        name: mode.name,
        description: mode.description ?? undefined,
      })),
    });

    return configOptions;
  }

  #applyModelCatalog(rawModelsData: unknown, options: { broadcast: boolean }): boolean {
    const nextModels = normalizeModelCatalog(rawModelsData);
    if (nextModels.length === 0 && this.#models.length > 0) {
      return false;
    }

    const nextSignature = JSON.stringify(
      nextModels.map((m) => [
        m.model,
        m.displayName,
        m.isDefault,
        m.defaultReasoningEffort,
        m.supportedReasoningEfforts,
      ]),
    );
    const changed = nextSignature !== this.#modelsSignature;
    this.#models = nextModels;
    this.#modelsSignature = nextSignature;
    this.#modelsFetchedAt = Date.now();

    const matchedConfigured = this.#configuredModel
      ? this.#models.find(
          (m) => m.model === this.#configuredModel || m.id === this.#configuredModel,
        )
      : undefined;
    const defaultEntry =
      matchedConfigured ?? this.#models.find((m) => m.isDefault) ?? this.#models[0];

    this.#defaultModel = defaultEntry?.model ?? this.#configuredModel;
    this.#defaultEffort = this.#resolveValidEffort(
      this.#defaultModel,
      this.#configuredEffort ?? defaultEntry?.defaultReasoningEffort ?? null,
    );

    if (changed && options.broadcast && this.#models.length > 0) {
      for (const session of this.#sessions.values()) {
        const stillAvailable = this.#models.some((m) => m.model === session.model);
        if (!stillAvailable && this.#defaultModel) {
          session.model = this.#defaultModel;
          session.effort = this.#resolveValidEffort(session.model, session.effort);
          if (!session.activeTurn) {
            void this.#syncThreadSettings(session);
          }
        } else {
          session.effort = this.#resolveValidEffort(session.model, session.effort);
        }
        this.#emitSessionUpdate(session.threadId, {
          sessionUpdate: "config_option_update",
          configOptions: this.#buildConfigOptions(session),
        });
      }
    }

    return changed;
  }

  async #refreshModelCatalog(
    options: { force?: boolean; broadcast?: boolean } = {},
  ): Promise<boolean> {
    const proc = this.#proc;
    if (!proc?.running) return false;

    const ttlMs = this.#events.modelCatalogTtlMs ?? DEFAULT_MODEL_CATALOG_TTL_MS;
    const isFresh =
      !options.force && this.#models.length > 0 && Date.now() - this.#modelsFetchedAt < ttlMs;
    if (isFresh) return false;

    if (this.#refreshingModels) {
      return this.#refreshingModels;
    }

    const broadcast = options.broadcast ?? true;
    const run = proc
      .request("model/list", { limit: 100, includeHidden: false })
      .then((res) => {
        const data = isRecord(res) ? res.data : [];
        return this.#applyModelCatalog(data, { broadcast });
      })
      .catch(() => false)
      .finally(() => {
        if (this.#refreshingModels === run) {
          this.#refreshingModels = undefined;
        }
      });

    this.#refreshingModels = run;
    return run;
  }

  #handleNotification(notification: CodexAppServerNotification): void {
    const { method, params } = notification;

    // 账号/登录状态变化属于无 threadId 的全局通知，立即强制刷新模型目录并同步给活跃会话。
    if (method === "account/updated" || method === "account/login/completed") {
      void this.#refreshModelCatalog({ force: true, broadcast: true });
      return;
    }

    // 实时配额更新通知（无 threadId），顺手推给菜单栏用量服务。
    if (method === "account/rateLimits/updated" && isRecord(params)) {
      this.#events.onRateLimitsUpdated?.(params);
      return;
    }

    if (!isRecord(params)) return;
    const threadId = typeof params.threadId === "string" ? params.threadId : "";
    if (!threadId) return;
    const session = this.#sessions.get(threadId);
    if (!session) return;
    const turn = session.activeTurn;

    switch (method) {
      case "turn/started": {
        if (turn && isRecord(params.turn) && typeof params.turn.id === "string") {
          turn.codexTurnId ??= params.turn.id;
        }
        return;
      }

      case "item/agentMessage/delta": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        const delta = typeof params.delta === "string" ? params.delta : "";
        if (!delta) return;
        if (itemId) turn?.streamedMessageIds.add(itemId);
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "agent_message_chunk",
          messageId: itemId || undefined,
          content: { type: "text", text: delta },
        });
        return;
      }

      case "item/plan/delta": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        const delta = typeof params.delta === "string" ? params.delta : "";
        if (!delta) return;
        if (itemId) turn?.streamedPlanIds.add(itemId);
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "agent_message_chunk",
          messageId: itemId || undefined,
          content: { type: "text", text: delta },
        });
        return;
      }

      case "item/reasoning/summaryPartAdded": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        if (itemId && turn?.streamedReasoningSummaryIds.has(itemId)) {
          this.#emitSessionUpdate(threadId, {
            sessionUpdate: "agent_thought_chunk",
            messageId: itemId,
            content: { type: "text", text: "\n\n" },
          });
        }
        return;
      }

      case "item/reasoning/summaryTextDelta": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        const delta = typeof params.delta === "string" ? params.delta : "";
        if (!delta) return;
        if (itemId) turn?.streamedReasoningSummaryIds.add(itemId);
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "agent_thought_chunk",
          messageId: itemId || undefined,
          content: { type: "text", text: delta },
        });
        return;
      }

      case "item/reasoning/textDelta": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        const delta = typeof params.delta === "string" ? params.delta : "";
        if (!delta) return;
        // 如果已经在推摘要流，不重复拼接原始推理正文。
        if (itemId && turn?.streamedReasoningSummaryIds.has(itemId)) return;
        if (itemId) turn?.streamedReasoningTextIds.add(itemId);
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "agent_thought_chunk",
          messageId: itemId || undefined,
          content: { type: "text", text: delta },
        });
        return;
      }

      case "item/commandExecution/outputDelta": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        const delta = typeof params.delta === "string" ? params.delta : "";
        if (!itemId || !delta) return;
        const prev = turn?.commandOutputBuffers.get(itemId) ?? "";
        const next = prev + delta;
        turn?.commandOutputBuffers.set(itemId, next);
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "tool_call_update",
          toolCallId: itemId,
          status: "in_progress",
          content: [{ type: "content", content: { type: "text", text: next } }],
        });
        return;
      }

      case "item/fileChange/patchUpdated": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        if (!itemId) return;
        const desc = describeCodexFileChanges(params.changes, session.cwd);
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "tool_call_update",
          toolCallId: itemId,
          title: desc.title,
          kind: "edit",
          status: "in_progress",
          locations: desc.locations,
          ...(desc.content.length > 0 ? { content: desc.content } : {}),
        });
        return;
      }

      case "item/mcpToolCall/progress": {
        const itemId = typeof params.itemId === "string" ? params.itemId : "";
        const message = typeof params.message === "string" ? params.message.trim() : "";
        if (!itemId || !message) return;
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "tool_call_update",
          toolCallId: itemId,
          status: "in_progress",
          content: [{ type: "content", content: { type: "text", text: message } }],
        });
        return;
      }

      case "item/started": {
        if (!isRecord(params.item)) return;
        const item = params.item;
        const itemId = typeof item.id === "string" ? item.id : "";
        const mapped = mapCodexItemToToolUpdate(item, session.cwd, "start");
        if (mapped) {
          if (itemId) turn?.startedItemIds.add(itemId);
          this.#emitSessionUpdate(threadId, mapped.update, mapped.meta);
        }
        return;
      }

      case "item/completed": {
        if (!isRecord(params.item)) return;
        const item = params.item;
        const itemId = typeof item.id === "string" ? item.id : "";
        const type = typeof item.type === "string" ? item.type : "";

        if (type === "agentMessage") {
          const text = typeof item.text === "string" ? item.text : "";
          if (text && (!itemId || !turn?.streamedMessageIds.has(itemId))) {
            this.#emitSessionUpdate(threadId, {
              sessionUpdate: "agent_message_chunk",
              messageId: itemId || undefined,
              content: { type: "text", text },
            });
          }
          if (Array.isArray(item.questions) && item.questions.length > 0) {
            this.#emitSessionUpdate(threadId, {
              sessionUpdate: "tool_call",
              toolCallId: itemId ? `${itemId}-questions` : `codex-q-${Date.now()}`,
              name: "request_user_input",
              title: mt("codex.tool.userInput"),
              kind: "other",
              status: "completed",
              rawInput: { questions: item.questions },
            });
          }
          return;
        }

        if (type === "plan") {
          const text = typeof item.text === "string" ? item.text : "";
          if (text && (!itemId || !turn?.streamedPlanIds.has(itemId))) {
            this.#emitSessionUpdate(threadId, {
              sessionUpdate: "agent_message_chunk",
              messageId: itemId || undefined,
              content: { type: "text", text },
            });
          }
          return;
        }

        if (type === "reasoning") {
          const alreadyStreamed =
            Boolean(itemId) &&
            (Boolean(turn?.streamedReasoningSummaryIds.has(itemId)) ||
              Boolean(turn?.streamedReasoningTextIds.has(itemId)));
          if (!alreadyStreamed) {
            const summaryParts = Array.isArray(item.summary)
              ? item.summary.filter(
                  (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
                )
              : [];
            const contentParts = Array.isArray(item.content)
              ? item.content.filter(
                  (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
                )
              : [];
            const text = (summaryParts.length > 0 ? summaryParts : contentParts)
              .join("\n\n")
              .trim();
            if (text) {
              this.#emitSessionUpdate(threadId, {
                sessionUpdate: "agent_thought_chunk",
                messageId: itemId || undefined,
                content: { type: "text", text },
              });
            }
          }
          return;
        }

        if (type === "contextCompaction") {
          this.#emitSessionUpdate(threadId, {
            sessionUpdate: "compaction_update",
            compactionId: itemId || `codex-compact-${Date.now()}`,
            status: "completed",
          });
          session.pendingCompact?.resolve();
          return;
        }

        const phase = itemId && turn?.startedItemIds.has(itemId) ? "complete" : "replay";
        const mapped = mapCodexItemToToolUpdate(item, session.cwd, phase);
        if (mapped) {
          this.#emitSessionUpdate(threadId, mapped.update, mapped.meta);
        }
        return;
      }

      case "turn/plan/updated": {
        const entries = mapCodexPlanSteps(params.plan);
        if (entries.length > 0) {
          this.#emitSessionUpdate(threadId, {
            sessionUpdate: "plan",
            entries,
          });
        }
        return;
      }

      case "thread/tokenUsage/updated": {
        if (!isRecord(params.tokenUsage)) return;
        const total = parseTokenBreakdown(params.tokenUsage.total);
        const last = parseTokenBreakdown(params.tokenUsage.last);
        const modelContextWindow =
          typeof params.tokenUsage.modelContextWindow === "number" &&
          Number.isFinite(params.tokenUsage.modelContextWindow) &&
          params.tokenUsage.modelContextWindow > 0
            ? Math.round(params.tokenUsage.modelContextWindow)
            : null;

        if (total && last) {
          session.lastTotalUsage = total;
          if (turn) {
            turn.latestTokenUsage = { total, last, modelContextWindow };
          }
          if (modelContextWindow && last.totalTokens > 0) {
            this.#emitSessionUpdate(threadId, {
              sessionUpdate: "usage_update",
              used: Math.round(last.totalTokens),
              size: modelContextWindow,
            });
          }
        }
        return;
      }

      case "thread/name/updated": {
        const title = typeof params.threadName === "string" ? params.threadName : null;
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "session_info_update",
          title,
        });
        return;
      }

      case "thread/compacted": {
        this.#emitSessionUpdate(threadId, {
          sessionUpdate: "compaction_update",
          compactionId:
            typeof params.turnId === "string" && params.turnId
              ? `codex-compact-${params.turnId}`
              : `codex-compact-${Date.now()}`,
          status: "completed",
        });
        session.pendingCompact?.resolve();
        return;
      }

      case "error": {
        if (params.willRetry === true) return;
        const errRecord = isRecord(params.error) ? params.error : undefined;
        const message =
          typeof errRecord?.message === "string" && errRecord.message.trim()
            ? errRecord.message.trim()
            : typeof params.message === "string" && params.message.trim()
              ? params.message.trim()
              : "";
        if (message && turn) {
          turn.errorMessage = message;
          turn.isAuthError = isCodexAuthError(message, errRecord?.codexErrorInfo);
        }
        return;
      }

      case "turn/completed": {
        if (!turn) return;
        const turnRecord = isRecord(params.turn) ? params.turn : {};
        const status = typeof turnRecord.status === "string" ? turnRecord.status : "completed";
        if (status === "interrupted") {
          turn.stopReason = "cancelled";
        } else if (status === "failed") {
          const errObj = isRecord(turnRecord.error) ? turnRecord.error : undefined;
          const message =
            typeof errObj?.message === "string" && errObj.message.trim()
              ? errObj.message.trim()
              : (turn.errorMessage ?? "Codex 执行失败");
          turn.errorMessage = message;
          turn.isAuthError = turn.isAuthError || isCodexAuthError(message, errObj?.codexErrorInfo);
        } else {
          turn.stopReason = "end_turn";
        }
        turn.settled = true;
        session.pendingUserInput = null;
        turn.onSettled?.();
      }
    }
  }

  async #handleServerRequest(request: CodexAppServerRequest): Promise<void> {
    const proc = this.#proc;
    if (!proc?.running) return;
    const params = isRecord(request.params) ? request.params : {};
    const threadId =
      typeof params.threadId === "string"
        ? params.threadId
        : typeof params.conversationId === "string"
          ? params.conversationId
          : "";
    const session = threadId ? this.#sessions.get(threadId) : undefined;

    if (
      request.method === "item/commandExecution/requestApproval" ||
      request.method === "execCommandApproval"
    ) {
      await this.#handleCommandApproval(proc, session, threadId, request.id, params);
      return;
    }

    if (
      request.method === "item/fileChange/requestApproval" ||
      request.method === "applyPatchApproval"
    ) {
      await this.#handleFileChangeApproval(proc, session, threadId, request.id, params);
      return;
    }

    if (request.method === "item/permissions/requestApproval") {
      await this.#handlePermissionsApproval(proc, session, threadId, request.id, params);
      return;
    }

    if (request.method === "item/tool/requestUserInput") {
      await this.#handleUserInputRequest(proc, session, threadId, request.id, params);
      return;
    }

    await proc
      .rejectServerRequest(request.id, -32601, `不支持的服务端请求：${request.method}`)
      .catch(() => {});
  }

  async #handleCommandApproval(
    proc: CodexAppServerProcess,
    session: ManagedCodexSession | undefined,
    threadId: string,
    rpcId: string | number,
    params: Record<string, unknown>,
  ): Promise<void> {
    if (session?.mode === "auto") {
      await proc.respondToServerRequest(rpcId, { decision: "accept" }).catch(() => {});
      return;
    }

    const command =
      typeof params.command === "string"
        ? params.command
        : Array.isArray(params.command)
          ? params.command.filter((x): x is string => typeof x === "string").join(" ")
          : "";
    const cwd =
      typeof params.cwd === "string" && params.cwd.trim()
        ? params.cwd.trim()
        : (session?.cwd ?? homedir());
    const desc = describeCodexCommand(command, params.commandActions, cwd);
    const toolCallId =
      typeof params.itemId === "string" && params.itemId
        ? params.itemId
        : typeof params.callId === "string" && params.callId
          ? params.callId
          : `codex-cmd-${rpcId}`;
    const reason =
      typeof params.reason === "string" && params.reason.trim() ? params.reason.trim() : undefined;

    const toolCall: ToolCallUpdate = {
      toolCallId,
      name: desc.name,
      title: desc.title,
      kind: desc.kind,
      status: "pending",
      locations: desc.locations,
      rawInput: {
        command,
        cwd,
        ...(reason ? { reason } : {}),
      },
    };
    const options: PermissionOption[] = [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      { optionId: "allow_always", name: "Allow always", kind: "allow_always" },
      { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
    ];

    const outcome = await this.#askPermission(threadId, toolCall, options);
    const amendment = params.proposedExecpolicyAmendment;
    let decision: unknown = "cancel";
    if (outcome.outcome === "selected") {
      if (outcome.optionId === "allow_once") {
        decision = "accept";
      } else if (outcome.optionId === "allow_always") {
        decision = amendment
          ? { acceptWithExecpolicyAmendment: { execpolicy_amendment: amendment } }
          : "acceptForSession";
      } else {
        decision = "decline";
      }
    }
    await proc.respondToServerRequest(rpcId, { decision }).catch(() => {});
  }

  async #handleFileChangeApproval(
    proc: CodexAppServerProcess,
    session: ManagedCodexSession | undefined,
    threadId: string,
    rpcId: string | number,
    params: Record<string, unknown>,
  ): Promise<void> {
    const policies = session
      ? mapCodexModeToPolicies(session.mode, session.additionalDirectories)
      : undefined;
    if (policies?.autoApproveFileChanges) {
      await proc.respondToServerRequest(rpcId, { decision: "accept" }).catch(() => {});
      return;
    }

    const toolCallId =
      typeof params.itemId === "string" && params.itemId
        ? params.itemId
        : typeof params.callId === "string" && params.callId
          ? params.callId
          : `codex-file-${rpcId}`;
    const reason =
      typeof params.reason === "string" && params.reason.trim() ? params.reason.trim() : undefined;
    const grantRoot =
      typeof params.grantRoot === "string" && params.grantRoot.trim()
        ? params.grantRoot.trim()
        : undefined;

    const toolCall: ToolCallUpdate = {
      toolCallId,
      name: "apply_patch",
      title: mt("codex.tool.editDefault"),
      kind: "edit",
      status: "pending",
      ...(grantRoot ? { locations: [{ path: grantRoot }] } : {}),
      rawInput: {
        ...(reason ? { reason } : {}),
        ...(grantRoot ? { grantRoot } : {}),
      },
    };
    const options: PermissionOption[] = [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      { optionId: "allow_always", name: "Allow always", kind: "allow_always" },
      { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
    ];

    const outcome = await this.#askPermission(threadId, toolCall, options);
    let decision: string = "cancel";
    if (outcome.outcome === "selected") {
      if (outcome.optionId === "allow_once") decision = "accept";
      else if (outcome.optionId === "allow_always") decision = "acceptForSession";
      else decision = "decline";
    }
    await proc.respondToServerRequest(rpcId, { decision }).catch(() => {});
  }

  async #handlePermissionsApproval(
    proc: CodexAppServerProcess,
    session: ManagedCodexSession | undefined,
    threadId: string,
    rpcId: string | number,
    params: Record<string, unknown>,
  ): Promise<void> {
    const requestedPermissions = isRecord(params.permissions) ? params.permissions : {};
    if (session?.mode === "auto") {
      await proc
        .respondToServerRequest(rpcId, {
          permissions: requestedPermissions,
          scope: "session",
        })
        .catch(() => {});
      return;
    }

    const toolCallId =
      typeof params.itemId === "string" && params.itemId ? params.itemId : `codex-perm-${rpcId}`;
    const reason =
      typeof params.reason === "string" && params.reason.trim() ? params.reason.trim() : undefined;

    const toolCall: ToolCallUpdate = {
      toolCallId,
      name: "request_permissions",
      title: reason || mt("codex.tool.permissions"),
      kind: "other",
      status: "pending",
      rawInput: {
        ...(reason ? { reason } : {}),
        permissions: requestedPermissions,
      },
    };
    const options: PermissionOption[] = [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      { optionId: "allow_always", name: "Allow always", kind: "allow_always" },
      { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
    ];

    const outcome = await this.#askPermission(threadId, toolCall, options);
    if (outcome.outcome === "selected" && outcome.optionId === "allow_once") {
      await proc
        .respondToServerRequest(rpcId, { permissions: requestedPermissions, scope: "turn" })
        .catch(() => {});
    } else if (outcome.outcome === "selected" && outcome.optionId === "allow_always") {
      await proc
        .respondToServerRequest(rpcId, { permissions: requestedPermissions, scope: "session" })
        .catch(() => {});
    } else {
      await proc.respondToServerRequest(rpcId, { permissions: {}, scope: "turn" }).catch(() => {});
    }
  }

  async #handleUserInputRequest(
    proc: CodexAppServerProcess,
    session: ManagedCodexSession | undefined,
    threadId: string,
    rpcId: string | number,
    params: Record<string, unknown>,
  ): Promise<void> {
    const rawQuestions = Array.isArray(params.questions) ? params.questions : [];
    const questions: CodexUserInputQuestion[] = rawQuestions
      .filter((entry): entry is Record<string, unknown> => isRecord(entry))
      .map((entry, index) => ({
        id: typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `q-${index + 1}`,
        header: typeof entry.header === "string" ? entry.header : undefined,
        question: typeof entry.question === "string" ? entry.question : "",
        isOther: typeof entry.isOther === "boolean" ? entry.isOther : true,
        isSecret: typeof entry.isSecret === "boolean" ? entry.isSecret : false,
        options: Array.isArray(entry.options)
          ? (entry.options as Array<{ label: string; description?: string }>)
          : null,
      }))
      .filter((q) => Boolean(q.question || q.header));

    const itemId =
      typeof params.itemId === "string" && params.itemId ? params.itemId : `codex-q-${rpcId}`;
    const turnId = typeof params.turnId === "string" ? params.turnId : "";
    const isBlocking = params.isBlocking !== false;

    if (threadId && questions.length > 0) {
      this.#emitSessionUpdate(threadId, {
        sessionUpdate: "tool_call",
        toolCallId: itemId,
        name: "request_user_input",
        title: mt("codex.tool.userInput"),
        kind: "other",
        status: "completed",
        rawInput: { questions },
      });
    }

    if (!isBlocking || !session?.activeTurn || questions.length === 0) {
      await proc.respondToServerRequest(rpcId, { answers: {} }).catch(() => {});
      return;
    }

    // 暂停当前 ACP prompt 让前端问卷卡片可交互；用户提交下一条 prompt 时再把答案回传给 Codex。
    session.pendingUserInput = {
      rpcId,
      itemId,
      turnId,
      questions,
    };
    const resolvePrompt = session.activeTurn.onSettled;
    session.activeTurn.onSettled = undefined;
    session.activeTurn.onBroken = undefined;
    resolvePrompt?.();
  }

  async #askPermission(
    sessionId: string,
    toolCall: ToolCallUpdate,
    options: PermissionOption[],
  ): Promise<RequestPermissionOutcome> {
    if (!sessionId) return { outcome: "cancelled" };
    try {
      const response = await this.#sendRequestToClient<RequestPermissionResponse>(
        CLIENT_METHODS.session_request_permission,
        { sessionId, toolCall, options },
      );
      if (isRecord(response) && isRecord(response.outcome)) {
        const outcome = response.outcome as RequestPermissionOutcome;
        if (outcome.outcome === "selected" || outcome.outcome === "cancelled") {
          return outcome;
        }
      }
      return { outcome: "cancelled" };
    } catch {
      return { outcome: "cancelled" };
    }
  }
}
