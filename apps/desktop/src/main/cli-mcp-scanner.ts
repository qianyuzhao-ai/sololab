/**
 * 已启用 ACP Agent 的本机 CLI MCP 只读发现器。
 *
 * 为什么单独做一层只读扫描：
 * 1. 像 Figma 远程版这类服务只给官方 CLI 开了 OAuth 客户端白名单，用户在 CLI 里连好后对话里就能直接用，但 SoloLab 自己不能也没法去抢它的 Token；
 * 2. 只扫用户当前在 SoloLab 里开启的 ACP Agent（`enabledPresets`），没开的 Agent 不扫，避免把一堆没用的配置摆上界面；
 * 3. 只读配置文件和本机工具 Schema 缓存（比如 `agy` 的 `~/.gemini/antigravity-cli/mcp/`），绝不改写任何 CLI 配置文件，也不把环境变量或请求头里的敏感值传给前端。
 */
import type { Stats } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, isAbsolute, join, resolve } from "node:path";
import type { AgentPreset, AgentPresetId } from "../shared/agent.ts";
import {
  BUILTIN_MCP_IDS,
  type CliMcpScope,
  type CliMcpServer,
  type ExternalMcpServerInput,
  type ExternalMcpTransport,
  type McpKeyValue,
  type McpProbeResult,
  type McpToolInfo,
  type ScannedCliAgentInfo,
} from "../shared/mcp.ts";
import { estimateMcpToolTokens, estimateTokens } from "../shared/token-estimate.ts";

const BUILTIN_ID_SET = new Set<string>(BUILTIN_MCP_IDS);
const DEFAULT_SOLOLAB_PORTS = new Set<number>([
  47821, 47822, 47823, 47824, 47825, 47826, 47827, 47828,
]);
const MAX_CONFIG_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SCHEMA_FILE_BYTES = 512 * 1024;
const MAX_PLUGIN_WALK_DEPTH = 3;

export type CliMcpScanInput = {
  enabledPresets: readonly Pick<AgentPreset, "id" | "name">[];
  projectPath?: string | null;
  /** 当前正在运行的内置 MCP URL 列表（端口回退后也能精准过滤掉回环配置）。 */
  builtinUrls?: readonly (string | null | undefined)[];
  /** 测试时可覆盖用户主目录。 */
  homeDir?: string;
};

export type CliMcpScanResult = {
  servers: CliMcpServer[];
  scannedAgents: ScannedCliAgentInfo[];
  /** 从 CLI 本机工具缓存目录直接解析出的探测结果，键为 `cli:<server.id>`。 */
  cachedProbes: Record<string, McpProbeResult>;
  /** 仅主进程内部用于 `probeCli` 拉起本地 stdio 探测的完整参数（含 env，不跨 IPC 暴露）。 */
  stdioSpecs: Map<string, Extract<ExternalMcpServerInput, { transport: "stdio" }>>;
};

type ParsedRawServer = {
  transport: ExternalMcpTransport;
  command?: string;
  args?: string[];
  env?: McpKeyValue[];
  url?: string;
  enabled: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizePathKey(targetPath: string): string {
  if (process.platform === "darwin" || process.platform === "win32") {
    return targetPath.toLowerCase();
  }
  return targetPath;
}

async function safeStat(targetPath: string): Promise<Stats | null> {
  try {
    return await stat(targetPath);
  } catch {
    return null;
  }
}

async function readTextIfSmall(
  filePath: string,
  maxBytes = MAX_CONFIG_FILE_BYTES,
): Promise<string | null> {
  const info = await safeStat(filePath);
  if (!info?.isFile() || info.size > maxBytes) return null;
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

async function readJsonFile(filePath: string, maxBytes = MAX_CONFIG_FILE_BYTES): Promise<unknown> {
  const raw = await readTextIfSmall(filePath, maxBytes);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function inferRemoteTransport(rawType: unknown, url: string): "http" | "sse" {
  if (typeof rawType === "string") {
    const lower = rawType.trim().toLowerCase();
    if (lower === "sse") return "sse";
    if (lower === "http" || lower === "streamable-http" || lower === "streamablehttp") {
      return "http";
    }
  }
  try {
    if (new URL(url).pathname.toLowerCase().endsWith("/sse")) return "sse";
  } catch {
    // 忽略非法 URL，交给上层判空
  }
  return "http";
}

function parseEnvPairs(raw: unknown): McpKeyValue[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const out: McpKeyValue[] = [];
    for (const item of raw) {
      if (isRecord(item) && typeof item.name === "string") {
        const name = item.name.trim();
        if (name) {
          out.push({
            name,
            value: typeof item.value === "string" ? item.value : String(item.value ?? ""),
          });
        }
      }
    }
    return out;
  }
  if (isRecord(raw)) {
    return Object.entries(raw)
      .map(([k, v]) => ({
        name: k.trim(),
        value: typeof v === "string" ? v : String(v ?? ""),
      }))
      .filter((item) => item.name.length > 0);
  }
  return [];
}

function parseJsonServerSpec(
  spec: Record<string, unknown>,
  forceEnabled?: boolean,
): ParsedRawServer | null {
  const specEnabled = spec.disabled === true ? false : spec.enabled !== false;
  const enabled = forceEnabled === undefined ? specEnabled : forceEnabled && specEnabled;

  if (typeof spec.command === "string" && spec.command.trim()) {
    const command = spec.command.trim();
    const args = Array.isArray(spec.args)
      ? spec.args.map((arg) => (typeof arg === "string" ? arg : String(arg ?? "")))
      : [];
    const env = parseEnvPairs(spec.env);
    return {
      transport: "stdio",
      command,
      args,
      env,
      enabled,
    };
  }

  const rawUrl =
    typeof spec.url === "string"
      ? spec.url.trim()
      : typeof spec.serverUrl === "string"
        ? spec.serverUrl.trim()
        : typeof spec.httpUrl === "string"
          ? spec.httpUrl.trim()
          : "";
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      return {
        transport: inferRemoteTransport(spec.type ?? spec.transport, parsed.toString()),
        url: parsed.toString(),
        enabled,
      };
    } catch {
      return null;
    }
  }

  return null;
}

function extractJsonServersMap(doc: unknown): Record<string, Record<string, unknown>> {
  if (!isRecord(doc)) return {};
  const candidate = isRecord(doc.mcpServers)
    ? doc.mcpServers
    : isRecord(doc.servers)
      ? doc.servers
      : null;
  if (!candidate) return {};
  const result: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(candidate)) {
    if (key.trim() && isRecord(value)) {
      result[key.trim()] = value;
    }
  }
  return result;
}

/** 去掉 TOML 单行里的 `#` 注释（保留双引号和单引号里的 `#`）。 */
function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote === '"' && ch === "\\") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

function unquoteTomlString(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return null;
}

function parseTomlStringArray(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (quote === '"' && ch === "\\") {
      current += ch;
      escaped = true;
      continue;
    }
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ",") {
      const parsed = unquoteTomlString(current);
      if (parsed !== null) items.push(parsed);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) {
    const parsed = unquoteTomlString(current);
    if (parsed !== null) items.push(parsed);
  }
  return items;
}

function parseTomlHeaderSegments(headerBody: string): string[] {
  const segments: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < headerBody.length; i++) {
    const ch = headerBody[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (quote === '"' && ch === "\\") {
      current += ch;
      escaped = true;
      continue;
    }
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ".") {
      segments.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) segments.push(current.trim());
  return segments.map((seg) => unquoteTomlString(seg) ?? seg);
}

/**
 * 解析 Codex `config.toml` 里的 `[mcp_servers.<name>]` 及 `[mcp_servers.<name>.env]`。
 * 只提取 MCP 所需的最小字段，不依赖额外 TOML 库。
 */
export function parseCodexTomlMcpServers(rawToml: string): Record<string, ParsedRawServer> {
  type Draft = {
    command?: string;
    args?: string[];
    url?: string;
    type?: string;
    enabled: boolean;
    env: McpKeyValue[];
  };

  const drafts = new Map<string, Draft>();
  const ensureDraft = (name: string): Draft => {
    let found = drafts.get(name);
    if (!found) {
      found = { enabled: true, env: [] };
      drafts.set(name, found);
    }
    return found;
  };

  let activeServer: string | null = null;
  let activeSubtable: "root" | "env" | "other" = "other";

  // 把跨行的 `args = [\n ... \n]` 先拼回单行，方便稳定读取数组
  const physicalLines = rawToml.replace(/\r\n?/g, "\n").split("\n");
  const logicalLines: string[] = [];
  let pendingBracketLine = "";
  let bracketDepth = 0;

  for (const rawLine of physicalLines) {
    const cleaned = stripTomlComment(rawLine).trim();
    if (!cleaned) continue;
    if (bracketDepth > 0) {
      pendingBracketLine += ` ${cleaned}`;
      bracketDepth += countUnquotedBrackets(cleaned);
      if (bracketDepth <= 0) {
        logicalLines.push(pendingBracketLine);
        pendingBracketLine = "";
        bracketDepth = 0;
      }
      continue;
    }
    const eqIndex = cleaned.indexOf("=");
    if (!cleaned.startsWith("[") && eqIndex > 0) {
      const delta = countUnquotedBrackets(cleaned.slice(eqIndex + 1));
      if (delta > 0) {
        pendingBracketLine = cleaned;
        bracketDepth = delta;
        continue;
      }
    }
    logicalLines.push(cleaned);
  }

  for (const line of logicalLines) {
    if (line.startsWith("[") && line.endsWith("]") && !line.startsWith("[[")) {
      const segments = parseTomlHeaderSegments(line.slice(1, -1));
      if (segments[0] === "mcp_servers" && segments[1]) {
        activeServer = segments[1];
        if (segments.length === 2) {
          ensureDraft(activeServer);
          activeSubtable = "root";
        } else if (segments.length === 3 && segments[2] === "env") {
          ensureDraft(activeServer);
          activeSubtable = "env";
        } else {
          activeSubtable = "other";
        }
      } else {
        activeServer = null;
        activeSubtable = "other";
      }
      continue;
    }

    if (!activeServer || activeSubtable === "other") continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const rawKey = line.slice(0, eqIdx).trim();
    const key = unquoteTomlString(rawKey) ?? rawKey;
    const rawVal = line.slice(eqIdx + 1).trim();
    const draft = ensureDraft(activeServer);

    if (activeSubtable === "env") {
      const strVal = unquoteTomlString(rawVal);
      if (key && strVal !== null) {
        draft.env.push({ name: key, value: strVal });
      }
      continue;
    }

    if (key === "command") {
      const strVal = unquoteTomlString(rawVal);
      if (strVal) draft.command = strVal.trim();
    } else if (key === "args") {
      const arr = parseTomlStringArray(rawVal);
      if (arr) draft.args = arr;
    } else if (key === "url") {
      const strVal = unquoteTomlString(rawVal);
      if (strVal) draft.url = strVal.trim();
    } else if (key === "type" || key === "transport") {
      const strVal = unquoteTomlString(rawVal);
      if (strVal) draft.type = strVal.trim();
    } else if (key === "enabled") {
      if (rawVal === "false") draft.enabled = false;
      else if (rawVal === "true") draft.enabled = true;
    }
  }

  const out: Record<string, ParsedRawServer> = {};
  for (const [name, draft] of drafts) {
    if (draft.command) {
      out[name] = {
        transport: "stdio",
        command: draft.command,
        args: draft.args ?? [],
        env: draft.env,
        enabled: draft.enabled,
      };
      continue;
    }
    if (draft.url) {
      try {
        const parsed = new URL(draft.url);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          out[name] = {
            transport: inferRemoteTransport(draft.type, parsed.toString()),
            url: parsed.toString(),
            enabled: draft.enabled,
          };
        }
      } catch {
        // 忽略非法 URL
      }
    }
  }
  return out;
}

function countUnquotedBrackets(fragment: string): number {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let depth = 0;
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote === '"' && ch === "\\") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") depth -= 1;
  }
  return depth;
}

function isSoloLabBuiltinLoopback(
  name: string,
  spec: ParsedRawServer,
  activeBuiltinUrls: ReadonlySet<string>,
): boolean {
  const lower = name.trim().toLowerCase();
  if (BUILTIN_ID_SET.has(lower)) return true;
  for (const builtinId of BUILTIN_MCP_IDS) {
    if (lower.endsWith(`_${builtinId}`)) return true;
  }
  if (spec.url) {
    try {
      const parsed = new URL(spec.url);
      const normalized = `${parsed.protocol}//${parsed.host}${parsed.pathname}`.toLowerCase();
      if (activeBuiltinUrls.has(normalized)) return true;
      const isLoopback =
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "localhost" ||
        parsed.hostname === "[::1]";
      const port = Number(parsed.port);
      if (isLoopback && DEFAULT_SOLOLAB_PORTS.has(port)) return true;
    } catch {
      // 忽略
    }
  }
  return false;
}

function formatEndpointSummary(spec: ParsedRawServer): string {
  if (spec.transport === "stdio") {
    return [spec.command ?? "", ...(spec.args ?? [])].filter(Boolean).join(" ");
  }
  return spec.url ?? "";
}

/**
 * 读取 Antigravity CLI 在 `~/.gemini/antigravity-cli/mcp/<dirName>/` 下落盘的工具 Schema 缓存。
 * 这样对 Figma 等白名单远程 OAuth MCP，无需触碰任何 OAuth Token 或发请求即可拿到完整工具与 Token 估算。
 */
async function readAgySchemaCacheDir(cacheDir: string): Promise<McpProbeResult | null> {
  const dirStat = await safeStat(cacheDir);
  if (!dirStat?.isDirectory()) return null;

  const entries = await readdir(cacheDir, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const tools: McpToolInfo[] = [];
  let latestMtimeMs = dirStat.mtimeMs;

  for (const entry of entries) {
    if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".json") continue;
    const fullPath = join(cacheDir, entry.name);
    const info = await safeStat(fullPath);
    if (!info?.isFile() || info.size > MAX_SCHEMA_FILE_BYTES) continue;
    if (info.mtimeMs > latestMtimeMs) latestMtimeMs = info.mtimeMs;

    const parsed = await readJsonFile(fullPath, MAX_SCHEMA_FILE_BYTES);
    if (!isRecord(parsed)) continue;
    const toolName =
      typeof parsed.name === "string" && parsed.name.trim()
        ? parsed.name.trim()
        : basename(entry.name, ".json");
    if (!toolName) continue;
    const title =
      typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : undefined;
    const description =
      typeof parsed.description === "string" && parsed.description.trim()
        ? parsed.description.trim()
        : undefined;
    const inputSchema = parsed.inputSchema ?? parsed.parameters;
    tools.push({
      name: toolName,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      estimatedTokens: estimateMcpToolTokens({
        name: toolName,
        title,
        description,
        inputSchema,
      }),
    });
  }

  if (tools.length === 0) return null;

  const instructionsRaw = await readTextIfSmall(
    join(cacheDir, "instructions.md"),
    MAX_SCHEMA_FILE_BYTES,
  );
  const instructions = instructionsRaw?.trim() || undefined;
  const estimatedTokens = tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
  const instructionsTokens = instructions ? estimateTokens(instructions) : 0;

  return {
    ok: true,
    latencyMs: 0,
    tools,
    estimatedTokens,
    instructionsTokens,
    probedAt: new Date(latestMtimeMs).toISOString(),
  };
}

async function loadAllAgySchemaCaches(homeDir: string): Promise<Map<string, McpProbeResult>> {
  const mcpCacheRoot = join(homeDir, ".gemini", "antigravity-cli", "mcp");
  const rootStat = await safeStat(mcpCacheRoot);
  const caches = new Map<string, McpProbeResult>();
  if (!rootStat?.isDirectory()) return caches;

  const entries = await readdir(mcpCacheRoot, { withFileTypes: true }).catch(() => []);
  await Promise.all(
    entries.map(async (entry) => {
      if (!entry.name || entry.name.startsWith(".")) return;
      const fullDir = join(mcpCacheRoot, entry.name);
      const probe = await readAgySchemaCacheDir(fullDir);
      if (probe) {
        caches.set(entry.name, probe);
      }
    }),
  );
  return caches;
}

async function resolveValidDir(dirPath?: string | null): Promise<string | null> {
  const trimmed = dirPath?.trim();
  if (!trimmed || !isAbsolute(trimmed)) return null;
  const resolved = resolve(trimmed);
  const info = await safeStat(resolved);
  return info?.isDirectory() ? resolved : null;
}

async function collectClaudePluginMcpFiles(
  pluginsRoot: string,
): Promise<Array<{ pluginName: string; filePath: string }>> {
  const rootStat = await safeStat(pluginsRoot);
  if (!rootStat?.isDirectory()) return [];

  const found: Array<{ pluginName: string; filePath: string }> = [];
  async function walk(currentDir: string, depth: number, topPluginName: string): Promise<void> {
    if (depth > MAX_PLUGIN_WALK_DEPTH || found.length >= 40) return;
    const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.name || entry.name === "node_modules" || entry.name === ".git") continue;
      const fullPath = join(currentDir, entry.name);
      const pluginName = topPluginName || entry.name;
      if (
        entry.isFile() &&
        (entry.name === ".mcp.json" ||
          entry.name === "mcp.json" ||
          entry.name === "mcp_config.json")
      ) {
        found.push({ pluginName, filePath: fullPath });
      } else if (entry.isDirectory() && !entry.name.startsWith(".")) {
        await walk(fullPath, depth + 1, pluginName);
      }
    }
  }

  await walk(pluginsRoot, 0, "");
  return found;
}

/** 扫描当前已启用 ACP Agent 的本机与项目级 CLI MCP 配置。 */
export async function scanEnabledCliMcps(input: CliMcpScanInput): Promise<CliMcpScanResult> {
  const homeDir = resolve(input.homeDir ?? homedir());
  const projectDir = await resolveValidDir(input.projectPath);

  const scannedAgents: ScannedCliAgentInfo[] = [];
  const enabledSet = new Set<AgentPresetId>();
  for (const preset of input.enabledPresets) {
    if (!enabledSet.has(preset.id)) {
      enabledSet.add(preset.id);
      scannedAgents.push({ id: preset.id, name: preset.name });
    }
  }

  const activeBuiltinUrls = new Set<string>();
  for (const rawUrl of input.builtinUrls ?? []) {
    if (!rawUrl) continue;
    try {
      const parsed = new URL(rawUrl);
      activeBuiltinUrls.add(`${parsed.protocol}//${parsed.host}${parsed.pathname}`.toLowerCase());
    } catch {
      // 忽略
    }
  }

  const servers: CliMcpServer[] = [];
  const cachedProbes: Record<string, McpProbeResult> = {};
  const stdioSpecs = new Map<string, Extract<ExternalMcpServerInput, { transport: "stdio" }>>();
  const seenRecordKeys = new Set<string>();
  const seenRealConfigFilesByPreset = new Map<string, Set<string>>();

  const markConfigVisited = async (bucket: string, filePath: string): Promise<boolean> => {
    const info = await safeStat(filePath);
    if (!info?.isFile()) return false;
    const real = await realpath(filePath).catch(() => resolve(filePath));
    const key = normalizePathKey(real);
    let set = seenRealConfigFilesByPreset.get(bucket);
    if (!set) {
      set = new Set<string>();
      seenRealConfigFilesByPreset.set(bucket, set);
    }
    if (set.has(key)) return false;
    set.add(key);
    return true;
  };

  const pushServer = (opts: {
    id: string;
    name: string;
    presetId: AgentPresetId;
    presetIds?: AgentPresetId[];
    sourceLabel: string;
    scope: CliMcpScope;
    pluginName?: string;
    configPath: string;
    spec: ParsedRawServer;
    schemaCache?: McpProbeResult | null;
  }) => {
    if (isSoloLabBuiltinLoopback(opts.name, opts.spec, activeBuiltinUrls)) return;
    const dedupeKey = `${opts.id.toLowerCase()}`;
    if (seenRecordKeys.has(dedupeKey)) return;
    seenRecordKeys.add(dedupeKey);

    const presetIds = opts.presetIds?.length ? [...opts.presetIds] : [opts.presetId];
    const hasCliSchemaCache = Boolean(opts.schemaCache?.ok);
    const record: CliMcpServer = {
      id: opts.id,
      name: opts.name,
      presetId: opts.presetId,
      presetIds,
      sourceLabel: opts.sourceLabel,
      scope: opts.scope,
      ...(opts.pluginName ? { pluginName: opts.pluginName } : {}),
      enabled: opts.spec.enabled,
      transport: opts.spec.transport,
      endpoint: formatEndpointSummary(opts.spec),
      ...(opts.spec.command ? { command: opts.spec.command } : {}),
      ...(opts.spec.args ? { args: [...opts.spec.args] } : {}),
      ...(opts.spec.url ? { url: opts.spec.url } : {}),
      configPath: opts.configPath,
      ...(hasCliSchemaCache ? { hasCliSchemaCache: true } : {}),
    };
    servers.push(record);

    if (opts.schemaCache?.ok) {
      cachedProbes[`cli:${record.id}`] = opts.schemaCache;
    }

    if (opts.spec.transport === "stdio" && opts.spec.command) {
      stdioSpecs.set(record.id, {
        name: record.name,
        enabled: record.enabled,
        transport: "stdio",
        command: opts.spec.command,
        args: [...(opts.spec.args ?? [])],
        env: [...(opts.spec.env ?? [])],
      });
    }
  };

  // 1. Antigravity CLI (`agy`)
  if (enabledSet.has("agy")) {
    const agyCaches = await loadAllAgySchemaCaches(homeDir);
    const findAgyCache = (
      rawName: string,
      pluginCandidates: readonly string[] = [],
    ): {
      resolvedName: string;
      cache: McpProbeResult | null;
    } => {
      for (const prefix of pluginCandidates) {
        if (!prefix) continue;
        const namespaced = `${prefix}_${rawName}`;
        const hit = agyCaches.get(namespaced);
        if (hit) return { resolvedName: namespaced, cache: hit };
      }
      const direct = agyCaches.get(rawName);
      if (direct) return { resolvedName: rawName, cache: direct };
      // 兜底大小写不敏感匹配
      const lowerRaw = rawName.toLowerCase();
      for (const [dirName, probe] of agyCaches) {
        const lowerDir = dirName.toLowerCase();
        if (
          lowerDir === lowerRaw ||
          pluginCandidates.some((p) => p && lowerDir === `${p.toLowerCase()}_${lowerRaw}`)
        ) {
          return { resolvedName: dirName, cache: probe };
        }
      }
      return { resolvedName: rawName, cache: null };
    };

    const agyGlobalFiles = [
      join(homeDir, ".gemini", "config", "mcp_config.json"),
      join(homeDir, ".gemini", "antigravity", "mcp_config.json"),
      join(homeDir, ".gemini", "settings.json"),
    ];
    for (const filePath of agyGlobalFiles) {
      if (!(await markConfigVisited("agy", filePath))) continue;
      const map = extractJsonServersMap(await readJsonFile(filePath));
      for (const [rawName, rawSpec] of Object.entries(map)) {
        const parsed = parseJsonServerSpec(rawSpec);
        if (!parsed) continue;
        const { resolvedName, cache } = findAgyCache(rawName);
        pushServer({
          id: `agy:global:${resolvedName}`,
          name: resolvedName,
          presetId: "agy",
          sourceLabel: "Antigravity · Global",
          scope: "global",
          configPath: filePath,
          spec: parsed,
          schemaCache: cache,
        });
      }
    }

    // Antigravity 全局插件（结合 `~/.gemini/config/config.json` 判断插件启停）
    const agyMainConfigPath = join(homeDir, ".gemini", "config", "config.json");
    const agyMainConfig = await readJsonFile(agyMainConfigPath);
    const agyPluginsState =
      isRecord(agyMainConfig) && isRecord(agyMainConfig.plugins) ? agyMainConfig.plugins : {};

    const scanAgyPluginsDir = async (pluginsRoot: string, scope: "plugin" | "project") => {
      const rootStat = await safeStat(pluginsRoot);
      if (!rootStat?.isDirectory()) return;
      const entries = await readdir(pluginsRoot, { withFileTypes: true }).catch(() => []);
      entries.sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (!entry.name || entry.name.startsWith(".")) continue;
        const pluginDir = join(pluginsRoot, entry.name);
        const mcpConfigPath = join(pluginDir, "mcp_config.json");
        if (!(await markConfigVisited("agy", mcpConfigPath))) continue;

        const manifest = await readJsonFile(join(pluginDir, "plugin.json"));
        const manifestName =
          isRecord(manifest) && typeof manifest.name === "string" && manifest.name.trim()
            ? manifest.name.trim()
            : entry.name;
        const manifestDisabled = isRecord(manifest) && manifest.disabled === true;
        const overrideEntry = agyPluginsState[entry.name];
        const pluginEnabled =
          isRecord(overrideEntry) && typeof overrideEntry.enabled === "boolean"
            ? overrideEntry.enabled
            : !manifestDisabled;

        const map = extractJsonServersMap(await readJsonFile(mcpConfigPath));
        for (const [rawName, rawSpec] of Object.entries(map)) {
          const parsed = parseJsonServerSpec(rawSpec, pluginEnabled);
          if (!parsed) continue;
          const { resolvedName, cache } = findAgyCache(rawName, [manifestName, entry.name]);
          pushServer({
            id: `agy:${scope}:${entry.name}:${resolvedName}`,
            name: resolvedName,
            presetId: "agy",
            sourceLabel: `Antigravity · ${manifestName}`,
            scope,
            pluginName: manifestName,
            configPath: mcpConfigPath,
            spec: parsed,
            schemaCache: parsed.enabled ? cache : null,
          });
        }
      }
    };

    await scanAgyPluginsDir(join(homeDir, ".gemini", "config", "plugins"), "plugin");

    if (projectDir) {
      for (const relDir of [".agents", ".agent"]) {
        const projMcp = join(projectDir, relDir, "mcp_config.json");
        if (await markConfigVisited("agy", projMcp)) {
          const map = extractJsonServersMap(await readJsonFile(projMcp));
          for (const [rawName, rawSpec] of Object.entries(map)) {
            const parsed = parseJsonServerSpec(rawSpec);
            if (!parsed) continue;
            const { resolvedName, cache } = findAgyCache(rawName);
            pushServer({
              id: `agy:project:${projectDir}:${resolvedName}`,
              name: resolvedName,
              presetId: "agy",
              sourceLabel: "Antigravity · Project",
              scope: "project",
              configPath: projMcp,
              spec: parsed,
              schemaCache: cache,
            });
          }
        }
        await scanAgyPluginsDir(join(projectDir, relDir, "plugins"), "project");
      }
    }
  }

  // 2. Claude Code (`claude`)
  if (enabledSet.has("claude")) {
    const claudeJsonPath = join(homeDir, ".claude.json");
    if (await markConfigVisited("claude", claudeJsonPath)) {
      const claudeDoc = await readJsonFile(claudeJsonPath);
      if (isRecord(claudeDoc)) {
        const globalDisabled = new Set<string>(
          Array.isArray(claudeDoc.disabledMcpServers)
            ? claudeDoc.disabledMcpServers
                .filter((x): x is string => typeof x === "string")
                .map((x) => x.trim().toLowerCase())
            : [],
        );
        const globalMap = extractJsonServersMap(claudeDoc);
        for (const [rawName, rawSpec] of Object.entries(globalMap)) {
          const isEnabled = !globalDisabled.has(rawName.toLowerCase());
          const parsed = parseJsonServerSpec(rawSpec, isEnabled);
          if (!parsed) continue;
          pushServer({
            id: `claude:global:${rawName}`,
            name: rawName,
            presetId: "claude",
            sourceLabel: "Claude Code",
            scope: "global",
            configPath: claudeJsonPath,
            spec: parsed,
          });
        }

        if (projectDir && isRecord(claudeDoc.projects)) {
          const targetKey = normalizePathKey(projectDir);
          for (const [projKey, projVal] of Object.entries(claudeDoc.projects)) {
            if (normalizePathKey(resolve(projKey)) !== targetKey || !isRecord(projVal)) continue;
            const projDisabled = new Set<string>(
              Array.isArray(projVal.disabledMcpServers)
                ? projVal.disabledMcpServers
                    .filter((x): x is string => typeof x === "string")
                    .map((x) => x.trim().toLowerCase())
                : [],
            );
            const projMap = extractJsonServersMap(projVal);
            for (const [rawName, rawSpec] of Object.entries(projMap)) {
              const isEnabled =
                !globalDisabled.has(rawName.toLowerCase()) &&
                !projDisabled.has(rawName.toLowerCase());
              const parsed = parseJsonServerSpec(rawSpec, isEnabled);
              if (!parsed) continue;
              pushServer({
                id: `claude:project:${projectDir}:${rawName}`,
                name: rawName,
                presetId: "claude",
                sourceLabel: "Claude Code · Project",
                scope: "project",
                configPath: claudeJsonPath,
                spec: parsed,
              });
            }
          }
        }
      }
    }

    const claudePluginFiles = await collectClaudePluginMcpFiles(
      join(homeDir, ".claude", "plugins"),
    );
    for (const { pluginName, filePath } of claudePluginFiles) {
      if (!(await markConfigVisited("claude", filePath))) continue;
      const map = extractJsonServersMap(await readJsonFile(filePath));
      for (const [rawName, rawSpec] of Object.entries(map)) {
        const parsed = parseJsonServerSpec(rawSpec);
        if (!parsed) continue;
        pushServer({
          id: `claude:plugin:${pluginName}:${rawName}`,
          name: rawName,
          presetId: "claude",
          sourceLabel: `Claude Code · ${pluginName}`,
          scope: "plugin",
          pluginName,
          configPath: filePath,
          spec: parsed,
        });
      }
    }
  }

  // 3. Codex (`codex`)
  if (enabledSet.has("codex")) {
    const codexTargets: Array<{
      path: string;
      scope: CliMcpScope;
      label: string;
      idPrefix: string;
    }> = [
      {
        path: join(homeDir, ".codex", "config.toml"),
        scope: "global",
        label: "Codex CLI",
        idPrefix: "codex:global",
      },
      ...(projectDir
        ? [
            {
              path: join(projectDir, ".codex", "config.toml"),
              scope: "project" as const,
              label: "Codex CLI · Project",
              idPrefix: `codex:project:${projectDir}`,
            },
          ]
        : []),
    ];

    for (const target of codexTargets) {
      if (!(await markConfigVisited("codex", target.path))) continue;
      const rawToml = await readTextIfSmall(target.path);
      if (!rawToml) continue;
      const parsedServers = parseCodexTomlMcpServers(rawToml);
      for (const [rawName, spec] of Object.entries(parsedServers)) {
        pushServer({
          id: `${target.idPrefix}:${rawName}`,
          name: rawName,
          presetId: "codex",
          sourceLabel: target.label,
          scope: target.scope,
          configPath: target.path,
          spec,
        });
      }
    }
  }

  // 4. Pi Coding Agent (`pi`)
  if (enabledSet.has("pi")) {
    const piFiles: Array<{ path: string; scope: CliMcpScope; label: string; idPrefix: string }> = [
      {
        path: join(homeDir, ".pi", "agent", "mcp.json"),
        scope: "global",
        label: "Pi CLI",
        idPrefix: "pi:global",
      },
      {
        path: join(homeDir, ".pi", "mcp.json"),
        scope: "global",
        label: "Pi CLI",
        idPrefix: "pi:global",
      },
      ...(projectDir
        ? [
            {
              path: join(projectDir, ".pi", "mcp.json"),
              scope: "project" as const,
              label: "Pi CLI · Project",
              idPrefix: `pi:project:${projectDir}`,
            },
          ]
        : []),
    ];
    for (const target of piFiles) {
      if (!(await markConfigVisited("pi", target.path))) continue;
      const map = extractJsonServersMap(await readJsonFile(target.path));
      for (const [rawName, rawSpec] of Object.entries(map)) {
        const parsed = parseJsonServerSpec(rawSpec);
        if (!parsed) continue;
        pushServer({
          id: `${target.idPrefix}:${rawName}`,
          name: rawName,
          presetId: "pi",
          sourceLabel: target.label,
          scope: target.scope,
          configPath: target.path,
          spec: parsed,
        });
      }
    }
  }

  // 5. Grok Build (`grok`)
  if (enabledSet.has("grok")) {
    const grokFiles = [
      join(homeDir, ".grok", "mcp.json"),
      join(homeDir, ".config", "grok", "mcp.json"),
    ];
    for (const filePath of grokFiles) {
      if (!(await markConfigVisited("grok", filePath))) continue;
      const map = extractJsonServersMap(await readJsonFile(filePath));
      for (const [rawName, rawSpec] of Object.entries(map)) {
        const parsed = parseJsonServerSpec(rawSpec);
        if (!parsed) continue;
        pushServer({
          id: `grok:global:${rawName}`,
          name: rawName,
          presetId: "grok",
          sourceLabel: "Grok CLI",
          scope: "global",
          configPath: filePath,
          spec: parsed,
        });
      }
    }
  }

  // 6. 项目根目录 `.mcp.json`（当有已启用 Agent 且传入有效项目目录时）
  if (projectDir && scannedAgents.length > 0) {
    const projectMcpJson = join(projectDir, ".mcp.json");
    if (await markConfigVisited("project-mcp-json", projectMcpJson)) {
      const map = extractJsonServersMap(await readJsonFile(projectMcpJson));
      const sharedPresetIds = scannedAgents.map((a) => a.id);
      const primaryPreset = sharedPresetIds.includes("claude")
        ? "claude"
        : (sharedPresetIds[0] as AgentPresetId);
      for (const [rawName, rawSpec] of Object.entries(map)) {
        const parsed = parseJsonServerSpec(rawSpec);
        if (!parsed) continue;
        pushServer({
          id: `project:${projectDir}:${rawName}`,
          name: rawName,
          presetId: primaryPreset,
          presetIds: sharedPresetIds,
          sourceLabel: "Project .mcp.json",
          scope: "project",
          configPath: projectMcpJson,
          spec: parsed,
        });
      }
    }
  }

  servers.sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    if (Boolean(a.hasCliSchemaCache) !== Boolean(b.hasCliSchemaCache)) {
      return a.hasCliSchemaCache ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  return {
    servers,
    scannedAgents,
    cachedProbes,
    stdioSpecs,
  };
}
