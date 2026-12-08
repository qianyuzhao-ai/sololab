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
import { t } from "../i18n/index.ts";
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
    get label() {
      return t("plugins.target.generic.label");
    },
    get hint() {
      return t("plugins.target.generic.hint");
    },
    language: "json",
  },
  {
    id: "claude-code",
    label: "Claude Code",
    get hint() {
      return t("plugins.target.claudeCode.hint");
    },
    language: "bash",
  },
  {
    id: "codex",
    label: "Codex CLI",
    get hint() {
      return t("plugins.target.codex.hint");
    },
    language: "toml",
  },
  {
    id: "pi",
    label: "Pi CLI",
    get hint() {
      return t("plugins.target.pi.hint");
    },
    language: "bash",
  },
  {
    id: "antigravity",
    label: "Antigravity",
    get hint() {
      return t("plugins.target.antigravity.hint");
    },
    language: "json",
  },
  {
    id: "vscode",
    label: "VS Code",
    get hint() {
      return t("plugins.target.vscode.hint");
    },
    language: "json",
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    get hint() {
      return t("plugins.target.claudeDesktop.hint");
    },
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
  if (!name) return t("plugins.validate.nameRequired");
  if (!MCP_NAME_RE.test(name)) {
    return t("plugins.validate.nameFormat");
  }
  if (BUILTIN_ID_SET.has(name.toLowerCase())) {
    return t("plugins.validate.nameReserved", { name });
  }
  const ignoreLower = ignoreName?.trim().toLowerCase();
  const conflict = existingNames.some((item) => {
    const lower = item.trim().toLowerCase();
    return lower === name.toLowerCase() && lower !== ignoreLower;
  });
  if (conflict) return t("plugins.validate.nameDuplicate", { name });

  if (draft.description.trim().length > 200) {
    return t("plugins.validate.descTooLong");
  }

  if (draft.transport === "stdio") {
    const parts = splitCommandLine(draft.commandLine);
    if (parts.length === 0) return t("plugins.validate.commandRequired");
    const envPairs = filterValidPairs(draft.env);
    const seen = new Set<string>();
    for (const pair of envPairs) {
      if (!pair.name) return t("plugins.validate.envNameEmpty");
      if (pair.name.includes("=") || /[\0\r\n]/.test(pair.name)) {
        return t("plugins.validate.envNameInvalid", { name: pair.name });
      }
      if (seen.has(pair.name)) return t("plugins.validate.envDuplicate", { name: pair.name });
      seen.add(pair.name);
    }
    return undefined;
  }

  const rawUrl = draft.url.trim();
  if (!rawUrl) return t("plugins.validate.urlRequired");
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return t("plugins.validate.urlInvalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return t("plugins.validate.urlProtocol");
  }

  const headerPairs = filterValidPairs(draft.headers);
  const seenHeaders = new Set<string>();
  for (const pair of headerPairs) {
    if (!pair.name) return t("plugins.validate.headerNameEmpty");
    if (!HTTP_HEADER_NAME_RE.test(pair.name)) {
      return t("plugins.validate.headerNameInvalid", { name: pair.name });
    }
    if (/[\0\r\n]/.test(pair.value)) {
      return t("plugins.validate.headerValueNewline", { name: pair.name });
    }
    const lower = pair.name.toLowerCase();
    if (seenHeaders.has(lower)) return t("plugins.validate.headerDuplicate", { name: pair.name });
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
    return { warning: t("plugins.import.skipNameFormat", { name }) };
  }
  if (BUILTIN_ID_SET.has(cleanName.toLowerCase())) {
    return { warning: t("plugins.import.skipBuiltin", { name: cleanName }) };
  }
  if (existingLower.has(cleanName.toLowerCase())) {
    return { warning: t("plugins.import.skipDuplicate", { name: cleanName }) };
  }

  const description = typeof spec.description === "string" ? spec.description.trim() : "";
  const enabled = spec.disabled === true ? false : spec.enabled !== false;

  if (typeof spec.command === "string" && spec.command.trim()) {
    const args = Array.isArray(spec.args)
      ? spec.args.map((arg) => (typeof arg === "string" ? arg : String(arg ?? "")))
      : [];
    const env = parseKeyValueField(spec.env);
    if (!env) {
      return { warning: t("plugins.import.skipEnvFormat", { name: cleanName }) };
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
      return { warning: t("plugins.import.skipUrlFormat", { name: cleanName }) };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { warning: t("plugins.import.skipUrlProtocol", { name: cleanName }) };
    }
    const headers = parseKeyValueField(spec.headers);
    if (!headers) {
      return { warning: t("plugins.import.skipHeadersFormat", { name: cleanName }) };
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

  return { warning: t("plugins.import.skipMissingEndpoint", { name: cleanName }) };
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
    return { items: [], warnings: [], error: t("plugins.import.errorJsonSyntax") };
  }

  if (!isRecord(parsed)) {
    return { items: [], warnings: [], error: t("plugins.import.errorRootObject") };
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
      warnings.push(t("plugins.import.skipNotObject", { name }));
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
    return { items: [], warnings: [], error: t("plugins.import.errorEmpty") };
  }

  return { items, warnings };
}
