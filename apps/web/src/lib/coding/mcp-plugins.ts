/**
 * 插件页（MCP 管理）纯前端逻辑：
 * - 生成给其他 App 接入 SoloLab 4 个内置 MCP 的配置片段；
 * - 外部 MCP 表单草稿校验与互转；
 * - 标准 MCP JSON 批量导入解析（兼容 Cursor / Claude / VS Code / Antigravity 常见格式）。
 */
import {
  BUILTIN_MCP_IDS,
  type BuiltinMcpId,
  type ExternalMcpServer,
  type ExternalMcpServerInput,
  type ExternalMcpTransport,
  type McpKeyValue,
} from "@sololab/desktop/api";
import { shellQuote, splitCommandLine } from "./launch-config.ts";

export type ExternalAppTargetId =
  | "generic"
  | "claude-code"
  | "codex"
  | "pi"
  | "antigravity"
  | "vscode"
  | "claude-desktop";

export type ExternalAppTargetInfo = {
  id: ExternalAppTargetId;
  label: string;
  hint: string;
  language: "json" | "bash" | "toml";
};

export const EXTERNAL_APP_TARGETS: readonly ExternalAppTargetInfo[] = [
  {
    id: "generic",
    label: "通用 JSON",
    hint: "适用于 Cursor、Cherry Studio、Windsurf 等支持 Streamable HTTP 的客户端（如 mcp.json）",
    language: "json",
  },
  {
    id: "claude-code",
    label: "Claude Code",
    hint: "在系统终端运行以下命令，把选中的 SoloLab MCP 加进 Claude Code",
    language: "bash",
  },
  {
    id: "codex",
    label: "Codex CLI",
    hint: "追加到 ~/.codex/config.toml",
    language: "toml",
  },
  {
    id: "pi",
    label: "Pi CLI",
    hint: "在系统终端运行以下命令，把选中的 SoloLab MCP 加进 ~/.pi/agent/mcp.json",
    language: "bash",
  },
  {
    id: "antigravity",
    label: "Antigravity",
    hint: "添加到 ~/.gemini/antigravity/mcp_config.json",
    language: "json",
  },
  {
    id: "vscode",
    label: "VS Code",
    hint: "添加到工作区 .vscode/mcp.json 或用户配置 mcp.json",
    language: "json",
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    hint: "通过 mcp-remote 桥接本机 HTTP MCP，添加到 claude_desktop_config.json",
    language: "json",
  },
];

export type ExposeServerSpec = {
  id: BuiltinMcpId;
  url: string;
};

/** 为其他应用生成接入 SoloLab 内置 MCP 的配置文本。 */
export function buildExternalAppConfig(
  targetId: ExternalAppTargetId,
  servers: readonly ExposeServerSpec[],
): string {
  if (servers.length === 0) return "";

  switch (targetId) {
    case "generic": {
      const mcpServers = Object.fromEntries(servers.map((item) => [item.id, { url: item.url }]));
      return JSON.stringify({ mcpServers }, null, 2);
    }
    case "claude-code": {
      return servers
        .map(
          (item) =>
            `claude mcp add --transport http ${shellQuote(item.id)} ${shellQuote(item.url)}`,
        )
        .join("\n");
    }
    case "codex": {
      return servers
        .map((item) => `[mcp_servers.${item.id}]\nurl = ${JSON.stringify(item.url)}`)
        .join("\n\n");
    }
    case "pi": {
      return servers
        .map((item) => `pi mcp add ${shellQuote(item.id)} --url ${shellQuote(item.url)}`)
        .join("\n");
    }
    case "antigravity": {
      const mcpServers = Object.fromEntries(
        servers.map((item) => [item.id, { serverUrl: item.url }]),
      );
      return JSON.stringify({ mcpServers }, null, 2);
    }
    case "vscode": {
      const entries = Object.fromEntries(
        servers.map((item) => [item.id, { type: "http", url: item.url }]),
      );
      return JSON.stringify({ servers: entries }, null, 2);
    }
    case "claude-desktop": {
      const mcpServers = Object.fromEntries(
        servers.map((item) => [
          item.id,
          {
            command: "npx",
            args: ["-y", "mcp-remote", item.url],
          },
        ]),
      );
      return JSON.stringify({ mcpServers }, null, 2);
    }
  }
}

export type ExternalMcpFormDraft = {
  name: string;
  description: string;
  transport: ExternalMcpTransport;
  commandLine: string;
  env: McpKeyValue[];
  url: string;
  headers: McpKeyValue[];
};

const BUILTIN_ID_SET = new Set<string>(BUILTIN_MCP_IDS);
const MCP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const HTTP_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export function emptyExternalMcpDraft(): ExternalMcpFormDraft {
  return {
    name: "",
    description: "",
    transport: "stdio",
    commandLine: "",
    env: [],
    url: "",
    headers: [],
  };
}

function formatCommandLine(command: string, args: readonly string[]): string {
  const parts = [command, ...args].filter(Boolean);
  return parts.map((part) => (/\s|["']/.test(part) ? JSON.stringify(part) : part)).join(" ");
}

export function externalMcpToDraft(server: ExternalMcpServer): ExternalMcpFormDraft {
  if (server.transport === "stdio") {
    return {
      name: server.name,
      description: server.description ?? "",
      transport: "stdio",
      commandLine: formatCommandLine(server.command, server.args),
      env: server.env.map((item) => ({ ...item })),
      url: "",
      headers: [],
    };
  }
  return {
    name: server.name,
    description: server.description ?? "",
    transport: server.transport,
    commandLine: "",
    env: [],
    url: server.url,
    headers: server.headers.map((item) => ({ ...item })),
  };
}

function filterValidPairs(pairs: readonly McpKeyValue[]): McpKeyValue[] {
  return pairs
    .map((item) => ({ name: item.name.trim(), value: item.value }))
    .filter((item) => item.name.length > 0 || item.value.length > 0);
}

export function validateExternalMcpDraft(
  draft: ExternalMcpFormDraft,
  existingNames: readonly string[],
  ignoreName?: string,
): string | undefined {
  const name = draft.name.trim();
  if (!name) return "请填写 MCP 服务名称";
  if (!MCP_NAME_RE.test(name)) {
    return "名称只能包含英文字母、数字、点（.）、下划线（_）和连字符（-）";
  }
  if (BUILTIN_ID_SET.has(name.toLowerCase())) {
    return `「${name}」是 SoloLab 内置 MCP 保留名称，请换一个名称`;
  }
  const ignoreLower = ignoreName?.trim().toLowerCase();
  const conflict = existingNames.some((item) => {
    const lower = item.trim().toLowerCase();
    return lower === name.toLowerCase() && lower !== ignoreLower;
  });
  if (conflict) return `已存在名为「${name}」的外部 MCP 服务`;

  if (draft.description.trim().length > 200) {
    return "说明文字不能超过 200 个字符";
  }

  if (draft.transport === "stdio") {
    const parts = splitCommandLine(draft.commandLine);
    if (parts.length === 0)
      return "请填写启动命令，例如 npx -y @modelcontextprotocol/server-github";
    const envPairs = filterValidPairs(draft.env);
    const seen = new Set<string>();
    for (const pair of envPairs) {
      if (!pair.name) return "环境变量名称不能为空";
      if (pair.name.includes("=") || /[\0\r\n]/.test(pair.name)) {
        return `环境变量名不合法：${pair.name}`;
      }
      if (seen.has(pair.name)) return `环境变量 ${pair.name} 重复`;
      seen.add(pair.name);
    }
    return undefined;
  }

  const rawUrl = draft.url.trim();
  if (!rawUrl) return "请填写远程 MCP 地址";
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return "请输入合法的 http 或 https URL";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "远程 MCP 地址只支持 http 或 https 协议";
  }

  const headerPairs = filterValidPairs(draft.headers);
  const seenHeaders = new Set<string>();
  for (const pair of headerPairs) {
    if (!pair.name) return "HTTP 请求头名称不能为空";
    if (!HTTP_HEADER_NAME_RE.test(pair.name)) {
      return `HTTP 请求头名称不合法：${pair.name}`;
    }
    if (/[\0\r\n]/.test(pair.value)) {
      return `HTTP 请求头 ${pair.name} 的值不能包含换行`;
    }
    const lower = pair.name.toLowerCase();
    if (seenHeaders.has(lower)) return `HTTP 请求头 ${pair.name} 重复`;
    seenHeaders.add(lower);
  }

  return undefined;
}

export function draftToExternalMcpInput(
  draft: ExternalMcpFormDraft,
  enabled = true,
): ExternalMcpServerInput {
  const name = draft.name.trim();
  const description = draft.description.trim();
  if (draft.transport === "stdio") {
    const [command = "", ...args] = splitCommandLine(draft.commandLine);
    const env = filterValidPairs(draft.env);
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
  const headers = filterValidPairs(draft.headers);
  return {
    name,
    ...(description ? { description } : {}),
    enabled,
    transport: draft.transport,
    url: draft.url.trim(),
    headers,
  };
}

/** 将单个外部 MCP 转回通用 JSON 片段，方便复制分享给其他应用。 */
export function externalMcpToShareJson(server: ExternalMcpServer): string {
  if (server.transport === "stdio") {
    const env = server.env.length
      ? Object.fromEntries(server.env.map((item) => [item.name, item.value]))
      : undefined;
    return JSON.stringify(
      {
        mcpServers: {
          [server.name]: {
            command: server.command,
            ...(server.args.length ? { args: server.args } : {}),
            ...(env ? { env } : {}),
          },
        },
      },
      null,
      2,
    );
  }
  const headers = server.headers.length
    ? Object.fromEntries(server.headers.map((item) => [item.name, item.value]))
    : undefined;
  return JSON.stringify(
    {
      mcpServers: {
        [server.name]: {
          type: server.transport,
          url: server.url,
          ...(headers ? { headers } : {}),
        },
      },
    },
    null,
    2,
  );
}

export type ParsedMcpImport = {
  items: ExternalMcpServerInput[];
  warnings: string[];
  error?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseKeyValueField(raw: unknown): McpKeyValue[] | undefined {
  if (raw === undefined || raw === null) return [];
  if (Array.isArray(raw)) {
    const pairs: McpKeyValue[] = [];
    for (const item of raw) {
      if (!isRecord(item) || typeof item.name !== "string") return undefined;
      pairs.push({
        name: item.name.trim(),
        value: typeof item.value === "string" ? item.value : String(item.value ?? ""),
      });
    }
    return pairs;
  }
  if (isRecord(raw)) {
    return Object.entries(raw).map(([key, value]) => ({
      name: key.trim(),
      value: typeof value === "string" ? value : String(value ?? ""),
    }));
  }
  return undefined;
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
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith("/sse")) return "sse";
  } catch {
    // 交给后续 URL 校验报错
  }
  return "http";
}

function parseSingleEntry(
  name: string,
  spec: Record<string, unknown>,
  existingLower: Set<string>,
): { item?: ExternalMcpServerInput; warning?: string } {
  const cleanName = name.trim();
  if (!MCP_NAME_RE.test(cleanName)) {
    return { warning: `已跳过「${name}」：名称格式不支持` };
  }
  if (BUILTIN_ID_SET.has(cleanName.toLowerCase())) {
    return { warning: `已跳过「${cleanName}」：与 SoloLab 内置 MCP 重名` };
  }
  if (existingLower.has(cleanName.toLowerCase())) {
    return { warning: `已跳过「${cleanName}」：已存在同名外部 MCP` };
  }

  const description = typeof spec.description === "string" ? spec.description.trim() : "";
  const enabled = spec.disabled === true ? false : spec.enabled !== false;

  if (typeof spec.command === "string" && spec.command.trim()) {
    const args = Array.isArray(spec.args)
      ? spec.args.map((arg) => (typeof arg === "string" ? arg : String(arg ?? "")))
      : [];
    const env = parseKeyValueField(spec.env);
    if (!env) {
      return { warning: `已跳过「${cleanName}」：env 字段格式不正确` };
    }
    return {
      item: {
        name: cleanName,
        ...(description ? { description } : {}),
        enabled,
        transport: "stdio",
        command: spec.command.trim(),
        args,
        env,
      },
    };
  }

  const rawUrl =
    typeof spec.url === "string"
      ? spec.url.trim()
      : typeof spec.serverUrl === "string"
        ? spec.serverUrl.trim()
        : "";
  if (rawUrl) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { warning: `已跳过「${cleanName}」：URL 格式不合法` };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { warning: `已跳过「${cleanName}」：仅支持 http / https 地址` };
    }
    const headers = parseKeyValueField(spec.headers);
    if (!headers) {
      return { warning: `已跳过「${cleanName}」：headers 字段格式不正确` };
    }
    return {
      item: {
        name: cleanName,
        ...(description ? { description } : {}),
        enabled,
        transport: inferRemoteTransport(spec.type, parsed.toString()),
        url: parsed.toString(),
        headers,
      },
    };
  }

  return { warning: `已跳过「${cleanName}」：缺少 command 或 url` };
}

/**
 * 解析标准 MCP JSON 配置文本，支持：
 * - `{ mcpServers: { name: { ... } } }`
 * - `{ servers: { name: { ... } } }`（VS Code）
 * - `{ name: { command/url ... } }`（平铺字典）
 * - `{ name: "...", command/url: ... }`（单个服务对象）
 */
export function parseMcpJsonImport(
  rawText: string,
  existingNames: readonly string[],
): ParsedMcpImport {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { items: [], warnings: [], error: undefined };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { items: [], warnings: [], error: "JSON 格式不正确，请检查括号与引号" };
  }

  if (!isRecord(parsed)) {
    return { items: [], warnings: [], error: "顶层结构必须是 JSON 对象" };
  }

  let map: Record<string, unknown> | undefined;
  if (isRecord(parsed.mcpServers)) {
    map = parsed.mcpServers;
  } else if (isRecord(parsed.servers)) {
    map = parsed.servers;
  } else if (
    typeof parsed.name === "string" &&
    (typeof parsed.command === "string" ||
      typeof parsed.url === "string" ||
      typeof parsed.serverUrl === "string")
  ) {
    map = { [parsed.name]: parsed };
  } else {
    map = parsed;
  }

  const existingLower = new Set(existingNames.map((item) => item.trim().toLowerCase()));
  const items: ExternalMcpServerInput[] = [];
  const warnings: string[] = [];

  for (const [name, value] of Object.entries(map)) {
    if (!isRecord(value)) {
      warnings.push(`已跳过「${name}」：配置值必须是对象`);
      continue;
    }
    const res = parseSingleEntry(name, value, existingLower);
    if (res.warning) {
      warnings.push(res.warning);
      continue;
    }
    if (res.item) {
      existingLower.add(res.item.name.toLowerCase());
      items.push(res.item);
    }
  }

  if (items.length === 0 && warnings.length === 0) {
    return { items: [], warnings: [], error: "未在 JSON 中找到可用的 MCP 服务配置" };
  }

  return { items, warnings };
}
