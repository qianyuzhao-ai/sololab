/**
 * 内置 Pi RPC → 标准 ACP 协议翻译桥（路线 B）。
 *
 * 站在上层 `AcpClient` 与 `AgentCenter` 的视角，它就是一个标准的 ACP stdio 子进程：
 * - 实现 `AgentProcessBridge` 接口，通过 `onMessage` / `onClose` 双向收发单行 JSON-RPC 2.0；
 * - 内部按需管理一个或多个本机官方 `pi --mode rpc` 子进程（支持多会话并行、空闲淘汰与终端会话互通）；
 * - 借助极简内建扩展注入 SoloLab MCP、追加系统提示词和四档权限门禁审批；
 * - 完整映射流式思考/正文、工具调用与 Diff、Token 拆解/费用/上下文占用以及模型/思考档位切换。
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  ACP_AUTH_REQUIRED_CODE,
  AGENT_METHODS,
  type AvailableCommand,
  CLIENT_METHODS,
  type ContentBlock,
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
import { mt } from "./i18n/index.ts";
import { ensurePiBridgeExtension } from "./pi-bridge-extension.ts";
import { PiRpcProcess } from "./pi-rpc-process.ts";
import {
  buildPiToolResultContent,
  extractPiToolLocations,
  findPiSessionFile,
  formatPiToolTitle,
  listPiSessions,
  mapPiToolKind,
  type PiSessionSummary,
  replayPiSessionEntries,
  resolvePiSessionsDir,
} from "./pi-sessions.ts";

const MAX_ACTIVE_PROCESSES = 8;
const VERSION_TIMEOUT_MS = 3_000;
const AUTH_ERROR_RE =
  /no api key|not logged in|authentication|unauthorized|\b401\b|api key.*missing|no model|credentials|not authenticated|login required/i;

const THINKING_LEVEL_ORDER = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const THINKING_LEVEL_LABELS: Record<string, string> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
};

/** Pi 的四档权限控制模式，与 SoloLab 通用权限模式一一对应。 */
export const PI_PERMISSION_MODES: SessionModeState = {
  currentModeId: "default",
  availableModes: [
    {
      id: "default",
      name: "default",
      get description() {
        return mt("pi.mode.default");
      },
    },
    {
      id: "accept-edits",
      name: "accept-edits",
      get description() {
        return mt("pi.mode.acceptEdits");
      },
    },
    {
      id: "auto",
      name: "auto",
      get description() {
        return mt("pi.mode.auto");
      },
    },
    {
      id: "plan",
      name: "plan",
      get description() {
        return mt("pi.mode.plan");
      },
    },
  ],
};

export function clonePiModes(currentModeId = "default"): SessionModeState {
  const valid = PI_PERMISSION_MODES.availableModes.some((mode) => mode.id === currentModeId);
  return {
    currentModeId: valid ? currentModeId : "default",
    availableModes: PI_PERMISSION_MODES.availableModes.map((mode) => ({ ...mode })),
  };
}

export type PiAcpBridgeOptions = {
  onMessage: (line: string) => void;
  onClose: (reason: string) => void;
  /** 可选：内建扩展落盘目录（测试或主进程 userData/pi-bridge）。 */
  extensionDir?: string;
  /** 可选：覆盖 Pi 会话目录，便于单元测试隔离。 */
  sessionsDir?: string;
};

type PiModelInfo = {
  provider: string;
  id: string;
  name?: string;
  reasoning?: boolean;
  contextWindow?: number;
  thinkingLevelMap?: Record<string, unknown>;
};

type PiRpcState = {
  sessionId?: string;
  sessionFile?: string;
  sessionName?: string;
  model?: PiModelInfo;
  thinkingLevel?: string;
};

type PiRpcCommandInfo = {
  name?: string;
  description?: string;
  source?: string;
  sourceInfo?: {
    scope?: string;
    baseDir?: string;
  };
};

type PiMcpConfigEntry = {
  name: string;
  config: Record<string, unknown>;
};

type ActiveTurnCollector = {
  turnId: number;
  assistantSeq: number;
  currentMessageId: string;
  toolCalls: Map<string, { name: string; input: unknown }>;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  costUsd: number;
  lastStopReason?: string;
  lastErrorMessage?: string;
  lastModelId?: string;
  settled: boolean;
  aborted: boolean;
  onSettled?: () => void;
  onBroken?: (error: Error) => void;
};

type ManagedPiSession = {
  sessionId: string;
  sessionFile?: string;
  cwd: string;
  proc: PiRpcProcess;
  mode: string;
  mcpSerialized: string;
  appendSystemPrompt: string;
  availableCommands: AvailableCommand[];
  activeTurn: ActiveTurnCollector | null;
  lastUsedAt: number;
};

type PendingServerRequest = {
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

function encodePiModelId(model: PiModelInfo): string {
  return model.provider ? `${model.provider}/${model.id}` : model.id;
}

function parsePiModelKey(
  rawValue: string,
  availableModels: readonly PiModelInfo[],
): { provider: string; modelId: string } {
  const trimmed = rawValue.trim();
  const matched = availableModels.find(
    (item) => encodePiModelId(item) === trimmed || item.id === trimmed,
  );
  if (matched) {
    return { provider: matched.provider, modelId: matched.id };
  }
  const slashIndex = trimmed.indexOf("/");
  if (slashIndex > 0) {
    return {
      provider: trimmed.slice(0, slashIndex),
      modelId: trimmed.slice(slashIndex + 1),
    };
  }
  return { provider: "", modelId: trimmed };
}

function deriveSupportedThinkingLevels(
  model: PiModelInfo,
  currentModelKey: string | undefined,
  currentAvailableLevels: readonly string[],
): string[] {
  if (encodePiModelId(model) === currentModelKey && currentAvailableLevels.length > 0) {
    return [...currentAvailableLevels];
  }
  if (model.reasoning === false) {
    return ["off"];
  }
  const levelMap = isRecord(model.thinkingLevelMap) ? model.thinkingLevelMap : undefined;
  if (levelMap && Object.keys(levelMap).length > 0) {
    const supported = THINKING_LEVEL_ORDER.filter(
      (level) => level === "off" || (Object.hasOwn(levelMap, level) && levelMap[level] != null),
    );
    return supported.length > 1 ? [...supported] : ["off", "minimal", "low", "medium", "high"];
  }
  if (model.reasoning === true) {
    return ["off", "minimal", "low", "medium", "high"];
  }
  return ["off"];
}

function buildThinkingOptions(levels: readonly string[]): SessionConfigSelectOption[] {
  return levels.map((level) => ({
    value: level,
    name: THINKING_LEVEL_LABELS[level] ?? level,
  }));
}

function filterPiCommands(rawCommands: unknown, home = homedir()): AvailableCommand[] {
  const result: AvailableCommand[] = [];
  const seen = new Set<string>();
  const globalAgentsDir = join(home, ".agents");

  if (Array.isArray(rawCommands)) {
    for (const item of rawCommands as PiRpcCommandInfo[]) {
      if (!isRecord(item) || typeof item.name !== "string") continue;
      const name = item.name.trim();
      if (!name || name === "sololab-mode" || seen.has(name)) continue;

      if (item.source === "skill" && isRecord(item.sourceInfo)) {
        const baseDir = typeof item.sourceInfo.baseDir === "string" ? item.sourceInfo.baseDir : "";
        if (
          item.sourceInfo.scope === "user" &&
          (baseDir === globalAgentsDir || baseDir.endsWith("/.agents"))
        ) {
          continue;
        }
      }

      seen.add(name);
      result.push({
        name,
        description: typeof item.description === "string" ? item.description : "",
      });
    }
  }

  if (!seen.has("compact")) {
    result.push({
      name: "compact",
      description: mt("pi.cmd.compactDesc"),
      input: { hint: mt("pi.cmd.compactHint") },
    });
  }

  return result;
}

function sanitizeMcpServerName(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, "_");
  return cleaned || "mcp_server";
}

function toRecordMap(
  pairs: ReadonlyArray<{ name: string; value: string }> | undefined,
): Record<string, string> | undefined {
  if (!pairs || pairs.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const pair of pairs) {
    if (pair.name.trim()) {
      out[pair.name.trim()] = pair.value;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function convertAcpMcpServers(mcpServers: unknown): {
  entries: PiMcpConfigEntry[];
  serialized: string;
} {
  if (!Array.isArray(mcpServers)) {
    return { entries: [], serialized: "[]" };
  }
  const entries: PiMcpConfigEntry[] = [];
  const seenNamespaces = new Set<string>();

  for (const raw of mcpServers as readonly unknown[]) {
    if (!isRecord(raw) || typeof raw.name !== "string" || !raw.name.trim()) continue;
    const serverType = typeof raw.type === "string" ? raw.type : undefined;
    if (serverType === "sse" || serverType === "acp") continue;

    const name = sanitizeMcpServerName(raw.name);
    const ns = name.replace(/-/g, "_").toLowerCase();
    if (seenNamespaces.has(ns)) continue;

    if (serverType === "http" || (typeof raw.url === "string" && raw.url.trim())) {
      const url = typeof raw.url === "string" ? raw.url.trim() : "";
      if (!url) continue;
      const headers = toRecordMap(
        Array.isArray(raw.headers)
          ? (raw.headers as Array<{ name: string; value: string }>)
          : undefined,
      );
      seenNamespaces.add(ns);
      entries.push({
        name,
        config: {
          url,
          ...(headers ? { headers } : {}),
          exposure: "direct",
        },
      });
      continue;
    }

    if (typeof raw.command === "string" && raw.command.trim()) {
      const env = toRecordMap(
        Array.isArray(raw.env) ? (raw.env as Array<{ name: string; value: string }>) : undefined,
      );
      const args = Array.isArray(raw.args)
        ? raw.args.filter((item: unknown): item is string => typeof item === "string")
        : [];
      seenNamespaces.add(ns);
      entries.push({
        name,
        config: {
          command: raw.command.trim(),
          ...(args.length > 0 ? { args } : {}),
          ...(env ? { env } : {}),
          exposure: "direct",
        },
      });
    }
  }

  return {
    entries,
    serialized: JSON.stringify(entries),
  };
}

function buildAppendSystemPrompt(systemPrompt: unknown, additionalDirectories: unknown): string {
  const sections: string[] = [];
  if (isRecord(systemPrompt) && Array.isArray(systemPrompt.content)) {
    for (const block of systemPrompt.content as ContentBlock[]) {
      if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
        const trimmed = block.text.trim();
        if (trimmed) sections.push(trimmed);
      }
    }
  }
  if (Array.isArray(additionalDirectories)) {
    const dirs = additionalDirectories.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
    if (dirs.length > 0) {
      sections.push(`附加工作目录（可按需读写）：\n${dirs.map((d) => `- ${d}`).join("\n")}`);
    }
  }
  return sections.join("\n\n");
}

function convertPromptBlocksToPi(prompt: unknown): {
  message: string;
  images: Array<{ type: "image"; data: string; mimeType: string }>;
} {
  const textParts: string[] = [];
  const images: Array<{ type: "image"; data: string; mimeType: string }> = [];

  if (Array.isArray(prompt)) {
    for (const block of prompt) {
      if (!isRecord(block)) continue;
      if (block.type === "text" && typeof block.text === "string") {
        if (block.text) textParts.push(block.text);
      } else if (
        block.type === "image" &&
        typeof block.data === "string" &&
        typeof block.mimeType === "string"
      ) {
        images.push({
          type: "image",
          data: block.data,
          mimeType: block.mimeType,
        });
      } else if (block.type === "resource" && isRecord(block.resource)) {
        const uri = typeof block.resource.uri === "string" ? block.resource.uri : "resource";
        if (typeof block.resource.text === "string") {
          textParts.push(`[${uri}]\n${block.resource.text}`);
        }
      } else if (block.type === "resource_link" && typeof block.uri === "string") {
        const name = typeof block.name === "string" ? block.name : block.uri;
        textParts.push(`[资源: ${name} (${block.uri})]`);
      }
    }
  }

  return {
    message: textParts.join("\n\n"),
    images,
  };
}

function mapPiStopReason(stopReason: string | undefined, aborted: boolean): StopReason {
  if (aborted || stopReason === "aborted") return "cancelled";
  if (stopReason === "length") return "max_tokens";
  return "end_turn";
}

function isPiAuthErrorMessage(message: string): boolean {
  return AUTH_ERROR_RE.test(message);
}

export class PiAcpBridge implements AgentProcessBridge {
  readonly #events: PiAcpBridgeOptions;
  readonly #sessions = new Map<string, ManagedPiSession>();
  readonly #knownSessions = new Map<string, { sessionFile: string; cwd: string }>();
  readonly #pendingServerRequests = new Map<string | number, PendingServerRequest>();
  readonly #stderr: string[] = [];

  #launch: AgentLaunch | undefined;
  #extensionPath: string | undefined;
  #running = false;
  #starting: Promise<void> | undefined;
  #shuttingDown = false;
  #closedReported = false;
  #nextServerRpcId = 1;
  #nextTurnId = 1;
  #probeProcess: PiRpcProcess | undefined;

  constructor(events: PiAcpBridgeOptions) {
    this.#events = events;
  }

  get running(): boolean {
    return this.#running;
  }

  stderr(): string[] {
    return [...this.#stderr];
  }

  start(prepare: () => Promise<AgentLaunch>): Promise<void> {
    if (this.#shuttingDown) return Promise.reject(new Error("SoloLab 正在退出"));
    if (this.#running) return Promise.resolve();
    this.#starting ??= this.#prepareBridge(prepare).finally(() => {
      this.#starting = undefined;
    });
    return this.#starting;
  }

  async #prepareBridge(prepare: () => Promise<AgentLaunch>): Promise<void> {
    const launch = await prepare();
    if (this.#shuttingDown) throw new Error("SoloLab 正在退出");

    if (launch.bin.includes("/")) {
      await access(launch.bin, constants.X_OK).catch(() => {
        throw new Error(`无法启动 Pi：${launch.bin} 不存在或不可执行`);
      });
    }

    this.#extensionPath = await ensurePiBridgeExtension(this.#events.extensionDir);
    this.#launch = launch;
    this.#running = true;
    this.#closedReported = false;
  }

  async send(message: string): Promise<void> {
    if (!this.#running) {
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

    if (hasId && !hasMethod) {
      const id = parsed.id as string | number;
      const pending = this.#pendingServerRequests.get(id);
      if (!pending) return;
      this.#pendingServerRequests.delete(id);
      if ("error" in parsed && isRecord(parsed.error)) {
        const msg =
          typeof parsed.error.message === "string" ? parsed.error.message : "客户端拒绝了请求";
        pending.reject(new Error(msg));
      } else {
        pending.resolve(parsed.result);
      }
      return;
    }

    if (hasMethod && !hasId) {
      await this.#handleNotification(parsed.method as string, parsed.params).catch(() => {});
      return;
    }

    if (hasMethod && hasId) {
      const id = parsed.id as string | number;
      const method = parsed.method as string;
      void this.#handleRequest(method, parsed.params)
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
    if (!this.#running && this.#sessions.size === 0 && !this.#probeProcess) {
      return;
    }
    this.#running = false;

    for (const pending of this.#pendingServerRequests.values()) {
      pending.reject(new Error(reason));
    }
    this.#pendingServerRequests.clear();

    const stops: Promise<void>[] = [];
    if (this.#probeProcess) {
      stops.push(this.#probeProcess.stop(reason, graceMs));
      this.#probeProcess = undefined;
    }
    for (const session of this.#sessions.values()) {
      session.activeTurn?.onBroken?.(new Error(reason));
      session.activeTurn = null;
      stops.push(session.proc.stop(reason, graceMs));
    }
    this.#sessions.clear();
    await Promise.allSettled(stops);

    if (!this.#closedReported) {
      this.#closedReported = true;
      this.#events.onClose(reason);
    }
  }

  async shutdown(): Promise<void> {
    this.#shuttingDown = true;
    await this.stop("ACP Agent 已停止", 800);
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

  #sendServerRequest<T = unknown>(method: string, params: unknown): Promise<T> {
    if (!this.#running) {
      return Promise.reject(new Error("Pi ACP 桥接尚未就绪"));
    }
    const id = `pi-acp-req-${this.#nextServerRpcId++}`;
    return new Promise<T>((resolve, reject) => {
      this.#pendingServerRequests.set(id, {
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

  #resolveSessionsDir(): string {
    return this.#events.sessionsDir ?? resolvePiSessionsDir(this.#launch?.env);
  }

  async #readVersion(launch: AgentLaunch): Promise<string | null> {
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

  async #handleNotification(method: string, params: unknown): Promise<void> {
    if (method === AGENT_METHODS.session_cancel && isRecord(params)) {
      const sessionId = typeof params.sessionId === "string" ? params.sessionId : "";
      const session = this.#sessions.get(sessionId);
      if (!session) return;
      await session.proc.request({ type: "clear_queue" }).catch(() => {});
      await session.proc.request({ type: "abort" }).catch(() => {});
    }
  }

  async #handleRequest(method: string, params: unknown): Promise<unknown> {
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
        throw new AcpBridgeRpcError(-32601, `Pi ACP 桥接不支持方法：${method}`);
    }
  }

  async #handleInitialize(): Promise<InitializeResponse> {
    const launch = this.#launch;
    if (!launch) {
      throw new AcpBridgeRpcError(-32002, "Pi 启动参数尚未初始化");
    }

    const [version, probeData] = await Promise.all([
      this.#readVersion(launch),
      this.#runInitializeProbe(launch),
    ]);

    const currentModelKey = probeData.state.model
      ? encodePiModelId(probeData.state.model)
      : undefined;
    const currentLevels = probeData.thinkingLevels;
    const currentEffort = probeData.state.thinkingLevel;

    const availableModelsMeta = probeData.models.map((model) => {
      const modelId = encodePiModelId(model);
      const levels = deriveSupportedThinkingLevels(model, currentModelKey, currentLevels);
      const hasThinking = levels.some((level) => level !== "off");
      const defaultEffort =
        modelId === currentModelKey && currentEffort && levels.includes(currentEffort)
          ? currentEffort
          : levels.includes("medium")
            ? "medium"
            : (levels.find((l) => l !== "off") ?? levels[0]);

      return {
        modelId,
        name: model.name?.trim() || model.id,
        description: model.provider,
        _meta: {
          ...(typeof model.contextWindow === "number" && model.contextWindow > 0
            ? { totalContextTokens: model.contextWindow }
            : {}),
          supportsReasoningEffort: hasThinking,
          ...(hasThinking
            ? {
                reasoningEffortId: "thought_level",
                reasoningEffort: defaultEffort,
                reasoningEfforts: levels.map((value) => ({
                  value,
                  label: THINKING_LEVEL_LABELS[value] ?? value,
                })),
              }
            : {}),
        },
      };
    });

    return {
      protocolVersion: 1,
      agentInfo: {
        name: "pi",
        title: "Pi Coding Agent",
        version: version ?? "unknown",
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
          id: "pi-auth",
          name: mt("pi.auth.name"),
          description: mt("pi.auth.desc"),
        },
      ],
      _meta: {
        ...(availableModelsMeta.length > 0
          ? {
              modelState: {
                currentModelId: currentModelKey ?? availableModelsMeta[0]?.modelId,
                availableModels: availableModelsMeta,
              },
            }
          : {}),
        availableCommands: probeData.commands,
      },
    };
  }

  async #runInitializeProbe(launch: AgentLaunch): Promise<{
    state: PiRpcState;
    models: PiModelInfo[];
    thinkingLevels: string[];
    commands: AvailableCommand[];
  }> {
    const proc = await PiRpcProcess.spawn({
      bin: launch.bin,
      args: [...launch.args, "--mode", "rpc", "--no-session", "--offline", "--no-mcp"],
      cwd: launch.cwd,
      env: launch.env,
      onStderrLine: (line) => this.#pushStderr(line),
    });
    this.#probeProcess = proc;
    try {
      const [stateRes, modelsRes, levelsRes, commandsRes] = await Promise.all([
        proc.request<PiRpcState>({ type: "get_state" }),
        proc.request<{ models?: PiModelInfo[] }>({ type: "get_available_models" }).catch(() => ({
          models: [],
        })),
        proc
          .request<{ levels?: string[] }>({ type: "get_available_thinking_levels" })
          .catch(() => ({ levels: [] })),
        proc
          .request<{ commands?: PiRpcCommandInfo[] }>({ type: "get_commands" })
          .catch(() => ({ commands: [] })),
      ]);
      return {
        state: stateRes ?? {},
        models: Array.isArray(modelsRes?.models) ? modelsRes.models : [],
        thinkingLevels: Array.isArray(levelsRes?.levels) ? levelsRes.levels : [],
        commands: filterPiCommands(commandsRes?.commands),
      };
    } finally {
      if (this.#probeProcess === proc) {
        this.#probeProcess = undefined;
      }
      await proc.stop("初始化探测完成").catch(() => {});
    }
  }

  async #handleListSessions(params: Record<string, unknown>) {
    const cwdFilter =
      typeof params.cwd === "string" && params.cwd.trim() ? params.cwd.trim() : undefined;
    const diskSessions = await listPiSessions({
      sessionsDir: this.#resolveSessionsDir(),
      cwd: cwdFilter,
    });
    const merged = new Map<string, PiSessionSummary>();

    for (const item of diskSessions) {
      merged.set(item.sessionId, item);
      this.#knownSessions.set(item.sessionId, {
        sessionFile: item.sessionFile,
        cwd: item.cwd,
      });
    }

    for (const active of this.#sessions.values()) {
      if (cwdFilter && active.cwd !== cwdFilter) continue;
      if (!merged.has(active.sessionId)) {
        merged.set(active.sessionId, {
          sessionId: active.sessionId,
          sessionFile: active.sessionFile ?? "",
          cwd: active.cwd,
          title: null,
          updatedAt: new Date(active.lastUsedAt).toISOString(),
        });
      }
    }

    const sessions = [...merged.values()]
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map((item) => ({
        sessionId: item.sessionId,
        cwd: item.cwd,
        title: item.title,
        updatedAt: item.updatedAt,
      }));

    return { sessions };
  }

  async #handleNewSession(params: Record<string, unknown>) {
    const cwd = typeof params.cwd === "string" && params.cwd.trim() ? params.cwd.trim() : homedir();
    const mcp = convertAcpMcpServers(params.mcpServers);
    const appendSystemPrompt = buildAppendSystemPrompt(
      params.systemPrompt,
      params.additionalDirectories,
    );

    const session = await this.#spawnManagedSession({
      cwd,
      mode: "default",
      mcpSerialized: mcp.serialized,
      appendSystemPrompt,
      extraArgs: [],
    });

    const meta = await this.#collectSessionMetadata(session);
    this.#emitSessionUpdate(session.sessionId, {
      sessionUpdate: "available_commands_update",
      availableCommands: session.availableCommands,
    });

    return {
      sessionId: session.sessionId,
      configOptions: meta.configOptions,
      modes: clonePiModes(session.mode),
    };
  }

  async #handleLoadSession(params: Record<string, unknown>, replayHistory: boolean) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (!sessionId) {
      throw new AcpBridgeRpcError(-32602, "缺少 sessionId");
    }
    const requestedCwd =
      typeof params.cwd === "string" && params.cwd.trim() ? params.cwd.trim() : undefined;
    const mcp = convertAcpMcpServers(params.mcpServers);
    const appendSystemPrompt = buildAppendSystemPrompt(
      params.systemPrompt,
      params.additionalDirectories,
    );

    let session = this.#sessions.get(sessionId);
    const mcpChanged = session && session.mcpSerialized !== mcp.serialized;

    if (session && mcpChanged && session.activeTurn === null) {
      const savedMode = session.mode;
      const savedFile = session.sessionFile;
      const savedCwd = requestedCwd ?? session.cwd;
      const savedPrompt = appendSystemPrompt || session.appendSystemPrompt;
      await this.#evictSession(session.sessionId, "重建会话以更新 MCP 配置");
      session = await this.#reopenSession({
        sessionId,
        sessionFile: savedFile,
        cwd: savedCwd,
        mode: savedMode,
        mcpSerialized: mcp.serialized,
        appendSystemPrompt: savedPrompt,
      });
    } else if (!session) {
      const known = this.#knownSessions.get(sessionId);
      const found = known
        ? undefined
        : await findPiSessionFile(sessionId, this.#resolveSessionsDir());
      const sessionFile = known?.sessionFile ?? found?.sessionFile;
      const cwd = requestedCwd ?? known?.cwd ?? found?.cwd ?? homedir();
      if (!sessionFile) {
        throw new AcpBridgeRpcError(-32001, `找不到 Pi 会话：${sessionId}`);
      }
      session = await this.#reopenSession({
        sessionId,
        sessionFile,
        cwd,
        mode: "default",
        mcpSerialized: mcp.serialized,
        appendSystemPrompt,
      });
    }

    session.lastUsedAt = Date.now();
    const meta = await this.#collectSessionMetadata(session);

    if (replayHistory) {
      const entriesRes = await session.proc
        .request<{ entries?: unknown[]; leafId?: string | null }>({ type: "get_entries" })
        .catch(() => ({ entries: [], leafId: null }));
      const replayed = replayPiSessionEntries(
        Array.isArray(entriesRes?.entries) ? entriesRes.entries : [],
        entriesRes?.leafId ?? null,
        session.cwd,
      );
      for (const item of replayed) {
        this.#emitSessionUpdate(session.sessionId, item.update, item.meta);
      }
    }

    await this.#emitCurrentUsageStats(session);
    this.#emitSessionUpdate(session.sessionId, {
      sessionUpdate: "available_commands_update",
      availableCommands: session.availableCommands,
    });

    return {
      configOptions: meta.configOptions,
      modes: clonePiModes(session.mode),
    };
  }

  async #handleForkSession(params: Record<string, unknown>) {
    const sourceSessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (!sourceSessionId) {
      throw new AcpBridgeRpcError(-32602, "缺少源会话 sessionId");
    }
    const existing = this.#sessions.get(sourceSessionId);
    const known = this.#knownSessions.get(sourceSessionId);
    const found =
      existing?.sessionFile || known?.sessionFile
        ? undefined
        : await findPiSessionFile(sourceSessionId, this.#resolveSessionsDir());

    const sourceFile = existing?.sessionFile ?? known?.sessionFile ?? found?.sessionFile;
    if (!sourceFile) {
      throw new AcpBridgeRpcError(-32001, `找不到可供分叉的 Pi 会话：${sourceSessionId}`);
    }
    const cwd =
      typeof params.cwd === "string" && params.cwd.trim()
        ? params.cwd.trim()
        : (existing?.cwd ?? known?.cwd ?? found?.cwd ?? homedir());
    const mcp = convertAcpMcpServers(params.mcpServers);
    const appendSystemPrompt = buildAppendSystemPrompt(
      params.systemPrompt,
      params.additionalDirectories,
    );

    const forked = await this.#spawnManagedSession({
      cwd,
      mode: existing?.mode ?? "default",
      mcpSerialized: mcp.serialized,
      appendSystemPrompt,
      extraArgs: ["--fork", sourceFile],
    });

    const meta = await this.#collectSessionMetadata(forked);
    this.#emitSessionUpdate(forked.sessionId, {
      sessionUpdate: "available_commands_update",
      availableCommands: forked.availableCommands,
    });

    return {
      sessionId: forked.sessionId,
      configOptions: meta.configOptions,
      modes: clonePiModes(forked.mode),
    };
  }

  async #handleCloseSession(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (sessionId) {
      await this.#evictSession(sessionId, "会话已关闭");
    }
    return {};
  }

  async #handleDeleteSession(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    if (!sessionId) {
      throw new AcpBridgeRpcError(-32602, "缺少 sessionId");
    }
    const knownFile =
      this.#sessions.get(sessionId)?.sessionFile ?? this.#knownSessions.get(sessionId)?.sessionFile;
    // 先停掉对应 pi rpc 子进程，避免删文件后进程继续落盘。
    await this.#evictSession(sessionId, "会话已删除");
    this.#knownSessions.delete(sessionId);

    const sessionFile =
      knownFile ?? (await findPiSessionFile(sessionId, this.#resolveSessionsDir()))?.sessionFile;
    if (sessionFile) {
      try {
        await unlink(sessionFile);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
          throw error;
        }
      }
    }
    return {};
  }

  async #handleSetConfigOption(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const configId = typeof params.configId === "string" ? params.configId.trim() : "";
    const value = typeof params.value === "string" ? params.value.trim() : "";
    const session = this.#requireActiveSession(sessionId);
    session.lastUsedAt = Date.now();

    if (configId === "model") {
      const modelsRes = await session.proc
        .request<{ models?: PiModelInfo[] }>({ type: "get_available_models" })
        .catch(() => ({ models: [] }));
      const models = Array.isArray(modelsRes?.models) ? modelsRes.models : [];
      const target = parsePiModelKey(value, models);
      await session.proc.request({
        type: "set_model",
        provider: target.provider,
        modelId: target.modelId,
      });
    } else if (configId === "thought_level" || configId === "reasoning_effort") {
      await session.proc.request({
        type: "set_thinking_level",
        level: value,
      });
    } else if (configId === "mode") {
      await this.#applySessionMode(session, value);
    } else {
      throw new AcpBridgeRpcError(-32602, `未知配置项：${configId}`);
    }

    const meta = await this.#collectSessionMetadata(session);
    this.#emitSessionUpdate(session.sessionId, {
      sessionUpdate: "config_option_update",
      configOptions: meta.configOptions,
    });
    return { configOptions: meta.configOptions };
  }

  async #handleSetMode(params: Record<string, unknown>) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const modeId = typeof params.modeId === "string" ? params.modeId.trim() : "";
    const session = this.#requireActiveSession(sessionId);
    session.lastUsedAt = Date.now();
    await this.#applySessionMode(session, modeId);
    const meta = await this.#collectSessionMetadata(session);
    this.#emitSessionUpdate(session.sessionId, {
      sessionUpdate: "config_option_update",
      configOptions: meta.configOptions,
    });
    return {};
  }

  async #applySessionMode(session: ManagedPiSession, modeId: string): Promise<void> {
    const valid = PI_PERMISSION_MODES.availableModes.some((mode) => mode.id === modeId);
    if (!valid) {
      throw new AcpBridgeRpcError(-32602, `不支持的权限模式：${modeId}`);
    }
    session.mode = modeId;
    await session.proc.request({
      type: "prompt",
      message: `/sololab-mode ${modeId}`,
    });
    this.#emitSessionUpdate(session.sessionId, {
      sessionUpdate: "current_mode_update",
      currentModeId: modeId,
    });
  }

  async #handlePrompt(params: Record<string, unknown>): Promise<PromptResponse> {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const session = this.#requireActiveSession(sessionId);
    if (session.activeTurn) {
      throw new AcpBridgeRpcError(-32000, "当前会话正在执行中，请等待本轮结束后再发送");
    }
    session.lastUsedAt = Date.now();

    const { message, images } = convertPromptBlocksToPi(params.prompt);
    const compactMatch = /^\/compact(?:\s+([\s\S]*))?$/i.exec(message.trim());
    if (compactMatch && images.length === 0) {
      const customInstructions = compactMatch[1]?.trim();
      await session.proc.request(
        {
          type: "compact",
          ...(customInstructions ? { customInstructions } : {}),
        },
        { timeoutMs: 0 },
      );
      this.#emitSessionUpdate(session.sessionId, {
        sessionUpdate: "compaction_update",
        compactionId: `pi-compact-${Date.now()}`,
        status: "completed",
      });
      await this.#emitCurrentUsageStats(session);
      return { stopReason: "end_turn" };
    }

    const turnId = this.#nextTurnId++;
    const turn: ActiveTurnCollector = {
      turnId,
      assistantSeq: 0,
      currentMessageId: `pi-${turnId}-0`,
      toolCalls: new Map(),
      inputTokens: 0,
      outputTokens: 0,
      cachedReadTokens: 0,
      cachedWriteTokens: 0,
      thoughtTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      settled: false,
      aborted: false,
    };

    const settledPromise = new Promise<void>((resolve, reject) => {
      turn.onSettled = resolve;
      turn.onBroken = reject;
    });
    session.activeTurn = turn;

    try {
      const promptResponse = await session.proc.request<{ disposition?: string }>(
        {
          type: "prompt",
          message,
          ...(images.length > 0 ? { images } : {}),
        },
        { timeoutMs: 30_000 },
      );

      if (promptResponse?.disposition !== "handled" && !turn.settled) {
        await settledPromise;
      }
    } catch (error) {
      if (session.activeTurn === turn) {
        session.activeTurn = null;
      }
      const msg = error instanceof Error ? error.message : String(error);
      if (isPiAuthErrorMessage(msg)) {
        throw new AcpBridgeRpcError(ACP_AUTH_REQUIRED_CODE, msg);
      }
      throw new AcpBridgeRpcError(-32603, msg);
    } finally {
      if (session.activeTurn === turn) {
        session.activeTurn = null;
      }
    }

    if (turn.lastStopReason === "error" && turn.lastErrorMessage) {
      if (isPiAuthErrorMessage(turn.lastErrorMessage)) {
        throw new AcpBridgeRpcError(ACP_AUTH_REQUIRED_CODE, turn.lastErrorMessage);
      }
      throw new AcpBridgeRpcError(-32603, turn.lastErrorMessage);
    }

    await this.#emitCurrentUsageStats(session, turn.costUsd > 0 ? turn.costUsd : undefined);

    const stopReason = mapPiStopReason(turn.lastStopReason, turn.aborted);
    const totalTokens =
      turn.totalTokens > 0
        ? turn.totalTokens
        : turn.inputTokens +
          turn.outputTokens +
          turn.cachedReadTokens +
          turn.cachedWriteTokens +
          turn.thoughtTokens;

    return {
      stopReason,
      ...(totalTokens > 0
        ? {
            usage: {
              inputTokens: Math.round(turn.inputTokens),
              outputTokens: Math.round(turn.outputTokens),
              cachedReadTokens: Math.round(turn.cachedReadTokens),
              cachedWriteTokens: Math.round(turn.cachedWriteTokens),
              thoughtTokens: Math.round(turn.thoughtTokens),
              totalTokens: Math.round(totalTokens),
            },
          }
        : {}),
      ...(turn.costUsd > 0 || turn.lastModelId
        ? {
            _meta: {
              ...(turn.costUsd > 0 ? { costUsd: turn.costUsd } : {}),
              ...(turn.lastModelId ? { modelId: turn.lastModelId } : {}),
            },
          }
        : {}),
    };
  }

  #requireActiveSession(sessionId: string): ManagedPiSession {
    const session = this.#sessions.get(sessionId);
    if (!session?.proc.running) {
      throw new AcpBridgeRpcError(-32001, `Pi 会话未连接或已退出：${sessionId}`);
    }
    return session;
  }

  async #reopenSession(options: {
    sessionId: string;
    sessionFile?: string;
    cwd: string;
    mode: string;
    mcpSerialized: string;
    appendSystemPrompt: string;
  }): Promise<ManagedPiSession> {
    let hasSessionFile = false;
    if (options.sessionFile) {
      hasSessionFile = await access(options.sessionFile, constants.R_OK)
        .then(() => true)
        .catch(() => false);
    }
    const extraArgs =
      hasSessionFile && options.sessionFile ? ["--session", options.sessionFile] : [];
    return this.#spawnManagedSession({
      cwd: options.cwd,
      mode: options.mode,
      mcpSerialized: options.mcpSerialized,
      appendSystemPrompt: options.appendSystemPrompt,
      extraArgs,
    });
  }

  async #evictOldestIdleIfNeeded(): Promise<void> {
    while (this.#sessions.size >= MAX_ACTIVE_PROCESSES) {
      let oldest: ManagedPiSession | undefined;
      for (const candidate of this.#sessions.values()) {
        if (candidate.activeTurn !== null) continue;
        if (!oldest || candidate.lastUsedAt < oldest.lastUsedAt) {
          oldest = candidate;
        }
      }
      if (!oldest) break;
      await this.#evictSession(oldest.sessionId, "空闲会话数达上限，自动休眠释放进程");
    }
  }

  async #evictSession(sessionId: string, reason: string): Promise<void> {
    const session = this.#sessions.get(sessionId);
    if (!session) return;
    this.#sessions.delete(sessionId);
    session.activeTurn?.onBroken?.(new Error(reason));
    session.activeTurn = null;
    await session.proc.stop(reason).catch(() => {});
  }

  async #spawnManagedSession(options: {
    cwd: string;
    mode: string;
    mcpSerialized: string;
    appendSystemPrompt: string;
    extraArgs: string[];
  }): Promise<ManagedPiSession> {
    const launch = this.#launch;
    const extensionPath = this.#extensionPath;
    if (!launch || !extensionPath) {
      throw new AcpBridgeRpcError(-32002, "Pi ACP 桥接尚未就绪");
    }

    await this.#evictOldestIdleIfNeeded();

    const env: NodeJS.ProcessEnv = {
      ...launch.env,
      SOLOLAB_PI_MCP_SERVERS: options.mcpSerialized,
      SOLOLAB_PI_MODE: options.mode,
      SOLOLAB_PI_APPEND_SYSTEM_PROMPT: options.appendSystemPrompt,
    };

    const proc = await PiRpcProcess.spawn({
      bin: launch.bin,
      args: [
        ...launch.args,
        "--mode",
        "rpc",
        "--approve",
        "-e",
        extensionPath,
        ...options.extraArgs,
      ],
      cwd: options.cwd,
      env,
      onStderrLine: (line) => this.#pushStderr(line),
    });

    let state: PiRpcState;
    let commandsRes: { commands?: PiRpcCommandInfo[] };
    try {
      [state, commandsRes] = await Promise.all([
        proc.request<PiRpcState>({ type: "get_state" }),
        proc
          .request<{ commands?: PiRpcCommandInfo[] }>({ type: "get_commands" })
          .catch(() => ({ commands: [] })),
      ]);
    } catch (error) {
      await proc.stop("获取 Pi 会话初始状态失败").catch(() => {});
      throw error;
    }

    const sessionId =
      typeof state?.sessionId === "string" && state.sessionId.trim()
        ? state.sessionId.trim()
        : `pi-${Date.now()}`;
    const sessionFile =
      typeof state?.sessionFile === "string" && state.sessionFile.trim()
        ? state.sessionFile.trim()
        : undefined;

    if (sessionFile) {
      this.#knownSessions.set(sessionId, { sessionFile, cwd: options.cwd });
    }

    const session: ManagedPiSession = {
      sessionId,
      sessionFile,
      cwd: options.cwd,
      proc,
      mode: options.mode,
      mcpSerialized: options.mcpSerialized,
      appendSystemPrompt: options.appendSystemPrompt,
      availableCommands: filterPiCommands(commandsRes?.commands),
      activeTurn: null,
      lastUsedAt: Date.now(),
    };

    proc.onEvent((event) => this.#handlePiEvent(session, event));
    proc.onExtensionUiRequest((request) => {
      void this.#handleExtensionUiRequest(session, request);
    });
    proc.onClose((reason) => {
      if (this.#sessions.get(sessionId) === session) {
        this.#sessions.delete(sessionId);
      }
      if (session.activeTurn) {
        const broken = session.activeTurn;
        session.activeTurn = null;
        broken.onBroken?.(new Error(reason));
      }
    });

    this.#sessions.set(sessionId, session);
    return session;
  }

  async #collectSessionMetadata(
    session: ManagedPiSession,
  ): Promise<{ configOptions: SessionConfigOption[] }> {
    const [state, modelsRes, levelsRes] = await Promise.all([
      session.proc.request<PiRpcState>({ type: "get_state" }),
      session.proc
        .request<{ models?: PiModelInfo[] }>({ type: "get_available_models" })
        .catch(() => ({ models: [] })),
      session.proc
        .request<{ levels?: string[] }>({ type: "get_available_thinking_levels" })
        .catch(() => ({ levels: [] })),
    ]);

    if (typeof state?.sessionFile === "string" && state.sessionFile.trim()) {
      session.sessionFile = state.sessionFile.trim();
      this.#knownSessions.set(session.sessionId, {
        sessionFile: session.sessionFile,
        cwd: session.cwd,
      });
    }

    const models = Array.isArray(modelsRes?.models) ? modelsRes.models : [];
    const currentModelKey = state?.model ? encodePiModelId(state.model) : undefined;
    const modelOptions: SessionConfigSelectOption[] = models.map((model) => ({
      value: encodePiModelId(model),
      name: model.name?.trim() || model.id,
      description: model.provider,
    }));

    if (
      currentModelKey &&
      state?.model &&
      !modelOptions.some((option) => option.value === currentModelKey)
    ) {
      modelOptions.unshift({
        value: currentModelKey,
        name: state.model.name?.trim() || state.model.id,
        description: state.model.provider,
      });
    }

    const configOptions: SessionConfigOption[] = [];
    if (modelOptions.length > 0) {
      configOptions.push({
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: currentModelKey ?? modelOptions[0]?.value ?? "",
        options: modelOptions,
      });
    }

    const levels = Array.isArray(levelsRes?.levels) ? levelsRes.levels : [];
    const hasThinking = levels.some((level) => level !== "off");
    if (hasThinking) {
      const currentThought =
        typeof state?.thinkingLevel === "string" && levels.includes(state.thinkingLevel)
          ? state.thinkingLevel
          : (levels[0] ?? "off");
      configOptions.push({
        id: "thought_level",
        name: "Thinking Level",
        category: "thought_level",
        type: "select",
        currentValue: currentThought,
        options: buildThinkingOptions(levels),
      });
    }

    configOptions.push({
      id: "mode",
      name: "Mode",
      category: "mode",
      type: "select",
      currentValue: session.mode,
      options: PI_PERMISSION_MODES.availableModes.map((mode) => ({
        value: mode.id,
        name: mode.name,
        description: mode.description ?? undefined,
      })),
    });

    return { configOptions };
  }

  async #emitCurrentUsageStats(session: ManagedPiSession, turnCostUsd?: number): Promise<void> {
    const stats = await session.proc
      .request<{
        cost?: number;
        contextUsage?: { tokens?: number | null; contextWindow?: number };
      }>({ type: "get_session_stats" })
      .catch(() => undefined);
    const contextUsage = stats?.contextUsage;
    if (
      !contextUsage ||
      typeof contextUsage.tokens !== "number" ||
      !Number.isFinite(contextUsage.tokens) ||
      typeof contextUsage.contextWindow !== "number" ||
      contextUsage.contextWindow <= 0
    ) {
      return;
    }
    const costAmount =
      typeof stats?.cost === "number" && Number.isFinite(stats.cost)
        ? stats.cost
        : turnCostUsd !== undefined && Number.isFinite(turnCostUsd)
          ? turnCostUsd
          : undefined;
    this.#emitSessionUpdate(session.sessionId, {
      sessionUpdate: "usage_update",
      used: Math.round(contextUsage.tokens),
      size: Math.round(contextUsage.contextWindow),
      ...(costAmount !== undefined ? { cost: { amount: costAmount, currency: "USD" } } : {}),
    });
  }

  #handlePiEvent(session: ManagedPiSession, event: Record<string, unknown>): void {
    const type = typeof event.type === "string" ? event.type : "";
    const turn = session.activeTurn;

    if (type === "message_start" && turn) {
      if (isRecord(event.message) && event.message.role === "assistant") {
        turn.assistantSeq += 1;
        turn.currentMessageId = `pi-${turn.turnId}-${turn.assistantSeq}`;
      }
      return;
    }

    if (type === "message_update" && turn && isRecord(event.assistantMessageEvent)) {
      const sub = event.assistantMessageEvent;
      if (sub.type === "thinking_delta" && typeof sub.delta === "string" && sub.delta) {
        this.#emitSessionUpdate(session.sessionId, {
          sessionUpdate: "agent_thought_chunk",
          messageId: turn.currentMessageId,
          content: { type: "text", text: sub.delta },
        });
      } else if (sub.type === "text_delta" && typeof sub.delta === "string" && sub.delta) {
        this.#emitSessionUpdate(session.sessionId, {
          sessionUpdate: "agent_message_chunk",
          messageId: turn.currentMessageId,
          content: { type: "text", text: sub.delta },
        });
      }
      return;
    }

    if (type === "message_end" && turn && isRecord(event.message)) {
      const msg = event.message;
      if (msg.role === "assistant") {
        if (typeof msg.stopReason === "string") turn.lastStopReason = msg.stopReason;
        if (typeof msg.errorMessage === "string" && msg.errorMessage.trim()) {
          turn.lastErrorMessage = msg.errorMessage.trim();
        }
        if (typeof msg.model === "string" && msg.model.trim()) {
          const provider = typeof msg.provider === "string" ? msg.provider.trim() : "";
          turn.lastModelId = provider ? `${provider}/${msg.model.trim()}` : msg.model.trim();
        }
        if (isRecord(msg.usage)) {
          const u = msg.usage;
          const reasoning = finiteNonNeg(u.reasoning);
          const rawOutput = finiteNonNeg(u.output);
          turn.inputTokens += finiteNonNeg(u.input);
          turn.cachedReadTokens += finiteNonNeg(u.cacheRead);
          turn.cachedWriteTokens += finiteNonNeg(u.cacheWrite);
          turn.thoughtTokens += reasoning;
          turn.outputTokens += Math.max(0, rawOutput - reasoning);
          turn.totalTokens += finiteNonNeg(u.totalTokens);
          if (isRecord(u.cost)) {
            turn.costUsd += finiteNonNeg(u.cost.total);
          }
        }
      }
      return;
    }

    if (type === "tool_execution_start" && typeof event.toolCallId === "string") {
      const toolCallId = event.toolCallId;
      const toolName = typeof event.toolName === "string" ? event.toolName : "tool";
      const input = event.args;
      turn?.toolCalls.set(toolCallId, { name: toolName, input });
      this.#emitSessionUpdate(session.sessionId, {
        sessionUpdate: "tool_call",
        toolCallId,
        name: toolName,
        title: formatPiToolTitle(toolName, input),
        kind: mapPiToolKind(toolName),
        status: "in_progress",
        locations: extractPiToolLocations(toolName, input, session.cwd),
        rawInput: input,
      });
      return;
    }

    if (type === "tool_execution_update" && typeof event.toolCallId === "string") {
      const toolCallId = event.toolCallId;
      const recorded = turn?.toolCalls.get(toolCallId);
      const toolName =
        recorded?.name ?? (typeof event.toolName === "string" ? event.toolName : "tool");
      const input = recorded?.input ?? event.args;
      const content = buildPiToolResultContent(
        toolName,
        undefined,
        event.partialResult,
        session.cwd,
        false,
      );
      this.#emitSessionUpdate(session.sessionId, {
        sessionUpdate: "tool_call_update",
        toolCallId,
        name: toolName,
        title: formatPiToolTitle(toolName, input),
        kind: mapPiToolKind(toolName),
        status: "in_progress",
        ...(content.length > 0 ? { content } : {}),
      });
      return;
    }

    if (type === "tool_execution_end" && typeof event.toolCallId === "string") {
      const toolCallId = event.toolCallId;
      const recorded = turn?.toolCalls.get(toolCallId);
      const toolName =
        recorded?.name ?? (typeof event.toolName === "string" ? event.toolName : "tool");
      const input = recorded?.input;
      const isError = event.isError === true;
      const resultRecord = isRecord(event.result) ? event.result : undefined;
      const firstChangedLine =
        resultRecord &&
        isRecord(resultRecord.details) &&
        typeof resultRecord.details.firstChangedLine === "number"
          ? resultRecord.details.firstChangedLine
          : undefined;
      this.#emitSessionUpdate(session.sessionId, {
        sessionUpdate: "tool_call_update",
        toolCallId,
        name: toolName,
        title: formatPiToolTitle(toolName, input),
        kind: mapPiToolKind(toolName),
        status: isError ? "failed" : "completed",
        content: buildPiToolResultContent(toolName, input, event.result, session.cwd, isError),
        locations: extractPiToolLocations(toolName, input, session.cwd, firstChangedLine),
        rawOutput: resultRecord?.details !== undefined ? resultRecord.details : event.result,
      });
      return;
    }

    if (type === "compaction_end" && event.aborted !== true && !event.errorMessage) {
      this.#emitSessionUpdate(session.sessionId, {
        sessionUpdate: "compaction_update",
        compactionId:
          typeof event.id === "string" && event.id ? event.id : `pi-compact-${Date.now()}`,
        status: "completed",
      });
      return;
    }

    if (type === "session_info_changed") {
      const name = typeof event.name === "string" ? event.name : null;
      this.#emitSessionUpdate(session.sessionId, {
        sessionUpdate: "session_info_update",
        title: name,
      });
      return;
    }

    if (type === "thinking_level_changed") {
      void this.#collectSessionMetadata(session)
        .then(({ configOptions }) => {
          this.#emitSessionUpdate(session.sessionId, {
            sessionUpdate: "config_option_update",
            configOptions,
          });
        })
        .catch(() => {});
      return;
    }

    if (type === "extension_error") {
      const extPath = typeof event.extensionPath === "string" ? event.extensionPath : "";
      const errMsg = typeof event.error === "string" ? event.error : mt("pi.ext.unknownError");
      this.#pushStderr(
        extPath ? `[extension_error] ${extPath}: ${errMsg}` : `[extension_error] ${errMsg}`,
      );
      return;
    }

    if (type === "agent_settled" && turn) {
      turn.aborted = event.aborted === true;
      turn.settled = true;
      turn.onSettled?.();
    }
  }

  async #handleExtensionUiRequest(
    session: ManagedPiSession,
    request: Record<string, unknown>,
  ): Promise<void> {
    const id = typeof request.id === "string" ? request.id : "";
    const method = typeof request.method === "string" ? request.method : "";
    if (!id || !method) return;

    if (method === "notify") {
      const message = typeof request.message === "string" ? request.message.trim() : "";
      const notifyType =
        request.notifyType === "warning" || request.notifyType === "error"
          ? request.notifyType
          : "info";
      if (message) {
        this.#emitSessionUpdate(session.sessionId, {
          sessionUpdate: "notice",
          severity: notifyType,
          title: mt("pi.ext.notifyTitle"),
          description: message,
        });
      }
      return;
    }

    if (method === "input" || method === "editor") {
      await session.proc.sendExtensionUiResponse({ id, cancelled: true });
      return;
    }

    if (method === "select") {
      const title = typeof request.title === "string" ? request.title : "";
      if (title.startsWith("__SOLOLAB_PERMISSION__:")) {
        await this.#handleBridgePermissionSelect(
          session,
          id,
          title.slice("__SOLOLAB_PERMISSION__:".length),
        );
        return;
      }

      const rawOptions = Array.isArray(request.options)
        ? request.options.filter((item): item is string => typeof item === "string")
        : [];
      const options: PermissionOption[] = rawOptions.map((opt) => ({
        optionId: opt,
        name: opt,
        kind: "allow_once",
      }));
      const toolCall: ToolCallUpdate = {
        toolCallId: `ext-select-${id}`,
        title: title || mt("pi.ext.selectTitle"),
        kind: "other",
        status: "pending",
      };
      const outcome = await this.#askPermission(session.sessionId, toolCall, options);
      if (outcome.outcome === "selected") {
        await session.proc.sendExtensionUiResponse({ id, value: outcome.optionId });
      } else {
        await session.proc.sendExtensionUiResponse({ id, cancelled: true });
      }
      return;
    }

    if (method === "confirm") {
      const title = typeof request.title === "string" ? request.title : mt("pi.ext.confirmTitle");
      const message = typeof request.message === "string" ? request.message : undefined;
      const options: PermissionOption[] = [
        { optionId: "confirm_yes", name: mt("pi.ext.confirmYes"), kind: "allow_once" },
        { optionId: "confirm_no", name: mt("pi.ext.confirmNo"), kind: "reject_once" },
      ];
      const toolCall: ToolCallUpdate = {
        toolCallId: `ext-confirm-${id}`,
        title,
        kind: "other",
        status: "pending",
        ...(message ? { rawInput: message } : {}),
      };
      const outcome = await this.#askPermission(session.sessionId, toolCall, options);
      if (outcome.outcome === "selected") {
        await session.proc.sendExtensionUiResponse({
          id,
          confirmed: outcome.optionId === "confirm_yes",
        });
      } else {
        await session.proc.sendExtensionUiResponse({ id, cancelled: true });
      }
    }
  }

  async #handleBridgePermissionSelect(
    session: ManagedPiSession,
    uiRequestId: string,
    jsonPayload: string,
  ): Promise<void> {
    let parsed: { toolCallId?: string; toolName?: string; input?: unknown } = {};
    try {
      const candidate: unknown = JSON.parse(jsonPayload);
      if (isRecord(candidate)) {
        parsed = {
          toolCallId: typeof candidate.toolCallId === "string" ? candidate.toolCallId : undefined,
          toolName: typeof candidate.toolName === "string" ? candidate.toolName : undefined,
          input: candidate.input,
        };
      }
    } catch {
      // 忽略解析失败，走通用工具审批展示。
    }

    const toolName = parsed.toolName || "tool";
    const toolCallId = parsed.toolCallId || `pi-perm-${uiRequestId}`;
    const toolCall: ToolCallUpdate = {
      toolCallId,
      name: toolName,
      title: formatPiToolTitle(toolName, parsed.input),
      kind: mapPiToolKind(toolName),
      status: "pending",
      locations: extractPiToolLocations(toolName, parsed.input, session.cwd),
      rawInput: parsed.input,
    };
    const options: PermissionOption[] = [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      { optionId: "allow_always", name: "Allow always", kind: "allow_always" },
      { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
      { optionId: "reject_always", name: "Reject always", kind: "reject_always" },
    ];

    const outcome = await this.#askPermission(session.sessionId, toolCall, options);
    if (outcome.outcome === "selected") {
      await session.proc.sendExtensionUiResponse({
        id: uiRequestId,
        value: outcome.optionId,
      });
    } else {
      await session.proc.sendExtensionUiResponse({
        id: uiRequestId,
        cancelled: true,
      });
    }
  }

  async #askPermission(
    sessionId: string,
    toolCall: ToolCallUpdate,
    options: PermissionOption[],
  ): Promise<RequestPermissionOutcome> {
    try {
      const response = await this.#sendServerRequest<RequestPermissionResponse>(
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
