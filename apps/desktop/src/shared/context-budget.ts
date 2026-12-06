/**
 * 插件页「上下文占用」统计的共享类型定义：汇总规则与常驻记忆、Skills 渐进式索引与 MCP 工具的估算 Token。
 *
 * 只放纯类型和纯常量，不引 Node 或 Electron，主进程、预加载脚本与界面共用。
 */

import type { BuiltinMcpId, ExternalMcpTransport, McpToolInfo } from "./mcp.ts";

/** 上下文占用进度条的默认参考上限（与主流编程 Agent 的 20,000 tokens 参考线一致）。 */
export const DEFAULT_CONTEXT_REFERENCE_BUDGET_TOKENS = 20_000;

export type RuleSourceKind = "sololab-memory" | "project-rule" | "global-rule";

export type ContextRuleItem = {
  id: string;
  name: string;
  kind: RuleSourceKind;
  /** 展示用来源标签，例如「SoloLab 记忆」「当前项目」「Antigravity · firebase」。 */
  sourceLabel: string;
  enabled: boolean;
  /** 文件规则的本地绝对路径（常驻记忆项没有文件路径）。 */
  path?: string;
  summary: string;
  chars: number;
  maxChars?: number;
  truncated?: boolean;
  itemCount?: number;
  tokens: number;
};

export type ContextSkillItem = {
  id: string;
  name: string;
  dirName: string;
  description: string;
  skillFilePath: string;
  enabled: boolean;
  /** 是否进入本次会话实际下发的 `<sololab_skills>` 索引。 */
  included: boolean;
  /** 是否因超出 `MAX_SKILLS_CONTEXT_CHARS`（6,000 字符）上限而被略过。 */
  truncated: boolean;
  /** 是否因与前面启用的 Skill 同名而被去重略过。 */
  deduplicated: boolean;
  isSymlink: boolean;
  extraFileCount: number;
  indexTokens: number;
  fullTokens: number;
};

export type ContextMcpServerItem = {
  /** 与缓存探测和前端 `probes` 一致的键：内置为 id，外部为 `ext:<id>`。 */
  key: string;
  id: string;
  name: string;
  source: "builtin" | "external";
  builtinId?: BuiltinMcpId;
  transport: "http" | ExternalMcpTransport;
  enabled: boolean;
  running: boolean;
  probed: boolean;
  probedAt?: string;
  toolCount: number;
  /** 所有工具定义（含 Schema）合计的估算 Token（未探测时为 0）。 */
  tokens: number;
  /** 探测到的服务端 instructions 估算 Token（仅参考，未计入 `tokens` 避免与记忆重复）。 */
  instructionsTokens: number;
  tools: McpToolInfo[];
  error?: string;
};

export type ContextBudgetSnapshot = {
  generatedAt: string;
  projectPath: string | null;
  referenceBudgetTokens: number;
  totalEstimatedTokens: number;
  rules: {
    totalTokens: number;
    enabledCount: number;
    items: ContextRuleItem[];
  };
  skills: {
    totalTokens: number;
    overheadTokens: number;
    untruncatedIndexTokens: number;
    enabledFullTokens: number;
    usedChars: number;
    maxChars: number;
    totalCount: number;
    enabledCount: number;
    includedCount: number;
    truncatedCount: number;
    items: ContextSkillItem[];
  };
  mcp: {
    totalTokens: number;
    enabledServerCount: number;
    probedEnabledServerCount: number;
    unprobedEnabledServerCount: number;
    totalToolCount: number;
    servers: ContextMcpServerItem[];
  };
};
