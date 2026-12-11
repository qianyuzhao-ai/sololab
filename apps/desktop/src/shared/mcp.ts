/**
 * 内置 MCP 服务暴露与外部 MCP 服务接入的共享类型与常量。
 *
 * 只放纯类型和纯常量，不依赖 Node 或 Electron，供主进程、预加载脚本和前端界面共用。
 */

import type { AgentPresetId } from "./agent.ts";

export const BUILTIN_MCP_IDS = [
  "sololab_notes",
  "sololab_memory",
  "sololab_canvas",
  "sololab_browser",
] as const;

export type BuiltinMcpId = (typeof BUILTIN_MCP_IDS)[number];

export type ExternalMcpTransport = "stdio" | "http" | "sse";

export type McpKeyValue = {
  name: string;
  value: string;
};

export type McpToolInfo = {
  name: string;
  title?: string;
  description?: string;
  /** 工具名称、描述及 inputSchema 序列化后的估算 Token。 */
  estimatedTokens?: number;
};

/** SoloLab 内置 MCP 服务的运行态与持久化开关快照。 */
export type BuiltinMcpInfo = {
  id: BuiltinMcpId;
  enabled: boolean;
  running: boolean;
  preferredPort: number;
  url: string | null;
  error?: string;
};

type ExternalMcpBase = {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

/** 远程 MCP 的 OAuth 授权状态摘要（不包含原始令牌）。 */
export type McpOAuthStatus = {
  authorized: boolean;
  expiresAt?: string;
  scope?: string;
};

/** 发起远程 MCP 浏览器 OAuth 授权时的入参。 */
export type McpRemoteAuthInput = {
  url: string;
  transport: "http" | "sse";
  headers?: McpKeyValue[];
};

/** 用户配置的外部 MCP 服务（支持本机 stdio 命令与远程 HTTP / SSE）。 */
export type ExternalMcpServer =
  | (ExternalMcpBase & {
      transport: "stdio";
      command: string;
      args: string[];
      env: McpKeyValue[];
    })
  | (ExternalMcpBase & {
      transport: "http" | "sse";
      url: string;
      headers: McpKeyValue[];
      oauth?: McpOAuthStatus;
    });

export type ExternalMcpServerInput =
  | {
      name: string;
      description?: string;
      enabled?: boolean;
      transport: "stdio";
      command: string;
      args?: string[];
      env?: McpKeyValue[];
    }
  | {
      name: string;
      description?: string;
      enabled?: boolean;
      transport: "http" | "sse";
      url: string;
      headers?: McpKeyValue[];
    };

export type ExternalMcpImportResult = {
  added: ExternalMcpServer[];
  skipped: Array<{ name: string; reason: string }>;
};

export type McpProbeResult = {
  ok: boolean;
  latencyMs: number;
  serverInfo?: {
    name?: string;
    title?: string;
    version?: string;
  };
  instructions?: string;
  tools: McpToolInfo[];
  /** 所有工具定义（含 Schema）合计占用的估算 Token。 */
  estimatedTokens?: number;
  /** 服务自述 instructions 文本占用的估算 Token（未计入上方工具合计，供参考）。 */
  instructionsTokens?: number;
  /** 最近一次探测的时间戳（ISO 字符串）。 */
  probedAt?: string;
  error?: string;
  /** 远程 MCP 返回 401 且支持 OAuth 2.1 时为 true，提示界面引导用户去浏览器登录授权。 */
  authRequired?: boolean;
};

export type CliMcpScope = "global" | "plugin" | "project";

/**
 * 从已启用 ACP Agent 本机配置文件只读发现的 MCP 服务。
 *
 * 合规与设计边界：
 * - SoloLab 只做展示与配置文件定位（Reveal），绝不改写 CLI 配置文件；
 * - 不跨进程暴露 CLI 配置里的环境变量值、请求头或任何 OAuth 令牌。
 */
export type CliMcpServer = {
  id: string;
  name: string;
  presetId: AgentPresetId;
  presetIds: AgentPresetId[];
  /** 界面展示的来源标签，如 `Antigravity · figma`、`Claude Code`、`Codex CLI`、`Project .mcp.json`。 */
  sourceLabel: string;
  scope: CliMcpScope;
  pluginName?: string;
  enabled: boolean;
  transport: ExternalMcpTransport;
  /** stdio 为命令摘要，http/sse 为远程地址。 */
  endpoint: string;
  command?: string;
  args?: string[];
  url?: string;
  /** 本机配置文件绝对路径，供点击 Reveal 在 Finder 中定位。 */
  configPath: string;
  /** 是否已从 CLI 本机缓存目录直接读到完整工具 Schema（无需联网或触碰 OAuth 即可展示工具与估算 Token）。 */
  hasCliSchemaCache?: boolean;
};

export type ScannedCliAgentInfo = {
  id: AgentPresetId;
  name: string;
};

export type McpSnapshot = {
  builtins: BuiltinMcpInfo[];
  externals: ExternalMcpServer[];
  /** 当前已启用 ACP Agent 本机配置中发现的只读 CLI MCP 列表。 */
  cliServers?: CliMcpServer[];
  /** 本次扫描覆盖的已启用 ACP Agent 列表。 */
  scannedAgents?: ScannedCliAgentInfo[];
  /** 本地持久化的最近一次成功探测缓存（含 CLI 本机 Schema 缓存），按内置 id、`ext:<id>` 或 `cli:<id>` 索引。 */
  cachedProbes?: Record<string, McpProbeResult>;
};

export type McpEvent = {
  kind: "changed";
};
