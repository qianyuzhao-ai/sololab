/**
 * 多源官方配额与余额查询服务（Antigravity + Codex + Grok Build + DeepSeek）。
 *
 * - Antigravity：通过本机官方 `agy usage --json` 拉取 5 小时 / 本周剩余配额与重置时间；
 * - Codex：优先复用运行中的 `CodexAcpBridge` 调用 `account/rateLimits/read`（并接收 `account/rateLimits/updated` 实时推送），
 *   未连接时按需临时拉起 `codex app-server --stdio` 读取后立即关闭；
 * - Grok Build：优先复用运行中的 Grok ACP 长连接调用 `_x.ai/billing`，
 *   未连接时按需临时拉起 `grok agent stdio` 查询套餐与剩余配额后立即关闭；
 * - DeepSeek：复用「设置 → AI」里保存的官方 DeepSeek API Key，直连 `https://api.deepseek.com/user/balance` 查询账户余额；
 * - 不触碰任何 OAuth token 或非公开本地接口；
 * - 并发刷新自动合并（single-flight），多源并行拉取且各自完成即推送，互不阻塞。
 */
import { type ExecFileException, execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { AcpClient, AgentRpcError, type LineTransport } from "@sololab/agent-protocol";
import type {
  ProviderQuotaSnapshot,
  QuotaBalanceItem,
  QuotaBucket,
  QuotaGroup,
  QuotaProviderId,
  QuotaSnapshot,
  QuotaWindow,
} from "../shared/usage.ts";
import { AgentBridge } from "./agent-bridge.ts";
import { buildAugmentedPath, resolveBinaryPath } from "./agent-config.ts";
import { CodexAppServerProcess } from "./codex-app-server.ts";
import { mt } from "./i18n/index.ts";

class AgyCliMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgyCliMissingError";
  }
}

class CodexCliMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CodexCliMissingError";
  }
}

class GrokCliMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GrokCliMissingError";
  }
}

class DeepSeekAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeepSeekAuthError";
  }
}

// agy usage --json 每次冷启动 language server 及已启用的 MCP 常需 20~30 秒，15 秒会把正常刷新强杀。
const QUOTA_TIMEOUT_MS = 60_000;
const CODEX_QUOTA_TIMEOUT_MS = 15_000;
const GROK_QUOTA_TIMEOUT_MS = 15_000;
const DEEPSEEK_QUOTA_TIMEOUT_MS = 10_000;
const DEEPSEEK_BALANCE_URL = "https://api.deepseek.com/user/balance";
const DEFAULT_POLL_MS = 5 * 60 * 1000;
const DEFAULT_STALE_MS = 60 * 1000;

const CODEX_AUTH_ERROR_RE =
  /unauthorized|not logged in|not authenticated|login required|authentication|sign in|\b401\b/i;
const GROK_AUTH_ERROR_RE =
  /unauthorized|not logged in|not authenticated|login required|authentication|sign in|\b401\b/i;

const PROVIDER_DISPLAY_NAMES: Record<QuotaProviderId, string> = {
  agy: "Antigravity",
  codex: "Codex",
  grok: "Grok Build",
  deepseek: "DeepSeek",
};

type RawUsageBucket = {
  id?: unknown;
  name?: unknown;
  window?: unknown;
  remaining_fraction?: unknown;
  reset_time?: unknown;
};

type RawUsageGroup = {
  name?: unknown;
  description?: unknown;
  buckets?: unknown;
};

type RawUsagePayload = {
  status?: unknown;
  error?: unknown;
  command?: {
    name?: unknown;
    data?: {
      groups?: unknown;
    };
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseResetTime(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value);
  // agy usage 在本周期未使用时返回 Unix 纪元 1970-01-01T00:00:00Z。
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms).toISOString();
}

function parseWindow(value: unknown, id: string): QuotaWindow | null {
  if (value === "5h" || value === "weekly") return value;
  if (id.includes("5h")) return "5h";
  if (id.includes("weekly")) return "weekly";
  return null;
}

/** 解析 `agy usage --json` 的标准输出为强类型分组列表。 */
export function parseAgyUsageJson(stdout: string): QuotaGroup[] {
  const trimmed = stdout.trim();
  if (!trimmed) throw new Error(mt("quota.emptyOutput"));
  const jsonStart = trimmed.indexOf("{");
  const parsed = JSON.parse(jsonStart > 0 ? trimmed.slice(jsonStart) : trimmed) as RawUsagePayload;
  if (parsed.status && parsed.status !== "SUCCESS") {
    throw new Error(
      typeof parsed.error === "string" && parsed.error
        ? parsed.error
        : mt("quota.badStatus", { status: String(parsed.status) }),
    );
  }
  const rawGroups = parsed.command?.data?.groups;
  if (!Array.isArray(rawGroups)) {
    throw new Error(mt("quota.missingGroups"));
  }

  const groups: QuotaGroup[] = [];
  for (const entry of rawGroups) {
    if (!entry || typeof entry !== "object") continue;
    const group = entry as RawUsageGroup;
    const name = typeof group.name === "string" ? group.name.trim() : "";
    if (!name) continue;
    const rawBuckets = Array.isArray(group.buckets) ? group.buckets : [];
    const buckets: QuotaBucket[] = [];
    for (const item of rawBuckets) {
      if (!item || typeof item !== "object") continue;
      const bucket = item as RawUsageBucket;
      const id = typeof bucket.id === "string" ? bucket.id : "";
      const window = parseWindow(bucket.window, id);
      if (!window) continue;
      const fraction =
        typeof bucket.remaining_fraction === "number" && Number.isFinite(bucket.remaining_fraction)
          ? Math.min(1, Math.max(0, bucket.remaining_fraction))
          : 0;
      buckets.push({
        id: id || `${name}-${window}`,
        name: typeof bucket.name === "string" ? bucket.name : window,
        window,
        windowDurationMins: window === "5h" ? 300 : 10080,
        remainingFraction: fraction,
        resetTime: parseResetTime(bucket.reset_time),
      });
    }
    // 固定按 5h 在前、weekly 在后排序，便于菜单栏阅读。
    buckets.sort((a, b) => (a.window === b.window ? 0 : a.window === "5h" ? -1 : 1));
    groups.push({
      name,
      description: typeof group.description === "string" ? group.description : undefined,
      buckets,
    });
  }
  return groups;
}

/** 把 Codex 上报的 `planType` 映射为简洁的展示标签（如 Free / Plus / Pro / Team）。 */
export function formatCodexPlanLabel(planType: unknown): string | undefined {
  if (typeof planType !== "string") return undefined;
  switch (planType.trim().toLowerCase()) {
    case "free":
      return "Free";
    case "go":
      return "Go";
    case "plus":
      return "Plus";
    case "pro":
      return "Pro";
    case "prolite":
      return "Pro Lite";
    case "promax":
      return "Pro Max";
    case "team":
      return "Team";
    case "business":
    case "self_serve_business_prolite":
    case "self_serve_business_usage_based":
      return "Business";
    case "enterprise":
    case "ent26":
    case "enterprise_cbp_automation":
    case "enterprise_cbp_usage_based":
      return "Enterprise";
    case "edu":
      return "Edu";
    case "edu_plus":
      return "Edu Plus";
    case "edu_pro":
      return "Edu Pro";
    case "sci":
      return "Science";
    case "sci_plus":
      return "Science Plus";
    default:
      return undefined;
  }
}

function classifyCodexWindow(
  durationMins: unknown,
  fallbackSlot: "primary" | "secondary",
): { window: QuotaWindow; windowDurationMins: number } {
  if (typeof durationMins === "number" && Number.isFinite(durationMins) && durationMins > 0) {
    const mins = Math.round(durationMins);
    if (mins === 300) return { window: "5h", windowDurationMins: 300 };
    if (mins === 10080) return { window: "weekly", windowDurationMins: 10080 };
    return { window: "custom", windowDurationMins: mins };
  }
  return fallbackSlot === "primary"
    ? { window: "5h", windowDurationMins: 300 }
    : { window: "weekly", windowDurationMins: 10080 };
}

function parseCodexWindowBucket(
  rawWindow: unknown,
  groupKey: string,
  slot: "primary" | "secondary",
): QuotaBucket | null {
  if (!isRecord(rawWindow)) return null;
  if (typeof rawWindow.usedPercent !== "number" || !Number.isFinite(rawWindow.usedPercent)) {
    return null;
  }
  const { window, windowDurationMins } = classifyCodexWindow(rawWindow.windowDurationMins, slot);
  const remainingFraction = Math.min(1, Math.max(0, (100 - rawWindow.usedPercent) / 100));
  const resetTime =
    typeof rawWindow.resetsAt === "number" &&
    Number.isFinite(rawWindow.resetsAt) &&
    rawWindow.resetsAt > 0
      ? new Date(rawWindow.resetsAt * 1000).toISOString()
      : null;

  return {
    id: `${groupKey}-${slot}-${windowDurationMins}m`,
    name: slot === "primary" ? "Primary Limit" : "Secondary Limit",
    window,
    windowDurationMins,
    remainingFraction,
    resetTime,
  };
}

/**
 * 解析 `codex app-server` 的 `account/rateLimits/read` 或 `account/rateLimits/updated` 载荷，
 * 转为统一的 `QuotaGroup[]` 与可读套餐名（`Free` / `Plus` / `Pro` 等）。
 */
export function parseCodexRateLimits(raw: unknown): {
  groups: QuotaGroup[];
  planLabel?: string;
} {
  if (!isRecord(raw)) return { groups: [] };

  const entries: Array<{ key: string; snapshot: Record<string, unknown> }> = [];
  if (isRecord(raw.rateLimitsByLimitId)) {
    for (const [key, value] of Object.entries(raw.rateLimitsByLimitId)) {
      if (isRecord(value)) {
        entries.push({ key, snapshot: value });
      }
    }
  }
  if (entries.length === 0 && isRecord(raw.rateLimits)) {
    const id =
      typeof raw.rateLimits.limitId === "string" && raw.rateLimits.limitId.trim()
        ? raw.rateLimits.limitId.trim()
        : "codex";
    entries.push({ key: id, snapshot: raw.rateLimits });
  }

  let planLabel: string | undefined;
  const groups: QuotaGroup[] = [];
  const seenKeys = new Set<string>();

  for (const { key, snapshot } of entries) {
    if (!planLabel) {
      planLabel = formatCodexPlanLabel(snapshot.planType);
    }
    const rawLimitId =
      typeof snapshot.limitId === "string" && snapshot.limitId.trim()
        ? snapshot.limitId.trim()
        : key;
    const dedupKey = rawLimitId.toLowerCase();
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const explicitName =
      typeof snapshot.limitName === "string" && snapshot.limitName.trim()
        ? snapshot.limitName.trim()
        : "";
    const groupName = explicitName || (dedupKey === "codex" ? "Codex" : rawLimitId);

    const buckets: QuotaBucket[] = [];
    const primary = parseCodexWindowBucket(snapshot.primary, dedupKey, "primary");
    const secondary = parseCodexWindowBucket(snapshot.secondary, dedupKey, "secondary");
    if (primary) buckets.push(primary);
    if (secondary) buckets.push(secondary);
    if (buckets.length === 0) continue;

    // 同一分组内按周期从短到长排列（5h -> 7d -> 30d）。
    buckets.sort((a, b) => (a.windowDurationMins ?? 0) - (b.windowDurationMins ?? 0));
    groups.push({ name: groupName, buckets });
  }

  return { groups, ...(planLabel ? { planLabel } : {}) };
}

function parseCentsToUsd(raw: unknown): number | undefined {
  let cents: number | undefined;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    cents = raw;
  } else if (isRecord(raw) && typeof raw.val === "number" && Number.isFinite(raw.val)) {
    cents = raw.val;
  }
  if (cents === undefined || cents <= 0) return undefined;
  return cents / 100;
}

function classifyGrokPeriod(
  periodTypeRaw: unknown,
  startRaw: unknown,
  endRaw: unknown,
): { window: QuotaWindow; windowDurationMins: number; isMonthly: boolean } {
  const periodType = typeof periodTypeRaw === "string" ? periodTypeRaw.trim().toUpperCase() : "";
  const startMs = typeof startRaw === "string" ? Date.parse(startRaw) : Number.NaN;
  const endMs = typeof endRaw === "string" ? Date.parse(endRaw) : Number.NaN;
  const spanMins =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.round((endMs - startMs) / 60_000)
      : undefined;

  if (periodType.includes("WEEK")) {
    return { window: "weekly", windowDurationMins: spanMins ?? 10080, isMonthly: false };
  }
  if (periodType.includes("MONTH")) {
    return { window: "custom", windowDurationMins: spanMins ?? 43200, isMonthly: true };
  }
  if (spanMins === 300) {
    return { window: "5h", windowDurationMins: 300, isMonthly: false };
  }
  if (spanMins === 10080) {
    return { window: "weekly", windowDurationMins: 10080, isMonthly: false };
  }
  if (spanMins && spanMins > 0) {
    return { window: "custom", windowDurationMins: spanMins, isMonthly: spanMins >= 25 * 1440 };
  }
  return { window: "weekly", windowDurationMins: 10080, isMonthly: false };
}

/**
 * 解析 Grok Build `_x.ai/billing` 返回的套餐与周期配额载荷，
 * 转为统一的 `QuotaGroup[]`、套餐名（如 `SuperGrok Lite`）与可选预付余额（美元）。
 */
export function parseGrokBilling(raw: unknown): {
  groups: QuotaGroup[];
  planLabel?: string;
  prepaidBalanceUsd?: number;
} {
  if (!isRecord(raw)) return { groups: [] };

  const tierRaw =
    typeof raw.subscription_tier === "string"
      ? raw.subscription_tier
      : typeof raw.subscriptionTier === "string"
        ? raw.subscriptionTier
        : "";
  const planLabel = tierRaw.trim() || undefined;
  const config = isRecord(raw.config) ? raw.config : raw;
  const prepaidBalanceUsd = parseCentsToUsd(config.prepaidBalance);

  const groups: QuotaGroup[] = [];
  if (typeof config.creditUsagePercent === "number" && Number.isFinite(config.creditUsagePercent)) {
    const remainingFraction = Math.min(1, Math.max(0, (100 - config.creditUsagePercent) / 100));
    const period = isRecord(config.currentPeriod) ? config.currentPeriod : undefined;
    const startRaw = period?.start ?? config.billingPeriodStart;
    const endRaw = period?.end ?? config.billingPeriodEnd;
    const resetTime = parseResetTime(endRaw);
    const { window, windowDurationMins, isMonthly } = classifyGrokPeriod(
      period?.type,
      startRaw,
      endRaw,
    );

    groups.push({
      name: "Grok",
      buckets: [
        {
          id: `grok-credit-${windowDurationMins}m`,
          name: isMonthly ? "Monthly Limit" : "Weekly Limit",
          window,
          windowDurationMins,
          remainingFraction,
          resetTime,
        },
      ],
    });
  }

  return {
    groups,
    ...(planLabel ? { planLabel } : {}),
    ...(prepaidBalanceUsd !== undefined ? { prepaidBalanceUsd } : {}),
  };
}

function parseDecimalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/**
 * 判断 DeepSeek 的 Base URL 是否指向官方接口（允许根路径或 `/v1`）。
 * 第三方中转站通常不实现 `/user/balance`，只在官方域名时启用余额监控。
 */
export function isOfficialDeepSeekBaseUrl(baseURL: string): boolean {
  try {
    const parsed = new URL(baseURL.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "api.deepseek.com") return false;
    if (parsed.port && parsed.port !== "443") return false;
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    return normalizedPath === "" || normalizedPath === "/v1";
  } catch {
    return false;
  }
}

/** 解析 DeepSeek 官方 `GET /user/balance` 返回的账户可用状态与各币种余额。 */
export function parseDeepSeekBalance(raw: unknown): {
  balances: QuotaBalanceItem[];
  balanceAvailable: boolean;
} {
  if (!isRecord(raw) || !Array.isArray(raw.balance_infos)) {
    throw new Error(mt("quota.deepseek.invalidPayload"));
  }

  const balances: QuotaBalanceItem[] = [];
  for (const item of raw.balance_infos) {
    if (!isRecord(item)) continue;
    const currency = typeof item.currency === "string" ? item.currency.trim().toUpperCase() : "";
    const totalBalance = parseDecimalNumber(item.total_balance);
    if (!currency || totalBalance === undefined) continue;
    const grantedBalance = parseDecimalNumber(item.granted_balance);
    const toppedUpBalance = parseDecimalNumber(item.topped_up_balance);
    balances.push({
      currency,
      totalBalance,
      ...(grantedBalance !== undefined ? { grantedBalance } : {}),
      ...(toppedUpBalance !== undefined ? { toppedUpBalance } : {}),
    });
  }

  const balanceAvailable =
    typeof raw.is_available === "boolean"
      ? raw.is_available
      : balances.some((item) => item.totalBalance > 0);

  return { balances, balanceAvailable };
}

function extractRpcErrorDetail(error: unknown): string {
  if (error instanceof AgentRpcError) {
    if (typeof error.data === "string" && error.data.trim()) {
      return error.data.trim();
    }
    if (
      isRecord(error.data) &&
      typeof error.data.message === "string" &&
      error.data.message.trim()
    ) {
      return error.data.message.trim();
    }
  }
  return error instanceof Error ? error.message : String(error);
}

/** 从 `agy usage --json` 失败的进程结果里提取一句人话，超时和常规报错分开提示。 */
export function formatQuotaExecError(
  error: Pick<ExecFileException, "killed" | "signal" | "message">,
  stdout: string,
  stderr: string,
): string {
  if (error.killed) {
    return mt("quota.timeout");
  }

  let detail = stderr.trim();
  if (!detail) {
    const trimmedOut = stdout.trim();
    if (trimmedOut) {
      const jsonStart = trimmedOut.indexOf("{");
      if (jsonStart !== -1) {
        try {
          const parsed = JSON.parse(trimmedOut.slice(jsonStart)) as RawUsagePayload;
          if (typeof parsed.error === "string" && parsed.error.trim()) {
            detail = parsed.error.trim();
          }
        } catch {
          // stdout 不是合法 JSON，按纯文本处理。
        }
      }
      if (!detail) {
        detail = trimmedOut;
      }
    }
  }
  if (!detail) {
    detail = error.message.trim();
  }

  const firstLine =
    detail
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? mt("quota.unknownError");
  return mt("quota.execFailed", { detail: firstLine });
}

function hasCrossedResetTime(
  groups: readonly QuotaGroup[],
  fetchedAt: number,
  nowMs: number,
): boolean {
  for (const group of groups) {
    for (const bucket of group.buckets) {
      if (!bucket.resetTime) continue;
      const resetMs = Date.parse(bucket.resetTime);
      if (Number.isFinite(resetMs) && fetchedAt <= resetMs && resetMs <= nowMs) {
        return true;
      }
    }
  }
  return false;
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { name?: unknown; code?: unknown };
  return record.name === "AbortError" || record.code === "ABORT_ERR";
}

function cloneGroups(groups: readonly QuotaGroup[]): QuotaGroup[] {
  return groups.map((g) => ({
    ...g,
    buckets: g.buckets.map((b) => ({ ...b })),
  }));
}

function makeEmptyProviderSnapshot(providerId: QuotaProviderId): ProviderQuotaSnapshot {
  return {
    providerId,
    name: PROVIDER_DISPLAY_NAMES[providerId],
    groups: [],
    fetchedAt: 0,
    syncing: false,
  };
}

export type UsageQuotaOptions = {
  /** 测试用：替换实际执行 `agy usage --json` 的函数。 */
  execQuota?: () => Promise<string>;
  /** 测试用：替换实际查询 Codex 配额的函数。 */
  execCodexQuota?: () => Promise<unknown>;
  /** 测试用：替换实际查询 Grok Build 配额的函数。 */
  execGrokQuota?: () => Promise<unknown>;
  /** 测试用：替换实际查询 DeepSeek 余额的函数。 */
  execDeepSeekBalance?: () => Promise<unknown>;
  /** 可选：优先复用运行中的内置 Codex 桥接查询配额，未运行时返回 undefined。 */
  readCodexRateLimits?: () => Promise<unknown | undefined>;
  /** 可选：优先复用运行中的 Grok Build ACP 长连接查询配额，未运行时返回 undefined。 */
  readGrokBilling?: (signal?: AbortSignal) => Promise<unknown | undefined>;
  /** 可选：读取「设置 → AI」里保存的官方 DeepSeek 凭据，未配置或非官方地址时返回 undefined。 */
  getDeepSeekCredentials?: () => Promise<{ baseURL: string; apiKey: string } | undefined>;
  /** 可选：自定义 `agy` 可执行路径（若用户在 ACP 配置里改过）。 */
  getCommand?: () => Promise<string>;
  /** 可选：自定义 `codex` 可执行路径（若用户在 ACP 配置里改过）。 */
  getCodexCommand?: () => Promise<string>;
  /** 可选：自定义 `grok` 可执行路径（若用户在 ACP 配置里改过）。 */
  getGrokCommand?: () => Promise<string>;
  /** 可选：返回当前需要展示配额的 Agent 列表（默认 `["agy"]`）。 */
  getEnabledProviders?: () => Promise<QuotaProviderId[]>;
  /** 可选：上次从 Antigravity 会话自动识别并缓存的套餐标签（如 Ultra / Pro）。 */
  initialAgyPlanLabel?: string;
  /** 可选：当尚未识别或本次运行尚未校对 Antigravity 套餐标签时，主动向 `agy acp` 探测一次。 */
  probeAgyPlanLabel?: () => Promise<string | undefined>;
  now?: () => number;
  pollIntervalMs?: number;
  staleMs?: number;
  /** 单次拉取 Antigravity 配额的超时毫秒数（默认 60 秒）。 */
  timeoutMs?: number;
  /** 单次拉取 Codex 配额的超时毫秒数（默认 15 秒）。 */
  codexTimeoutMs?: number;
  /** 单次拉取 Grok Build 配额的超时毫秒数（默认 15 秒）。 */
  grokTimeoutMs?: number;
  /** 单次拉取 DeepSeek 余额的超时毫秒数（默认 10 秒）。 */
  deepseekTimeoutMs?: number;
};

export class UsageQuotaService {
  readonly #options: UsageQuotaOptions;
  readonly #now: () => number;
  readonly #listeners = new Set<(snapshot: QuotaSnapshot) => void>();
  readonly #providerSnapshots = new Map<QuotaProviderId, ProviderQuotaSnapshot>();
  #activeProviders: QuotaProviderId[] = ["agy"];
  #agyPlanLabel: string | undefined;
  #agyPlanVerified = false;
  #agyPlanProbeInFlight: Promise<void> | undefined;
  #inFlight: Promise<QuotaSnapshot> | undefined;
  #pollTimer: NodeJS.Timeout | undefined;
  #activeAbort: AbortController | undefined;

  constructor(options: UsageQuotaOptions = {}) {
    this.#options = options;
    this.#now = options.now ?? (() => Date.now());
    this.#agyPlanLabel = options.initialAgyPlanLabel?.trim() || undefined;
    this.#providerSnapshots.set("agy", {
      ...makeEmptyProviderSnapshot("agy"),
      ...(this.#agyPlanLabel ? { planLabel: this.#agyPlanLabel } : {}),
    });
  }

  snapshot(): QuotaSnapshot {
    const providers = this.#activeProviders.map((id) => {
      const entry = this.#providerSnapshots.get(id) ?? makeEmptyProviderSnapshot(id);
      const planLabel = id === "agy" ? (entry.planLabel ?? this.#agyPlanLabel) : entry.planLabel;
      return {
        ...entry,
        ...(planLabel ? { planLabel } : {}),
        ...(entry.balances ? { balances: entry.balances.map((item) => ({ ...item })) } : {}),
        groups: cloneGroups(entry.groups),
      };
    });

    const primary =
      providers.find((item) => item.providerId === "agy") ??
      providers[0] ??
      makeEmptyProviderSnapshot("agy");
    const fetchedAt = providers.reduce((max, item) => Math.max(max, item.fetchedAt), 0);
    const syncing = providers.some((item) => item.syncing);

    return {
      groups: cloneGroups(primary.groups),
      ...(primary.planLabel ? { planLabel: primary.planLabel } : {}),
      fetchedAt,
      syncing,
      ...(primary.error ? { error: primary.error } : {}),
      ...(primary.unavailableReason ? { unavailableReason: primary.unavailableReason } : {}),
      providers,
    };
  }

  subscribe(listener: (snapshot: QuotaSnapshot) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  startPolling(): void {
    if (this.#pollTimer) return;
    const interval = this.#options.pollIntervalMs ?? DEFAULT_POLL_MS;
    this.#pollTimer = setInterval(() => {
      void this.refresh();
    }, interval);
    this.#pollTimer.unref?.();
    if (this.snapshot().fetchedAt === 0) {
      void this.refresh();
    }
  }

  stopPolling(): void {
    if (this.#pollTimer) {
      clearInterval(this.#pollTimer);
      this.#pollTimer = undefined;
    }
    this.#activeAbort?.abort();
    this.#activeAbort = undefined;
  }

  /** 接收从 Antigravity 会话自动识别出的套餐标签，立即同步给菜单栏。 */
  updateAgyPlanLabel(planLabel: string): void {
    const trimmed = planLabel.trim();
    if (!trimmed) return;
    this.#agyPlanVerified = true;
    if (trimmed === this.#agyPlanLabel) return;
    this.#agyPlanLabel = trimmed;
    const existing = this.#providerSnapshots.get("agy");
    if (existing) {
      this.#providerSnapshots.set("agy", {
        ...existing,
        planLabel: trimmed,
      });
    }
    this.#emit();
  }

  #triggerAgyPlanProbe(): void {
    const probe = this.#options.probeAgyPlanLabel;
    if (!probe || this.#agyPlanProbeInFlight) return;
    if (this.#agyPlanVerified && this.#agyPlanLabel) return;
    this.#agyPlanProbeInFlight = (async () => {
      try {
        const label = await probe();
        if (label?.trim()) {
          this.updateAgyPlanLabel(label);
        }
      } catch {
        // 探测失败静默忽略，不影响配额数值显示；后续打开会话或下次刷新仍会自动补全。
      } finally {
        this.#agyPlanProbeInFlight = undefined;
      }
    })();
  }

  /** 接收运行中的 Codex App-Server 实时推送的 `account/rateLimits/updated`，即时更新菜单栏。 */
  updateCodexRateLimits(raw: unknown): void {
    const parsed = parseCodexRateLimits(raw);
    if (parsed.groups.length === 0) return;
    const existing = this.#providerSnapshots.get("codex") ?? makeEmptyProviderSnapshot("codex");
    this.#providerSnapshots.set("codex", {
      ...existing,
      groups: parsed.groups,
      planLabel: parsed.planLabel ?? existing.planLabel,
      fetchedAt: this.#now(),
      syncing: false,
      error: undefined,
      unavailableReason: undefined,
    });
    if (!this.#activeProviders.includes("codex")) {
      this.#activeProviders = [...this.#activeProviders, "codex"];
    }
    this.#emit();
  }

  #areCurrentProvidersFresh(now: number, staleMs: number): boolean {
    return this.#activeProviders.every((id) => {
      const item = this.#providerSnapshots.get(id);
      return Boolean(
        item &&
          item.fetchedAt > 0 &&
          !item.error &&
          !item.unavailableReason &&
          now - item.fetchedAt < staleMs &&
          !hasCrossedResetTime(item.groups, item.fetchedAt, now),
      );
    });
  }

  /** 若任意已启用配额源过期、上次失败或跨过重置点则触发刷新，否则直接返回当前快照。 */
  refreshIfStale(): Promise<QuotaSnapshot> {
    const staleMs = this.#options.staleMs ?? DEFAULT_STALE_MS;
    const now = this.#now();

    if (!this.#areCurrentProvidersFresh(now, staleMs)) {
      return this.refresh();
    }
    if (!this.#options.getEnabledProviders) {
      return Promise.resolve(this.snapshot());
    }

    return (async () => {
      const enabled = await this.#resolveEnabledProviders();
      const sameSet =
        enabled.length === this.#activeProviders.length &&
        enabled.every((id, idx) => this.#activeProviders[idx] === id);
      if (!sameSet) {
        return this.refresh();
      }
      return this.snapshot();
    })();
  }

  /** 立即执行一次多源配额拉取。并发调用共用同一次请求，各源先到先渲染。 */
  refresh(): Promise<QuotaSnapshot> {
    if (this.#inFlight) return this.#inFlight;

    // 同步先标记当前已知配额源为 syncing，确保紧随其后的 snapshot() 立即拿到同步态。
    for (const id of this.#activeProviders) {
      const current = this.#providerSnapshots.get(id) ?? makeEmptyProviderSnapshot(id);
      this.#providerSnapshots.set(id, { ...current, syncing: true, error: undefined });
    }
    this.#emit();

    const run = (async (): Promise<QuotaSnapshot> => {
      const enabled = this.#options.getEnabledProviders
        ? await this.#resolveEnabledProviders()
        : this.#activeProviders;
      const changed =
        enabled.length !== this.#activeProviders.length ||
        enabled.some((id, idx) => this.#activeProviders[idx] !== id);
      this.#activeProviders = enabled;

      if (changed) {
        const enabledSet = new Set(enabled);
        for (const cachedId of Array.from(this.#providerSnapshots.keys())) {
          if (!enabledSet.has(cachedId)) {
            this.#providerSnapshots.delete(cachedId);
          }
        }
        for (const id of enabled) {
          const current = this.#providerSnapshots.get(id) ?? makeEmptyProviderSnapshot(id);
          this.#providerSnapshots.set(id, { ...current, syncing: true, error: undefined });
        }
        this.#emit();
      }

      const controller = new AbortController();
      this.#activeAbort = controller;

      try {
        await Promise.allSettled(
          enabled.map((providerId) => this.#refreshSingleProvider(providerId, controller.signal)),
        );
      } finally {
        if (this.#activeAbort === controller) {
          this.#activeAbort = undefined;
        }
        this.#inFlight = undefined;
        this.#emit();
      }
      return this.snapshot();
    })();

    this.#inFlight = run;
    return run;
  }

  async #resolveEnabledProviders(): Promise<QuotaProviderId[]> {
    if (!this.#options.getEnabledProviders) {
      return ["agy"];
    }
    try {
      const raw = await this.#options.getEnabledProviders();
      const filtered: QuotaProviderId[] = [];
      for (const id of raw) {
        if (
          (id === "agy" || id === "codex" || id === "grok" || id === "deepseek") &&
          !filtered.includes(id)
        ) {
          filtered.push(id);
        }
      }
      return filtered.length > 0 ? filtered : ["agy"];
    } catch {
      return ["agy"];
    }
  }

  async #refreshSingleProvider(providerId: QuotaProviderId, signal: AbortSignal): Promise<void> {
    const prev = this.#providerSnapshots.get(providerId) ?? makeEmptyProviderSnapshot(providerId);
    try {
      if (providerId === "agy") {
        // 与配额拉取并行在后台自动探测/校对一次 Antigravity 套餐标签，不阻塞配额展示。
        this.#triggerAgyPlanProbe();
        const stdout = this.#options.execQuota
          ? await this.#options.execQuota()
          : await this.#execAgyUsage(signal);
        const groups = parseAgyUsageJson(stdout);
        this.#providerSnapshots.set("agy", {
          providerId: "agy",
          name: PROVIDER_DISPLAY_NAMES.agy,
          groups,
          ...(this.#agyPlanLabel ? { planLabel: this.#agyPlanLabel } : {}),
          fetchedAt: this.#now(),
          syncing: false,
        });
      } else if (providerId === "codex") {
        const raw = this.#options.execCodexQuota
          ? await this.#options.execCodexQuota()
          : await this.#fetchCodexRateLimits(signal);
        const parsed = parseCodexRateLimits(raw);
        this.#providerSnapshots.set("codex", {
          providerId: "codex",
          name: PROVIDER_DISPLAY_NAMES.codex,
          groups: parsed.groups,
          ...(parsed.planLabel ? { planLabel: parsed.planLabel } : {}),
          fetchedAt: this.#now(),
          syncing: false,
        });
      } else if (providerId === "grok") {
        const raw = this.#options.execGrokQuota
          ? await this.#options.execGrokQuota()
          : await this.#fetchGrokBilling(signal);
        const parsed = parseGrokBilling(raw);
        this.#providerSnapshots.set("grok", {
          providerId: "grok",
          name: PROVIDER_DISPLAY_NAMES.grok,
          groups: parsed.groups,
          ...(parsed.planLabel ? { planLabel: parsed.planLabel } : {}),
          ...(parsed.prepaidBalanceUsd !== undefined
            ? { prepaidBalanceUsd: parsed.prepaidBalanceUsd }
            : {}),
          fetchedAt: this.#now(),
          syncing: false,
        });
      } else {
        const raw = this.#options.execDeepSeekBalance
          ? await this.#options.execDeepSeekBalance()
          : await this.#fetchDeepSeekBalance(signal);
        const parsed = parseDeepSeekBalance(raw);
        this.#providerSnapshots.set("deepseek", {
          providerId: "deepseek",
          name: PROVIDER_DISPLAY_NAMES.deepseek,
          groups: [],
          balances: parsed.balances,
          balanceAvailable: parsed.balanceAvailable,
          fetchedAt: this.#now(),
          syncing: false,
        });
      }
    } catch (error) {
      if (isAbortError(error) || signal.aborted) {
        this.#providerSnapshots.set(providerId, {
          ...prev,
          syncing: false,
        });
      } else if (providerId === "agy") {
        const message = error instanceof Error ? error.message : String(error);
        const unavailable =
          error instanceof AgyCliMissingError ||
          message.includes("未找到 agy") ||
          message.includes("agy CLI not found");
        this.#providerSnapshots.set("agy", {
          ...prev,
          syncing: false,
          error: unavailable ? undefined : message,
          unavailableReason: unavailable ? message : undefined,
        });
      } else if (providerId === "codex") {
        const rawMessage = error instanceof Error ? error.message : String(error);
        const unavailable =
          error instanceof CodexCliMissingError ||
          rawMessage.includes("未找到 codex") ||
          rawMessage.includes("codex CLI not found");
        const formatted = unavailable
          ? rawMessage
          : CODEX_AUTH_ERROR_RE.test(rawMessage)
            ? mt("quota.codex.authRequired")
            : rawMessage.includes("超时") || rawMessage.toLowerCase().includes("timed out")
              ? mt("quota.codex.timeout")
              : mt("quota.codex.execFailed", { detail: rawMessage });
        this.#providerSnapshots.set("codex", {
          ...prev,
          syncing: false,
          error: unavailable ? undefined : formatted,
          unavailableReason: unavailable ? formatted : undefined,
        });
      } else if (providerId === "grok") {
        const rawMessage = extractRpcErrorDetail(error);
        const unavailable =
          error instanceof GrokCliMissingError ||
          rawMessage.includes("未找到 grok") ||
          rawMessage.includes("grok CLI not found");
        const isTimeout =
          (error instanceof Error && error.name === "TimeoutError") ||
          rawMessage.includes("超时") ||
          rawMessage.toLowerCase().includes("timed out");
        const formatted = unavailable
          ? rawMessage
          : GROK_AUTH_ERROR_RE.test(rawMessage)
            ? mt("quota.grok.authRequired")
            : isTimeout
              ? mt("quota.grok.timeout")
              : mt("quota.grok.execFailed", { detail: rawMessage });
        this.#providerSnapshots.set("grok", {
          ...prev,
          syncing: false,
          error: unavailable ? undefined : formatted,
          unavailableReason: unavailable ? formatted : undefined,
        });
      } else {
        const rawMessage = error instanceof Error ? error.message : String(error);
        const isTimeout =
          (error instanceof Error && error.name === "TimeoutError") ||
          rawMessage.includes("超时") ||
          rawMessage.toLowerCase().includes("timed out");
        const formatted =
          error instanceof DeepSeekAuthError
            ? error.message
            : isTimeout
              ? mt("quota.deepseek.timeout")
              : mt("quota.deepseek.execFailed", { detail: rawMessage });
        this.#providerSnapshots.set("deepseek", {
          ...prev,
          syncing: false,
          error: formatted,
          unavailableReason: undefined,
        });
      }
    } finally {
      this.#emit();
    }
  }

  async #execAgyUsage(signal: AbortSignal): Promise<string> {
    const cmd = (await this.#options.getCommand?.())?.trim() || "agy";
    const bin = await resolveBinaryPath(cmd);
    if (!bin) {
      throw new AgyCliMissingError(mt("quota.cliMissing"));
    }
    return new Promise<string>((resolve, reject) => {
      execFile(
        bin,
        ["usage", "--json"],
        {
          timeout: this.#options.timeoutMs ?? QUOTA_TIMEOUT_MS,
          signal,
          cwd: tmpdir(),
          maxBuffer: 2 * 1024 * 1024,
          env: {
            ...process.env,
            PATH: buildAugmentedPath(process.env.PATH),
          },
        },
        (error, stdout, stderr) => {
          if (error) {
            if (signal.aborted) {
              reject(error);
              return;
            }
            reject(new Error(formatQuotaExecError(error, stdout, stderr)));
            return;
          }
          resolve(stdout);
        },
      );
    });
  }

  async #fetchCodexRateLimits(signal: AbortSignal): Promise<unknown> {
    // 优先复用正在运行的内置 CodexAcpBridge，省掉冷启动开销。
    if (this.#options.readCodexRateLimits) {
      try {
        const live = await this.#options.readCodexRateLimits();
        if (live !== undefined) return live;
      } catch {
        // 若长连接读取失败，下面按需临时拉起一次兜底。
      }
    }

    if (signal.aborted) {
      const abortErr = new Error("Aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    const cmd = (await this.#options.getCodexCommand?.())?.trim() || "codex";
    const bin = await resolveBinaryPath(cmd);
    if (!bin) {
      throw new CodexCliMissingError(mt("quota.codex.cliMissing"));
    }

    const timeoutMs = this.#options.codexTimeoutMs ?? CODEX_QUOTA_TIMEOUT_MS;
    const proc = await CodexAppServerProcess.spawn({
      bin,
      args: ["app-server", "--stdio"],
      cwd: tmpdir(),
      env: {
        ...process.env,
        PATH: buildAugmentedPath(process.env.PATH),
      },
    });

    const onAbort = () => {
      void proc.stop("配额刷新已取消", 500).catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });

    try {
      await proc.request(
        "initialize",
        {
          clientInfo: { name: "sololab", title: "SoloLab", version: "0.0.0" },
          capabilities: { experimentalApi: true },
        },
        { timeoutMs },
      );
      await proc.notify("initialized");
      return await proc.request("account/rateLimits/read", {}, { timeoutMs });
    } finally {
      signal.removeEventListener("abort", onAbort);
      await proc.stop("Codex 配额查询完成", 500).catch(() => {});
    }
  }

  async #fetchGrokBilling(signal: AbortSignal): Promise<unknown> {
    // 优先复用正在运行的 Grok Build ACP 长连接，省掉子进程冷启动。
    if (this.#options.readGrokBilling) {
      try {
        const live = await this.#options.readGrokBilling(signal);
        if (live !== undefined) return live;
      } catch (error) {
        if (signal.aborted || error instanceof AgentRpcError) {
          throw error;
        }
        // 长连接临时异常时，下面按需拉起一次性进程兜底。
      }
    }

    if (signal.aborted) {
      const abortErr = new Error("Aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    const cmd = (await this.#options.getGrokCommand?.())?.trim() || "grok";
    const bin = await resolveBinaryPath(cmd);
    if (!bin) {
      throw new GrokCliMissingError(mt("quota.grok.cliMissing"));
    }

    const timeoutMs = this.#options.grokTimeoutMs ?? GROK_QUOTA_TIMEOUT_MS;
    const messageListeners = new Set<(line: string) => void>();
    const closeListeners = new Set<(reason: string) => void>();
    const bridge = new AgentBridge({
      onMessage: (line) => {
        for (const listener of messageListeners) listener(line);
      },
      onClose: (reason) => {
        for (const listener of closeListeners) listener(reason);
      },
    });
    const transport: LineTransport = {
      send: (line) => {
        void bridge.send(line).catch(() => {});
      },
      onMessage: (listener) => {
        messageListeners.add(listener);
        return () => messageListeners.delete(listener);
      },
      onClose: (listener) => {
        closeListeners.add(listener);
        return () => closeListeners.delete(listener);
      },
      close: () => {
        void bridge.stop("Grok Build 配额查询完成").catch(() => {});
      },
    };
    const client = AcpClient.fromLineTransport(transport, { name: "sololab-quota" });

    const onAbort = () => {
      client.close("配额刷新已取消");
      void bridge.stop("配额刷新已取消").catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });

    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const reqSignal = AbortSignal.any([signal, timeoutSignal]);

    try {
      await bridge.start(async () => ({
        bin,
        args: ["agent", "stdio"],
        cwd: tmpdir(),
        env: {
          ...process.env,
          PATH: buildAugmentedPath(process.env.PATH),
        },
      }));
      await client.initialize(
        { clientCapabilities: {} },
        { cancellationSignal: reqSignal, stopWaitingOnCancel: true },
      );
      return await client.request(
        "_x.ai/billing",
        {},
        { cancellationSignal: reqSignal, stopWaitingOnCancel: true },
      );
    } catch (error) {
      if (!signal.aborted && timeoutSignal.aborted) {
        throw new Error("Timed out fetching Grok Build billing");
      }
      throw error;
    } finally {
      signal.removeEventListener("abort", onAbort);
      client.close("Grok Build 配额查询完成");
      await bridge.stop("Grok Build 配额查询完成").catch(() => {});
    }
  }

  async #fetchDeepSeekBalance(signal: AbortSignal): Promise<unknown> {
    const creds = await this.#options.getDeepSeekCredentials?.();
    if (!creds?.apiKey.trim() || !isOfficialDeepSeekBaseUrl(creds.baseURL)) {
      throw new DeepSeekAuthError(mt("quota.deepseek.authFailed"));
    }

    const timeoutMs = this.#options.deepseekTimeoutMs ?? DEEPSEEK_QUOTA_TIMEOUT_MS;
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const reqSignal = AbortSignal.any([signal, timeoutSignal]);

    let response: Response;
    try {
      response = await fetch(DEEPSEEK_BALANCE_URL, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${creds.apiKey}`,
        },
        signal: reqSignal,
      });
    } catch (error) {
      if (!signal.aborted && timeoutSignal.aborted) {
        throw new Error("Timed out fetching DeepSeek balance");
      }
      throw error;
    }

    if (response.status === 401 || response.status === 403) {
      throw new DeepSeekAuthError(mt("quota.deepseek.authFailed"));
    }

    const text = await response.text().catch(() => "");
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      if (text.trim()) {
        try {
          const parsed = JSON.parse(text) as unknown;
          if (isRecord(parsed)) {
            if (
              isRecord(parsed.error) &&
              typeof parsed.error.message === "string" &&
              parsed.error.message.trim()
            ) {
              detail = parsed.error.message.trim();
            } else if (typeof parsed.message === "string" && parsed.message.trim()) {
              detail = parsed.message.trim();
            }
          }
        } catch {
          // 非 JSON 错误体直接回退到 HTTP 状态码。
        }
      }
      throw new Error(detail);
    }

    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error(mt("quota.deepseek.invalidPayload"));
    }
  }

  #emit(): void {
    const snap = this.snapshot();
    for (const listener of this.#listeners) {
      try {
        listener(snap);
      } catch (error) {
        console.error("配额状态监听器出错：", error);
      }
    }
  }
}
