/**
 * 插件页「上下文占用」统计的共享类型定义：汇总规则与常驻记忆、Skills 渐进式索引与 MCP 工具的估算 Token。
 *
 * 只放纯类型和纯常量，不引 Node 或 Electron，主进程、预加载脚本与界面共用。
 */

import type { BuiltinMcpId, ExternalMcpTransport, McpToolInfo } from "./mcp.ts";

/** 规则与常驻记忆的上下文预算参考上限（10,000 tokens）。 */
export const RULES_CONTEXT_BUDGET_TOKENS = 10_000;
/** Skills 渐进式索引与 MCP 工具定义共用的上下文预算参考上限（20,000 tokens）。 */
export const EXTENSIONS_CONTEXT_BUDGET_TOKENS = 20_000;
/** 上下文定制项合计总预算参考上限（规则记忆 10K + Skills/MCP 20K = 30,000 tokens）。 */
export const TOTAL_CONTEXT_BUDGET_TOKENS =
  RULES_CONTEXT_BUDGET_TOKENS + EXTENSIONS_CONTEXT_BUDGET_TOKENS;
/** 兼容旧引用的默认扩展参考上限。 */
export const DEFAULT_CONTEXT_REFERENCE_BUDGET_TOKENS = EXTENSIONS_CONTEXT_BUDGET_TOKENS;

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
  maxTokens?: number;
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
  /** 是否因超出 Skills 与 MCP 共享的 20,000 tokens 预算上限而被略过。 */
  truncated: boolean;
  /** 是否因与前面启用的 Skill 同名而被去重略过。 */
  deduplicated: boolean;
  isSymlink: boolean;
  extraFileCount: number;
  indexTokens: number;
  fullTokens: number;
};

export type ContextMcpServerItem = {
  /** 与缓存探测和前端 `probes` 一致的键：内置为 id，外部为 `ext:<id>`，CLI 原生为 `cli:<id>`。 */
  key: string;
  id: string;
  name: string;
  source: "builtin" | "external" | "cli";
  /** CLI 原生 MCP 的来源说明，如 `Antigravity · figma`、`Claude Code`。 */
  sourceLabel?: string;
  /** CLI 原生 MCP 的配置文件路径，用于在预算明细行直接点击定位。 */
  configPath?: string;
  /** 是否为只读项（CLI 原生 MCP 在 SoloLab 内不提供启停开关）。 */
  readOnly?: boolean;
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
  rulesBudgetTokens: number;
  extensionsBudgetTokens: number;
  totalBudgetTokens: number;
  totalEstimatedTokens: number;
  rules: {
    totalTokens: number;
    projectTokens: number;
    globalTokens: number;
    enabledCount: number;
    items: ContextRuleItem[];
  };
  skills: {
    totalTokens: number;
    budgetTokens: number;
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
