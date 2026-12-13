/**
 * 用量与配额监控的共享类型（主进程、预加载脚本与前端界面共用）。
 */

export type QuotaWindow = "5h" | "weekly" | "custom";

export type QuotaProviderId = "agy" | "codex" | "grok" | "deepseek";

export type QuotaBalanceItem = {
  /** 币种代码（如 "CNY" / "USD"）。 */
  currency: string;
  /** 当前可用总余额（充值 + 赠金）。 */
  totalBalance: number;
  /** 赠金余额（可选）。 */
  grantedBalance?: number;
  /** 充值余额（可选）。 */
  toppedUpBalance?: number;
};

export type QuotaBucket = {
  id: string;
  name: string;
  window: QuotaWindow;
  /** 可选：服务端上报的窗口时长（分钟，例如 300=5h、10080=7d、43200=30d）。 */
  windowDurationMins?: number;
  /** 剩余比例，范围 0~1。 */
  remainingFraction: number;
  /** 重置时间（ISO 字符串）；本周期未使用时为 null。 */
  resetTime: string | null;
};

export type QuotaGroup = {
  name: string;
  description?: string;
  buckets: QuotaBucket[];
};

export type ProviderQuotaSnapshot = {
  providerId: QuotaProviderId;
  name: string;
  groups: QuotaGroup[];
  /** 服务端自动识别的可读套餐名（如 Antigravity 的 Ultra / Pro，Codex 的 Free / Plus / Pro，Grok 的 SuperGrok Lite）。 */
  planLabel?: string;
  /** 可选：预付余额（美元），例如 Grok Build 账号充值余额；仅在 > 0 时展示。 */
  prepaidBalanceUsd?: number;
  /** 可选：多币种账户余额列表（例如 DeepSeek 官方 `/user/balance`）。 */
  balances?: QuotaBalanceItem[];
  /** 可选：账户当前是否可用（例如 DeepSeek `is_available`）。 */
  balanceAvailable?: boolean;
  /** 拉取时间戳（毫秒），未拉取过时为 0。 */
  fetchedAt: number;
  /** 正在拉取中。 */
  syncing: boolean;
  /** 最近一次拉取失败的错误信息。 */
  error?: string;
  /** CLI 未安装等不可用提示。 */
  unavailableReason?: string;
};

export type QuotaSnapshot = {
  groups: QuotaGroup[];
  /** 主配额源自动识别的可读套餐名。 */
  planLabel?: string;
  /** 拉取时间戳（毫秒），未拉取过时为 0。 */
  fetchedAt: number;
  /** 正在拉取中。 */
  syncing: boolean;
  /** 最近一次拉取失败的错误信息。 */
  error?: string;
  /** CLI 未安装等不可用提示。 */
  unavailableReason?: string;
  /** 多 Agent 聚合配额列表（如 Antigravity + Codex + Grok Build）；缺省时前端按单 Antigravity 视图兜底。 */
  providers?: ProviderQuotaSnapshot[];
};

export type UsageSettings = {
  /** 是否在 macOS 菜单栏常驻显示配额图标。 */
  menuBarEnabled: boolean;
};

export type UsageSettingsInput = Partial<UsageSettings>;

export type ActiveUsageTask = {
  sessionId: string;
  presetId?: string;
  title?: string;
  modelId?: string;
  startedAt: number;
  firstTokenAt?: number;
  streaming: boolean;
};

export type UsagePresetStats = {
  presetId: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  cacheHitRate: number | null;
  estimatedCostUsd: number;
  savedByCacheUsd: number;
};

export type UsageRange = "today" | "7d" | "30d" | "all";

export type UsageFilter = {
  presetId?: string;
  modelId?: string;
};

export type UsageLogsQuery = UsageFilter & {
  range?: UsageRange;
  limit?: number;
  offset?: number;
};

export type UsageTurnLog = {
  id: number;
  sessionId: string;
  presetId: string;
  modelId: string;
  startedAt: number;
  finishedAt: number;
  ttftMs: number | null;
  genDurationMs: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  savedByCacheUsd: number;
  tokensPerSec: number | null;
  stopReason: string | null;
};

export type UsagePriceItem = {
  label: string;
  pattern: string;
  inputPerM: number;
  outputPerM: number;
  cachedReadPerM: number;
  cachedWritePerM: number;
};

export type UsageModelStats = {
  modelId: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  savedByCacheUsd: number;
  avgTtftMs: number | null;
  avgTokensPerSec: number | null;
};

export type UsageDailyPoint = {
  /** 本地日期 YYYY-MM-DD。 */
  date: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
};

export type UsageSummary = {
  range: UsageRange;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  /** 缓存命中率（0~1）；总输入为 0 时为 null。 */
  cacheHitRate: number | null;
  estimatedCostUsd: number;
  savedByCacheUsd: number;
  avgTtftMs: number | null;
  avgTokensPerSec: number | null;
  latestTtftMs: number | null;
  latestTokensPerSec: number | null;
  latestModelId: string | null;
  daily: UsageDailyPoint[];
  byModel: UsageModelStats[];
  byPreset: UsagePresetStats[];
  availablePresets: string[];
  availableModels: string[];
  activeTasks: ActiveUsageTask[];
};

export type UsageEvent =
  | { kind: "quotaUpdated"; quota: QuotaSnapshot }
  | { kind: "activeTasksChanged"; tasks: ActiveUsageTask[] }
  | { kind: "recordAdded" }
  | { kind: "settingsChanged"; settings: UsageSettings };
