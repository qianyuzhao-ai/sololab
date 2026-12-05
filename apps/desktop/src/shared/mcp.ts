/**
 * 内置 MCP 服务暴露与外部 MCP 服务接入的共享类型与常量。
 *
 * 只放纯类型和纯常量，不依赖 Node 或 Electron，供主进程、预加载脚本和前端界面共用。
 */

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
  error?: string;
  /** 远程 MCP 返回 401 且支持 OAuth 2.1 时为 true，提示界面引导用户去浏览器登录授权。 */
  authRequired?: boolean;
};

export type McpSnapshot = {
  builtins: BuiltinMcpInfo[];
  externals: ExternalMcpServer[];
};

export type McpEvent = {
  kind: "changed";
};
