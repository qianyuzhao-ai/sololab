/**
 * 主进程 MCP 管理中心：
 * 1. 统一托管 SoloLab 4 个内置本机 HTTP MCP（notes / memory / canvas / browser），支持实时启停与持久化；
 * 2. 持久化管理用户接入的外部 MCP 服务（stdio / http / sse），并在新建或加载 ACP 会话时自动挂载；
 * 3. 提供实时连接探测与工具列表拉取（probeBuiltin / probeExternal / probeInput）。
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type McpServer, withLoopbackNoProxy } from "@sololab/agent-protocol";
import { z } from "zod";
import type { AgentMcpStatus, AgentPreset, AgentPresetId } from "../shared/agent.ts";
import {
  BUILTIN_MCP_IDS,
  type BuiltinMcpId,
  type BuiltinMcpInfo,
  type ExternalMcpImportResult,
  type ExternalMcpServer,
  type ExternalMcpServerInput,
  type McpEvent,
  type McpKeyValue,
  type McpOAuthStatus,
  type McpProbeResult,
  type McpRemoteAuthInput,
  type McpSnapshot,
  type McpToolInfo,
} from "../shared/mcp.ts";
import { estimateMcpToolTokens, estimateTokens } from "../shared/token-estimate.ts";
import { buildAugmentedPath, resolveBinaryPath } from "./agent-config.ts";
import { type CliMcpScanResult, scanEnabledCliMcps } from "./cli-mcp-scanner.ts";
import {
  hasExplicitAuthorizationHeader,
  McpOAuthManager,
  normalizeOAuthServerKey,
} from "./mcp-oauth.ts";

export interface BuiltinMcpServerLike {
  readonly url: string | undefined;
  start(preferredPort: number): Promise<string>;
  stop(): Promise<void>;
}

export type BuiltinMcpEntry = {
  id: BuiltinMcpId;
  preferredPort: number;
  server: BuiltinMcpServerLike;
};

export type McpManagerOptions = {
  file: string;
  oauthFile?: string;
  /** 可选：持久化最近一次 MCP 工具探测结果（含估算 Token）的 JSON 文件路径。 */
  probeCacheFile?: string;
  openExternal?: (url: string) => Promise<void>;
  oauthTimeoutMs?: number;
  builtins: readonly BuiltinMcpEntry[];
  clientInfo?: { name: string; version: string };
  builtinProbeTimeoutMs?: number;
  externalProbeTimeoutMs?: number;
  /** 可选：读取当前已启用的 ACP Agent 预设列表，用于只读扫描对应的本机 CLI MCP。 */
  getEnabledAgentPresets?: () => Promise<readonly Pick<AgentPreset, "id" | "name">[]>;
  /** 测试用：覆盖用户主目录。 */
  homeDir?: string;
};

const BUILTIN_ID_SET = new Set<string>(BUILTIN_MCP_IDS);
const MCP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const HTTP_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const MAX_STDERR_BYTES = 4096;
const DEFAULT_BUILTIN_PROBE_TIMEOUT_MS = 5000;
const DEFAULT_EXTERNAL_PROBE_TIMEOUT_MS = 15_000;

const builtinIdSchema = z.enum([
  "sololab_notes",
  "sololab_memory",
  "sololab_canvas",
  "sololab_browser",
]);

const keyValueSchema = z.object({
  name: z.string(),
  value: z.string(),
});

const storedStdioSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  enabled: z.boolean(),
  transport: z.literal("stdio"),
  command: z.string(),
  args: z.array(z.string()),
  env: z.array(keyValueSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const storedRemoteSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  enabled: z.boolean(),
  transport: z.enum(["http", "sse"]),
  url: z.string(),
  headers: z.array(keyValueSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const storedConfigSchema = z.object({
  builtins: z
    .object({
      sololab_notes: z.boolean().optional(),
      sololab_memory: z.boolean().optional(),
      sololab_canvas: z.boolean().optional(),
      sololab_browser: z.boolean().optional(),
    })
    .optional(),
  externals: z.array(z.union([storedStdioSchema, storedRemoteSchema])).optional(),
});

const storedProbeToolSchema = z.object({
  name: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  estimatedTokens: z.number().optional(),
});

const storedProbeEntrySchema = z.object({
  ok: z.literal(true),
  latencyMs: z.number(),
  serverInfo: z
    .object({
      name: z.string().optional(),
      title: z.string().optional(),
      version: z.string().optional(),
    })
    .optional(),
  tools: z.array(storedProbeToolSchema),
  estimatedTokens: z.number().optional(),
  instructionsTokens: z.number().optional(),
  probedAt: z.string().optional(),
});

const storedProbeCacheSchema = z.object({
  version: z.literal(1).optional(),
  entries: z.record(z.string(), storedProbeEntrySchema).optional(),
});

type PersistedProbeCache = {
  version: 1;
  entries: Record<string, McpProbeResult>;
};

function sanitizeProbeForCache(probe: McpProbeResult): McpProbeResult {
  // 缓存不落盘 instructions 正文，减小体积且避免把个人记忆正文复制进缓存文件。
  return {
    ok: true,
    latencyMs: probe.latencyMs,
    ...(probe.serverInfo ? { serverInfo: { ...probe.serverInfo } } : {}),
    tools: probe.tools.map((tool) => ({
      name: tool.name,
      ...(tool.title ? { title: tool.title } : {}),
      ...(tool.description ? { description: tool.description } : {}),
      ...(tool.estimatedTokens !== undefined ? { estimatedTokens: tool.estimatedTokens } : {}),
    })),
    ...(probe.estimatedTokens !== undefined ? { estimatedTokens: probe.estimatedTokens } : {}),
    ...(probe.instructionsTokens !== undefined
      ? { instructionsTokens: probe.instructionsTokens }
      : {}),
    ...(probe.probedAt ? { probedAt: probe.probedAt } : {}),
  };
}

function externalConnectionChanged(prev: ExternalMcpServer, next: ExternalMcpServer): boolean {
  if (prev.transport !== next.transport) return true;
  if (prev.transport === "stdio" && next.transport === "stdio") {
    return (
      prev.command !== next.command ||
      JSON.stringify(prev.args) !== JSON.stringify(next.args) ||
      JSON.stringify(prev.env) !== JSON.stringify(next.env)
    );
  }
  if (prev.transport !== "stdio" && next.transport !== "stdio") {
    return prev.url !== next.url || JSON.stringify(prev.headers) !== JSON.stringify(next.headers);
  }
  return true;
}

type PersistedMcpConfig = {
  builtins: Record<BuiltinMcpId, boolean>;
  externals: ExternalMcpServer[];
};

function defaultConfig(): PersistedMcpConfig {
  return {
    builtins: {
      sololab_notes: true,
      sololab_memory: true,
      sololab_canvas: true,
      sololab_browser: true,
    },
    externals: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasControlChars(text: string): boolean {
  return /[\0\r\n]/.test(text);
}

function normalizeDescription(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new Error("MCP 说明必须是字符串");
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 200) throw new Error("MCP 说明不能超过 200 个字符");
  return trimmed;
}

function normalizeName(raw: unknown): string {
  if (typeof raw !== "string") throw new Error("MCP 名称必须是字符串");
  const trimmed = raw.trim();
  if (!MCP_NAME_RE.test(trimmed)) {
    throw new Error("MCP 名称仅支持字母、数字、点、下划线和连字符（最长 64 字符）");
  }
  if (BUILTIN_ID_SET.has(trimmed.toLowerCase())) {
    throw new Error(`名称「${trimmed}」为 SoloLab 内置服务保留名称，请换一个名称`);
  }
  return trimmed;
}

function normalizeEnvList(raw: unknown): McpKeyValue[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("环境变量必须是数组");
  if (raw.length > 64) throw new Error("环境变量最多 64 项");
  const seen = new Set<string>();
  const result: McpKeyValue[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.name !== "string" || typeof item.value !== "string") {
      throw new Error("环境变量条目格式不对");
    }
    const name = item.name.trim();
    if (!name || name.length > 128 || name.includes("=") || hasControlChars(name)) {
      throw new Error(`环境变量名不合法：${item.name}`);
    }
    if (item.value.includes("\0") || item.value.length > 4096) {
      throw new Error(`环境变量 ${name} 的值不合法`);
    }
    if (seen.has(name)) throw new Error(`环境变量 ${name} 重复`);
    seen.add(name);
    result.push({ name, value: item.value });
  }
  return result;
}

function normalizeHeadersList(raw: unknown): McpKeyValue[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("请求头必须是数组");
  if (raw.length > 32) throw new Error("请求头最多 32 项");
  const seen = new Set<string>();
  const result: McpKeyValue[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.name !== "string" || typeof item.value !== "string") {
      throw new Error("请求头条目格式不对");
    }
    const name = item.name.trim();
    if (!HTTP_HEADER_NAME_RE.test(name) || name.length > 128) {
      throw new Error(`HTTP 请求头名称不合法：${item.name}`);
    }
    if (hasControlChars(item.value) || item.value.length > 4096) {
      throw new Error(`HTTP 请求头 ${name} 的值不能包含换行或超过 4096 字符`);
    }
    const lower = name.toLowerCase();
    if (seen.has(lower)) throw new Error(`HTTP 请求头 ${name} 重复`);
    seen.add(lower);
    result.push({ name, value: item.value });
  }
  return result;
}

export function validateExternalMcpInput(raw: unknown): ExternalMcpServerInput {
  if (!isRecord(raw)) throw new Error("外部 MCP 配置必须是对象");
  const name = normalizeName(raw.name);
  const description = normalizeDescription(raw.description);
  const enabled = raw.enabled === undefined ? true : Boolean(raw.enabled);
  const transport = raw.transport;

  if (transport === "stdio") {
    if (typeof raw.command !== "string") throw new Error("启动命令必须是字符串");
    const command = raw.command.trim();
    if (!command || command.length > 512 || hasControlChars(command)) {
      throw new Error("启动命令不能为空且不能包含换行");
    }
    const rawArgs = raw.args ?? [];
    if (!Array.isArray(rawArgs) || rawArgs.length > 64) {
      throw new Error("命令参数必须是长度不超过 64 的数组");
    }
    const args: string[] = [];
    for (const arg of rawArgs) {
      if (typeof arg !== "string" || arg.length > 1024 || arg.includes("\0")) {
        throw new Error("命令参数条目不合法");
      }
      args.push(arg);
    }
    const env = normalizeEnvList(raw.env);
    return {
      name,
      ...(description ? { description } : {}),
      enabled,
      transport: "stdio",
      command,
      args,
      env,
    };
  }

  if (transport === "http" || transport === "sse") {
    if (typeof raw.url !== "string") throw new Error("服务地址必须是字符串");
    const rawUrl = raw.url.trim();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error("请输入合法的 http 或 https 服务地址");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("远程 MCP 地址只支持 http 或 https 协议");
    }
    const headers = normalizeHeadersList(raw.headers);
    return {
      name,
      ...(description ? { description } : {}),
      enabled,
      transport,
      url: parsed.toString(),
      headers,
    };
  }

  throw new Error("不支持的 MCP 传输类型，仅支持 stdio、http 或 sse");
}

function validateRemoteAuthInput(raw: unknown): McpRemoteAuthInput {
  if (!isRecord(raw)) throw new Error("远程 MCP 授权参数必须是对象");
  const transport = raw.transport;
  if (transport !== "http" && transport !== "sse") {
    throw new Error("仅远程 HTTP 或 SSE MCP 支持浏览器 OAuth 授权");
  }
  if (typeof raw.url !== "string") throw new Error("服务地址必须是字符串");
  let parsed: URL;
  try {
    parsed = new URL(raw.url.trim());
  } catch {
    throw new Error("请输入合法的 http 或 https 服务地址");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("远程 MCP 地址只支持 http 或 https 协议");
  }
  const headers = normalizeHeadersList(raw.headers);
  return {
    transport,
    url: parsed.toString(),
    headers,
  };
}

function buildProcessEnv(extraEnv: readonly McpKeyValue[]): Record<string, string> {
  const base = withLoopbackNoProxy({
    ...process.env,
    PATH: buildAugmentedPath(process.env.PATH),
  });
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value === "string") env[key] = value;
  }
  for (const entry of extraEnv) {
    env[entry.name] = entry.value;
  }
  return env;
}

function buildHeadersInit(headers: readonly McpKeyValue[]): Record<string, string> | undefined {
  if (headers.length === 0) return undefined;
  const record: Record<string, string> = {};
  for (const item of headers) {
    record[item.name] = item.value;
  }
  return record;
}

async function listAllTools(
  client: Client,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<McpToolInfo[]> {
  const tools: McpToolInfo[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const response = await client.listTools(cursor ? { cursor } : undefined, {
      signal,
      timeout: timeoutMs,
    });
    for (const tool of response.tools) {
      tools.push({
        name: tool.name,
        ...(tool.title ? { title: tool.title } : {}),
        ...(tool.description ? { description: tool.description } : {}),
        estimatedTokens: estimateMcpToolTokens(tool),
      });
    }
    if (!response.nextCursor) break;
    cursor = response.nextCursor;
  }
  return tools;
}

function formatProbeError(error: unknown, stderrText: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  const message = raw.trim() || "连接 MCP 服务失败";
  const tail = stderrText.trim();
  if (!tail || message.includes(tail)) return message;
  return `${message}\n${tail}`;
}

export class McpManager {
  readonly #file: string;
  readonly #probeCacheFile: string;
  readonly #oauth: McpOAuthManager;
  readonly #builtins = new Map<BuiltinMcpId, BuiltinMcpEntry>();
  readonly #builtinOrder: BuiltinMcpId[] = [];
  readonly #builtinErrors = new Map<BuiltinMcpId, string>();
  readonly #listeners = new Set<(event: McpEvent) => void>();
  readonly #clientInfo: { name: string; version: string };
  readonly #builtinProbeTimeoutMs: number;
  readonly #externalProbeTimeoutMs: number;
  readonly #getEnabledAgentPresets:
    | (() => Promise<readonly Pick<AgentPreset, "id" | "name">[]>)
    | undefined;
  readonly #homeDir: string | undefined;
  #writes: Promise<void> = Promise.resolve();
  #cacheWrites: Promise<void> = Promise.resolve();
  #startupPromise: Promise<void> | undefined;

  constructor(options: McpManagerOptions) {
    this.#file = options.file;
    this.#probeCacheFile =
      options.probeCacheFile ?? join(dirname(options.file), "mcp-probe-cache.json");
    this.#oauth = new McpOAuthManager({
      file: options.oauthFile ?? join(dirname(options.file), "mcp-oauth.json"),
      openExternal:
        options.openExternal ??
        (async () => {
          throw new Error("当前环境不支持打开系统默认浏览器");
        }),
      authTimeoutMs: options.oauthTimeoutMs,
    });
    this.#clientInfo = options.clientInfo ?? { name: "sololab-probe", version: "1.0.0" };
    this.#builtinProbeTimeoutMs = options.builtinProbeTimeoutMs ?? DEFAULT_BUILTIN_PROBE_TIMEOUT_MS;
    this.#externalProbeTimeoutMs =
      options.externalProbeTimeoutMs ?? DEFAULT_EXTERNAL_PROBE_TIMEOUT_MS;
    this.#getEnabledAgentPresets = options.getEnabledAgentPresets;
    this.#homeDir = options.homeDir;
    for (const entry of options.builtins) {
      this.#builtins.set(entry.id, entry);
      this.#builtinOrder.push(entry.id);
    }
  }

  subscribe(listener: (event: McpEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 外部依赖（例如已启用的 ACP Agent 列表）变更时主动广播刷新。 */
  notifyChanged(): void {
    this.#emitChanged();
  }

  /** 按持久化配置启动所有已启用的内置 MCP；单服务失败不影响其余服务。 */
  startEnabledBuiltins(): Promise<void> {
    if (this.#startupPromise) return this.#startupPromise;
    this.#startupPromise = (async () => {
      const config = await this.#readConfig();
      await Promise.allSettled(
        this.#builtinOrder.map(async (id) => {
          if (!config.builtins[id]) return;
          await this.#startBuiltin(id);
        }),
      );
      this.#emitChanged();
    })();
    return this.#startupPromise;
  }

  async stopAllBuiltins(): Promise<void> {
    this.#oauth.cancel();
    await Promise.allSettled(
      this.#builtinOrder.map(async (id) => {
        const entry = this.#builtins.get(id);
        if (!entry) return;
        await entry.server.stop();
      }),
    );
  }

  async getBuiltinUrl(id: BuiltinMcpId): Promise<string | undefined> {
    if (this.#startupPromise) {
      await this.#startupPromise.catch(() => {});
    }
    return this.#builtins.get(id)?.server.url;
  }

  async snapshot(projectPath?: string): Promise<McpSnapshot> {
    if (this.#startupPromise) {
      await this.#startupPromise.catch(() => {});
    }
    const [config, oauthStatuses, cliScan, rawCache] = await Promise.all([
      this.#readConfig(),
      this.#oauth.getAllStatuses(),
      this.#scanCli(projectPath),
      this.#readProbeCache(),
    ]);
    const builtins: BuiltinMcpInfo[] = this.#builtinOrder.map((id) => {
      const entry = this.#builtins.get(id);
      const url = entry?.server.url ?? null;
      const error = this.#builtinErrors.get(id);
      return {
        id,
        enabled: config.builtins[id],
        running: Boolean(url),
        preferredPort: entry?.preferredPort ?? 0,
        url,
        ...(error ? { error } : {}),
      };
    });

    const validKeys = new Set<string>(this.#builtinOrder);
    for (const item of config.externals) {
      validKeys.add(`ext:${item.id}`);
    }
    for (const cliItem of cliScan.servers) {
      validKeys.add(`cli:${cliItem.id}`);
    }
    const cachedProbes: Record<string, McpProbeResult> = {};
    for (const [key, entry] of Object.entries(rawCache.entries)) {
      if (validKeys.has(key)) {
        cachedProbes[key] = entry;
      }
    }
    // CLI 本机工具缓存实时反映磁盘最新 Schema，优先覆盖旧缓存。
    for (const [key, entry] of Object.entries(cliScan.cachedProbes)) {
      cachedProbes[key] = entry;
    }

    return {
      builtins,
      externals: config.externals.map((item) => this.#cloneExternal(item, oauthStatuses)),
      cliServers: cliScan.servers,
      scannedAgents: cliScan.scannedAgents,
      cachedProbes,
    };
  }

  async setBuiltinEnabled(id: BuiltinMcpId, enabled: boolean): Promise<McpSnapshot> {
    const parsedId = builtinIdSchema.parse(id);
    await this.#mutateConfig((config) => {
      config.builtins[parsedId] = enabled;
    });
    if (enabled) {
      await this.#startBuiltin(parsedId);
    } else {
      this.#builtinErrors.delete(parsedId);
      await this.#builtins.get(parsedId)?.server.stop();
    }
    this.#emitChanged();
    return this.snapshot();
  }

  async restartBuiltin(id: BuiltinMcpId): Promise<McpSnapshot> {
    const parsedId = builtinIdSchema.parse(id);
    await this.#mutateConfig((config) => {
      config.builtins[parsedId] = true;
    });
    const entry = this.#builtins.get(parsedId);
    if (entry) {
      await entry.server.stop().catch(() => {});
      await this.#startBuiltin(parsedId);
    }
    this.#emitChanged();
    return this.snapshot();
  }

  async probeBuiltin(id: BuiltinMcpId): Promise<McpProbeResult> {
    const parsedId = builtinIdSchema.parse(id);
    const url = await this.getBuiltinUrl(parsedId);
    if (!url) {
      return {
        ok: false,
        latencyMs: 0,
        tools: [],
        error: this.#builtinErrors.get(parsedId) ?? "该内置 MCP 服务未启动",
      };
    }
    const result = await this.#probeWithTransport(
      () => new StreamableHTTPClientTransport(new URL(url)),
      this.#builtinProbeTimeoutMs,
    );
    if (result.ok) {
      await this.#setCachedProbe(parsedId, result).catch(() => {});
    }
    return result;
  }

  async addExternal(rawInput: unknown): Promise<ExternalMcpServer> {
    const input = validateExternalMcpInput(rawInput);
    let created!: ExternalMcpServer;
    await this.#mutateConfig((config) => {
      this.#assertUniqueExternalName(config.externals, input.name);
      created = this.#buildExternalRecord(randomUUID(), input, new Date().toISOString());
      config.externals.push(created);
    });
    this.#emitChanged();
    return this.#cloneExternal(created);
  }

  async updateExternal(id: string, rawInput: unknown): Promise<ExternalMcpServer> {
    const targetId = id.trim();
    if (!targetId) throw new Error("外部 MCP id 不能为空");
    const input = validateExternalMcpInput(rawInput);
    let updated!: ExternalMcpServer;
    let shouldDropCache = false;
    await this.#mutateConfig((config) => {
      const index = config.externals.findIndex((item) => item.id === targetId);
      if (index === -1) throw new Error("找不到要修改的外部 MCP 服务");
      const existing = config.externals[index] as ExternalMcpServer;
      this.#assertUniqueExternalName(config.externals, input.name, targetId);
      updated = this.#buildExternalRecord(
        existing.id,
        {
          ...input,
          enabled:
            rawInput && isRecord(rawInput) && rawInput.enabled !== undefined
              ? input.enabled
              : existing.enabled,
        },
        existing.createdAt,
      );
      shouldDropCache = externalConnectionChanged(existing, updated);
      config.externals[index] = updated;
    });
    if (shouldDropCache) {
      await this.#deleteCachedProbe(`ext:${targetId}`).catch(() => {});
    }
    this.#emitChanged();
    return this.#cloneExternal(updated);
  }

  async setExternalEnabled(id: string, enabled: boolean): Promise<ExternalMcpServer> {
    const targetId = id.trim();
    if (!targetId) throw new Error("外部 MCP id 不能为空");
    let updated!: ExternalMcpServer;
    await this.#mutateConfig((config) => {
      const index = config.externals.findIndex((item) => item.id === targetId);
      if (index === -1) throw new Error("找不到指定的外部 MCP 服务");
      const existing = config.externals[index] as ExternalMcpServer;
      updated = {
        ...existing,
        enabled,
        updatedAt: new Date().toISOString(),
      };
      config.externals[index] = updated;
    });
    this.#emitChanged();
    return this.#cloneExternal(updated);
  }

  async removeExternal(id: string): Promise<void> {
    const targetId = id.trim();
    if (!targetId) throw new Error("外部 MCP id 不能为空");
    let orphanOAuthUrl: string | undefined;
    await this.#mutateConfig((config) => {
      const index = config.externals.findIndex((item) => item.id === targetId);
      if (index === -1) throw new Error("找不到要删除的外部 MCP 服务");
      const [removed] = config.externals.splice(index, 1);
      if (removed && removed.transport !== "stdio") {
        const removedKey = normalizeOAuthServerKey(removed.url);
        const stillUsed = config.externals.some(
          (item) => item.transport !== "stdio" && normalizeOAuthServerKey(item.url) === removedKey,
        );
        if (!stillUsed) orphanOAuthUrl = removed.url;
      }
    });
    if (orphanOAuthUrl) {
      await this.#oauth.revoke(orphanOAuthUrl).catch(() => {});
    }
    await this.#deleteCachedProbe(`ext:${targetId}`).catch(() => {});
    this.#emitChanged();
  }

  async importExternals(rawInputs: unknown): Promise<ExternalMcpImportResult> {
    if (!Array.isArray(rawInputs)) throw new Error("导入列表必须是数组");
    const added: ExternalMcpServer[] = [];
    const skipped: Array<{ name: string; reason: string }> = [];
    await this.#mutateConfig((config) => {
      const seenNames = new Set(config.externals.map((item) => item.name.toLowerCase()));
      for (const raw of rawInputs) {
        const fallbackName =
          isRecord(raw) && typeof raw.name === "string" && raw.name.trim()
            ? raw.name.trim()
            : "未命名";
        let validated: ExternalMcpServerInput;
        try {
          validated = validateExternalMcpInput(raw);
        } catch (error) {
          skipped.push({
            name: fallbackName,
            reason: error instanceof Error ? error.message : String(error),
          });
          continue;
        }
        const key = validated.name.toLowerCase();
        if (seenNames.has(key)) {
          skipped.push({ name: validated.name, reason: "已存在同名 MCP 服务" });
          continue;
        }
        seenNames.add(key);
        const record = this.#buildExternalRecord(randomUUID(), validated, new Date().toISOString());
        config.externals.push(record);
        added.push(record);
      }
    });
    if (added.length > 0) this.#emitChanged();
    return {
      added: added.map((item) => this.#cloneExternal(item)),
      skipped,
    };
  }

  async probeExternal(id: string): Promise<McpProbeResult> {
    const config = await this.#readConfig();
    const server = config.externals.find((item) => item.id === id.trim());
    if (!server) throw new Error("找不到指定的外部 MCP 服务");
    const result = await this.#probeServerSpec(server);
    if (result.ok) {
      await this.#setCachedProbe(`ext:${server.id}`, result).catch(() => {});
    }
    return result;
  }

  /**
   * 探测或读取已启用 CLI Agent 配置中的 MCP 工具列表：
   * - 若 CLI 本机已落盘工具 Schema 缓存（如 Antigravity），直接返回该缓存；
   * - 若为本地 stdio 服务，在主进程拉起只读探测并写入探测缓存；
   * - 若为远程 HTTP/SSE 服务且无本机缓存，提示由对应 CLI 托管 OAuth 授权，不越权直连。
   */
  async probeCli(id: string, projectPath?: string): Promise<McpProbeResult> {
    const targetId = id.trim();
    if (!targetId) throw new Error("CLI MCP id 不能为空");
    const cliScan = await this.#scanCli(projectPath);
    const server = cliScan.servers.find((item) => item.id === targetId);
    if (!server) throw new Error("找不到指定的 CLI MCP 服务");

    const cachedFromCli = cliScan.cachedProbes[`cli:${server.id}`];
    if (cachedFromCli?.ok) {
      return cachedFromCli;
    }

    const stdioSpec = cliScan.stdioSpecs.get(server.id);
    if (!stdioSpec) {
      return {
        ok: false,
        latencyMs: 0,
        tools: [],
        error: "该远程 MCP 的连接与授权由 CLI 托管，SoloLab 不直接发起远程探测",
      };
    }

    const result = await this.#probeServerSpec(stdioSpec);
    if (result.ok) {
      await this.#setCachedProbe(`cli:${server.id}`, result).catch(() => {});
    }
    return result;
  }

  async probeInput(rawInput: unknown): Promise<McpProbeResult> {
    const input = validateExternalMcpInput(rawInput);
    return this.#probeServerSpec(input);
  }

  /** 启动系统默认浏览器完成远程 MCP OAuth 2.1 授权，成功后自动再做一次连通性探测并返回工具列表。 */
  async authorizeRemote(rawInput: unknown): Promise<McpProbeResult> {
    const input = validateRemoteAuthInput(rawInput);
    await this.#oauth.authorize(input);
    const result = await this.#probeServerSpec({
      name: "oauth-probe",
      transport: input.transport,
      url: input.url,
      headers: input.headers ?? [],
    });
    if (result.ok) {
      const config = await this.#readConfig();
      const targetKey = normalizeOAuthServerKey(input.url);
      const matchingKeys = config.externals
        .filter(
          (item) => item.transport !== "stdio" && normalizeOAuthServerKey(item.url) === targetKey,
        )
        .map((item) => `ext:${item.id}`);
      if (matchingKeys.length > 0) {
        await this.#setCachedProbes(matchingKeys, result).catch(() => {});
      }
    }
    this.#emitChanged();
    return result;
  }

  /** 读取本地持久化的 MCP 探测缓存（仅返回当前仍存在的内置、外部或已启用 CLI 服务条目）。 */
  async getCachedProbes(projectPath?: string): Promise<Record<string, McpProbeResult>> {
    const [cache, config, cliScan] = await Promise.all([
      this.#readProbeCache(),
      this.#readConfig(),
      this.#scanCli(projectPath),
    ]);
    const validKeys = new Set<string>(this.#builtinOrder);
    for (const item of config.externals) {
      validKeys.add(`ext:${item.id}`);
    }
    for (const cliItem of cliScan.servers) {
      validKeys.add(`cli:${cliItem.id}`);
    }
    const result: Record<string, McpProbeResult> = {};
    for (const [key, entry] of Object.entries(cache.entries)) {
      if (validKeys.has(key)) {
        result[key] = entry;
      }
    }
    for (const [key, entry] of Object.entries(cliScan.cachedProbes)) {
      result[key] = entry;
    }
    return result;
  }

  /** 汇总当前已启用且已缓存探测结果的 MCP 工具总估算 Token（纯本地读取，不拉起进程）。 */
  async getEnabledEstimatedTokens(): Promise<number> {
    const [config, cliScan, rawCache] = await Promise.all([
      this.#readConfig(),
      this.#scanCli(),
      this.#readProbeCache(),
    ]);
    let total = 0;
    const countedNames = new Set<string>();
    for (const builtinId of this.#builtinOrder) {
      if (!config.builtins[builtinId]) continue;
      countedNames.add(builtinId.toLowerCase());
      const probe = rawCache.entries[builtinId];
      if (!probe?.ok) continue;
      total +=
        probe.estimatedTokens ??
        probe.tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
    }
    for (const external of config.externals) {
      if (!external.enabled) continue;
      const lower = external.name.toLowerCase();
      if (countedNames.has(lower)) continue;
      const probe = rawCache.entries[`ext:${external.id}`];
      if (!probe?.ok) continue;
      countedNames.add(lower);
      total +=
        probe.estimatedTokens ??
        probe.tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
    }
    for (const cli of cliScan.servers) {
      if (!cli.enabled) continue;
      const lower = cli.name.toLowerCase();
      if (countedNames.has(lower)) continue;
      const probe = cliScan.cachedProbes[`cli:${cli.id}`] ?? rawCache.entries[`cli:${cli.id}`];
      if (!probe?.ok) continue;
      countedNames.add(lower);
      total +=
        probe.estimatedTokens ??
        probe.tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
    }
    return total;
  }

  /** 取消正在等待中的浏览器 OAuth 授权回调。 */
  cancelAuthorize(url?: string): void {
    this.#oauth.cancel(url);
  }

  /** 清除某个远程 MCP 已保存的 OAuth 授权凭证。 */
  async revokeRemoteAuth(url: string): Promise<void> {
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      throw new Error("请输入合法的远程 MCP 地址");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("远程 MCP 地址只支持 http 或 https 协议");
    }
    await this.#oauth.revoke(parsed.toString());
    this.#emitChanged();
  }

  /** 将已启用的外部 MCP 转成标准 ACP `McpServer[]` 配置，随 session/new/load/fork 下发。 */
  async getEnabledExternalAcpServers(): Promise<McpServer[]> {
    const config = await this.#readConfig();
    const servers: McpServer[] = [];
    for (const item of config.externals) {
      if (!item.enabled) continue;
      if (item.transport === "stdio") {
        const resolved = await resolveBinaryPath(item.command);
        servers.push({
          name: item.name,
          command: resolved ?? item.command,
          args: [...item.args],
          env: item.env.map((entry) => ({ name: entry.name, value: entry.value })),
        });
      } else {
        const headers = item.headers.map((entry) => ({ name: entry.name, value: entry.value }));
        if (!hasExplicitAuthorizationHeader(headers)) {
          const accessToken = await this.#oauth.getValidAccessToken(item.url);
          if (accessToken) {
            headers.push({ name: "Authorization", value: `Bearer ${accessToken}` });
          }
        }
        servers.push({
          type: item.transport,
          name: item.name,
          url: item.url,
          headers,
        });
      }
    }
    return servers;
  }

  /** 给 `agent.status().localMcps` 提供的外部 MCP 状态摘要。 */
  async getEnabledExternalStatuses(): Promise<AgentMcpStatus[]> {
    const config = await this.#readConfig();
    return config.externals
      .filter((item) => item.enabled)
      .map((item) => ({
        name: item.name,
        running: true,
        url: item.transport === "stdio" ? null : item.url,
        source: "external" as const,
        transport: item.transport,
        ...(item.description ? { description: item.description } : {}),
      }));
  }

  /** 给 `agent.status().localMcps` 提供的已启用 CLI 原生 MCP 状态摘要。 */
  async getEnabledCliStatuses(projectPath?: string): Promise<AgentMcpStatus[]> {
    const cliScan = await this.#scanCli(projectPath);
    const seen = new Set<string>();
    const statuses: AgentMcpStatus[] = [];
    for (const item of cliScan.servers) {
      if (!item.enabled) continue;
      const key = item.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      statuses.push({
        name: item.name,
        running: true,
        url: item.transport === "stdio" ? null : (item.url ?? null),
        source: "cli" as const,
        transport: item.transport,
        sourceLabel: item.sourceLabel,
        presetIds: [...item.presetIds],
        configPath: item.configPath,
      });
    }
    return statuses;
  }

  /** 返回指定 ACP Agent 已在 CLI 原生配置中启用的 MCP 名称集合（小写），供建会话时跳过同名重复注入。 */
  async getEnabledCliServerNamesForPreset(
    presetId: AgentPresetId,
    projectPath?: string,
  ): Promise<Set<string>> {
    const cliScan = await this.#scanCli(projectPath);
    const names = new Set<string>();
    for (const item of cliScan.servers) {
      if (!item.enabled) continue;
      if (item.presetIds.includes(presetId)) {
        names.add(item.name.toLowerCase());
      }
    }
    return names;
  }

  async #scanCli(projectPath?: string): Promise<CliMcpScanResult> {
    if (!this.#getEnabledAgentPresets) {
      return {
        servers: [],
        scannedAgents: [],
        cachedProbes: {},
        stdioSpecs: new Map(),
      };
    }
    try {
      const enabledPresets = await this.#getEnabledAgentPresets();
      const builtinUrls = this.#builtinOrder.map((id) => this.#builtins.get(id)?.server.url);
      return await scanEnabledCliMcps({
        enabledPresets,
        projectPath,
        builtinUrls,
        homeDir: this.#homeDir,
      });
    } catch {
      return {
        servers: [],
        scannedAgents: [],
        cachedProbes: {},
        stdioSpecs: new Map(),
      };
    }
  }

  async #probeServerSpec(
    spec: ExternalMcpServerInput | ExternalMcpServer,
  ): Promise<McpProbeResult> {
    if (spec.transport === "http" || spec.transport === "sse") {
      const headers = buildHeadersInit(spec.headers ?? []);
      const explicitAuth = hasExplicitAuthorizationHeader(spec.headers);
      const hasTokens = !explicitAuth && (await this.#oauth.hasStoredTokens(spec.url));
      const createRemoteTransport = (
        authProvider?: ReturnType<McpOAuthManager["createSilentProvider"]>["provider"],
      ) => {
        const options = {
          ...(headers ? { requestInit: { headers } } : {}),
          ...(authProvider ? { authProvider } : {}),
        };
        const hasOptions = Object.keys(options).length > 0;
        return spec.transport === "sse"
          ? new SSEClientTransport(new URL(spec.url), hasOptions ? options : undefined)
          : new StreamableHTTPClientTransport(new URL(spec.url), hasOptions ? options : undefined);
      };

      if (hasTokens) {
        const silent = this.#oauth.createSilentProvider(spec.url);
        const { result } = await this.#probeWithTransportDetailed(
          () => createRemoteTransport(silent.provider),
          this.#externalProbeTimeoutMs,
        );
        if (!result.ok && silent.didRequireInteractiveAuth()) {
          return {
            ...result,
            authRequired: true,
            error: "该远程 MCP 的授权已失效，需要重新通过浏览器完成 OAuth 授权登录",
          };
        }
        return result;
      }

      const { result, rawError } = await this.#probeWithTransportDetailed(
        () => createRemoteTransport(),
        this.#externalProbeTimeoutMs,
      );
      if (!result.ok && !explicitAuth && (await this.#oauth.supportsOAuth(spec.url, rawError))) {
        return {
          ...result,
          authRequired: true,
          error: "该远程 MCP 需要通过浏览器完成 OAuth 授权登录后才能连接",
        };
      }
      return result;
    }

    if (spec.transport !== "stdio") {
      throw new Error(`不支持的 MCP 传输类型：${String(spec)}`);
    }

    const commandText = spec.command;
    const args = spec.args ?? [];
    const extraEnv = spec.env ?? [];
    const resolved = await resolveBinaryPath(commandText);
    const command = resolved ?? commandText;
    const env = buildProcessEnv(extraEnv);
    return this.#probeWithTransport(
      () =>
        new StdioClientTransport({
          command,
          args: [...args],
          env,
          stderr: "pipe",
        }),
      this.#externalProbeTimeoutMs,
      (transport) => {
        if (!(transport instanceof StdioClientTransport) || !transport.stderr) {
          return () => "";
        }
        let collected = "";
        transport.stderr.on("data", (chunk: Buffer | string) => {
          if (collected.length >= MAX_STDERR_BYTES) return;
          collected += typeof chunk === "string" ? chunk : chunk.toString("utf8");
          if (collected.length > MAX_STDERR_BYTES) {
            collected = collected.slice(0, MAX_STDERR_BYTES);
          }
        });
        return () => collected;
      },
    );
  }

  async #probeWithTransport(
    createTransport: () =>
      | StreamableHTTPClientTransport
      | SSEClientTransport
      | StdioClientTransport,
    timeoutMs: number,
    attachStderr?: (
      transport: StreamableHTTPClientTransport | SSEClientTransport | StdioClientTransport,
    ) => () => string,
  ): Promise<McpProbeResult> {
    const { result } = await this.#probeWithTransportDetailed(
      createTransport,
      timeoutMs,
      attachStderr,
    );
    return result;
  }

  async #probeWithTransportDetailed(
    createTransport: () =>
      | StreamableHTTPClientTransport
      | SSEClientTransport
      | StdioClientTransport,
    timeoutMs: number,
    attachStderr?: (
      transport: StreamableHTTPClientTransport | SSEClientTransport | StdioClientTransport,
    ) => () => string,
  ): Promise<{ result: McpProbeResult; rawError?: unknown }> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error(`连接超时（>${Math.round(timeoutMs / 1000)} 秒）`));
    }, timeoutMs);
    const client = new Client(this.#clientInfo);
    const transport = createTransport();
    const readStderr = attachStderr ? attachStderr(transport) : () => "";

    try {
      await client.connect(transport, { signal: controller.signal, timeout: timeoutMs });
      const tools = await listAllTools(client, controller.signal, timeoutMs);
      const serverVersion = client.getServerVersion();
      const instructions = client.getInstructions();
      const estimatedTokens = tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
      const instructionsTokens = instructions ? estimateTokens(instructions) : 0;
      const probedAt = new Date().toISOString();
      return {
        result: {
          ok: true,
          latencyMs: Date.now() - startedAt,
          ...(serverVersion
            ? {
                serverInfo: {
                  name: serverVersion.name,
                  ...(serverVersion.title ? { title: serverVersion.title } : {}),
                  ...(serverVersion.version ? { version: serverVersion.version } : {}),
                },
              }
            : {}),
          ...(instructions ? { instructions } : {}),
          tools,
          estimatedTokens,
          instructionsTokens,
          probedAt,
        },
      };
    } catch (error) {
      return {
        result: {
          ok: false,
          latencyMs: Date.now() - startedAt,
          tools: [],
          error: formatProbeError(error, readStderr()),
        },
        rawError: error,
      };
    } finally {
      clearTimeout(timer);
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
    }
  }

  async #startBuiltin(id: BuiltinMcpId): Promise<void> {
    const entry = this.#builtins.get(id);
    if (!entry) return;
    try {
      await entry.server.start(entry.preferredPort);
      this.#builtinErrors.delete(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#builtinErrors.set(id, message);
      console.error(`内置 MCP 服务 ${id} 启动失败：`, error);
    }
  }

  #assertUniqueExternalName(
    externals: readonly ExternalMcpServer[],
    name: string,
    ignoreId?: string,
  ): void {
    const lower = name.toLowerCase();
    const conflict = externals.find(
      (item) => item.id !== ignoreId && item.name.toLowerCase() === lower,
    );
    if (conflict) {
      throw new Error(`已存在名为「${conflict.name}」的外部 MCP 服务`);
    }
  }

  #buildExternalRecord(
    id: string,
    input: ExternalMcpServerInput,
    createdAt: string,
  ): ExternalMcpServer {
    const updatedAt = new Date().toISOString();
    const base = {
      id,
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      enabled: input.enabled ?? true,
      createdAt,
      updatedAt,
    };
    if (input.transport === "stdio") {
      return {
        ...base,
        transport: "stdio",
        command: input.command,
        args: [...(input.args ?? [])],
        env: [...(input.env ?? [])],
      };
    }
    return {
      ...base,
      transport: input.transport,
      url: input.url,
      headers: [...(input.headers ?? [])],
    };
  }

  #cloneExternal(
    server: ExternalMcpServer,
    oauthStatuses?: ReadonlyMap<string, McpOAuthStatus>,
  ): ExternalMcpServer {
    if (server.transport === "stdio") {
      return {
        ...server,
        args: [...server.args],
        env: server.env.map((item) => ({ ...item })),
      };
    }
    const oauth = oauthStatuses?.get(normalizeOAuthServerKey(server.url));
    return {
      ...server,
      headers: server.headers.map((item) => ({ ...item })),
      ...(oauth ? { oauth: { ...oauth } } : {}),
    };
  }

  async #readConfig(): Promise<PersistedMcpConfig> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.#file, "utf8"));
      const parsed = storedConfigSchema.safeParse(raw);
      if (!parsed.success) return defaultConfig();
      const defaults = defaultConfig();
      return {
        builtins: {
          sololab_notes: parsed.data.builtins?.sololab_notes ?? defaults.builtins.sololab_notes,
          sololab_memory: parsed.data.builtins?.sololab_memory ?? defaults.builtins.sololab_memory,
          sololab_canvas: parsed.data.builtins?.sololab_canvas ?? defaults.builtins.sololab_canvas,
          sololab_browser:
            parsed.data.builtins?.sololab_browser ?? defaults.builtins.sololab_browser,
        },
        externals: parsed.data.externals ?? [],
      };
    } catch {
      return defaultConfig();
    }
  }

  async #mutateConfig(mutate: (config: PersistedMcpConfig) => void): Promise<PersistedMcpConfig> {
    let result!: PersistedMcpConfig;
    const run = this.#writes.then(async () => {
      const config = await this.#readConfig();
      mutate(config);
      await mkdir(dirname(this.#file), { recursive: true });
      const temp = `${this.#file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(config, null, 2), { mode: 0o600 });
      await rename(temp, this.#file);
      result = config;
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  async #readProbeCache(): Promise<PersistedProbeCache> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.#probeCacheFile, "utf8"));
      const parsed = storedProbeCacheSchema.safeParse(raw);
      if (!parsed.success) return { version: 1, entries: {} };
      return {
        version: 1,
        entries: parsed.data.entries ?? {},
      };
    } catch {
      return { version: 1, entries: {} };
    }
  }

  async #mutateProbeCache(mutate: (cache: PersistedProbeCache) => void): Promise<void> {
    const run = this.#cacheWrites.then(async () => {
      const cache = await this.#readProbeCache();
      mutate(cache);
      await mkdir(dirname(this.#probeCacheFile), { recursive: true });
      const temp = `${this.#probeCacheFile}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
      await writeFile(temp, JSON.stringify(cache, null, 2), { mode: 0o600 });
      await rename(temp, this.#probeCacheFile);
    });
    this.#cacheWrites = run.catch(() => {});
    await run;
  }

  #setCachedProbe(key: string, probe: McpProbeResult): Promise<void> {
    return this.#setCachedProbes([key], probe);
  }

  #setCachedProbes(keys: readonly string[], probe: McpProbeResult): Promise<void> {
    if (!probe.ok || keys.length === 0) return Promise.resolve();
    const sanitized = sanitizeProbeForCache(probe);
    return this.#mutateProbeCache((cache) => {
      for (const key of keys) {
        cache.entries[key] = sanitized;
      }
    });
  }

  #deleteCachedProbe(key: string): Promise<void> {
    return this.#mutateProbeCache((cache) => {
      delete cache.entries[key];
    });
  }

  #emitChanged(): void {
    for (const listener of this.#listeners) listener({ kind: "changed" });
  }
}
