/**
 * Antigravity 官方配额查询服务。
 *
 * 通过本机官方 `agy usage --json` 子命令拉取 5 小时 / 本周剩余配额与重置时间。
 * - 不触碰任何 OAuth token 或非公开本地接口；
 * - 并发刷新自动合并（single-flight）；
 * - 支持定时后台低频刷新与按需手动刷新。
 */
import { execFile } from "node:child_process";
import type { QuotaBucket, QuotaGroup, QuotaSnapshot, QuotaWindow } from "../shared/usage.ts";
import { buildAugmentedPath, resolveBinaryPath } from "./agent-config.ts";

const QUOTA_TIMEOUT_MS = 15_000;
const DEFAULT_POLL_MS = 5 * 60 * 1000;
const DEFAULT_STALE_MS = 60 * 1000;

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
  if (!trimmed) throw new Error("agy usage 没有返回内容");
  const jsonStart = trimmed.indexOf("{");
  const parsed = JSON.parse(jsonStart > 0 ? trimmed.slice(jsonStart) : trimmed) as RawUsagePayload;
  if (parsed.status && parsed.status !== "SUCCESS") {
    throw new Error(
      typeof parsed.error === "string" && parsed.error
        ? parsed.error
        : `agy usage 返回异常状态：${String(parsed.status)}`,
    );
  }
  const rawGroups = parsed.command?.data?.groups;
  if (!Array.isArray(rawGroups)) {
    throw new Error("agy usage 输出缺少配额分组数据");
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

export type UsageQuotaOptions = {
  /** 测试用：替换实际执行 `agy usage --json` 的函数。 */
  execQuota?: () => Promise<string>;
  /** 可选：自定义 `agy` 可执行路径（若用户在 ACP 配置里改过）。 */
  getCommand?: () => Promise<string>;
  now?: () => number;
  pollIntervalMs?: number;
  staleMs?: number;
};

export class UsageQuotaService {
  readonly #options: UsageQuotaOptions;
  readonly #now: () => number;
  readonly #listeners = new Set<(snapshot: QuotaSnapshot) => void>();
  #snapshot: QuotaSnapshot = {
    groups: [],
    fetchedAt: 0,
    syncing: false,
  };
  #inFlight: Promise<QuotaSnapshot> | undefined;
  #pollTimer: NodeJS.Timeout | undefined;

  constructor(options: UsageQuotaOptions = {}) {
    this.#options = options;
    this.#now = options.now ?? (() => Date.now());
  }

  snapshot(): QuotaSnapshot {
    return { ...this.#snapshot, groups: this.#snapshot.groups.map((g) => ({ ...g })) };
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
    if (this.#snapshot.fetchedAt === 0) {
      void this.refresh();
    }
  }

  stopPolling(): void {
    if (!this.#pollTimer) return;
    clearInterval(this.#pollTimer);
    this.#pollTimer = undefined;
  }

  /** 若缓存已过期则触发刷新，否则直接返回当前快照。 */
  refreshIfStale(): Promise<QuotaSnapshot> {
    const staleMs = this.#options.staleMs ?? DEFAULT_STALE_MS;
    if (this.#snapshot.fetchedAt > 0 && this.#now() - this.#snapshot.fetchedAt < staleMs) {
      return Promise.resolve(this.snapshot());
    }
    return this.refresh();
  }

  /** 立即执行一次配额拉取。并发调用共用同一次请求。 */
  refresh(): Promise<QuotaSnapshot> {
    if (this.#inFlight) return this.#inFlight;
    this.#snapshot = { ...this.#snapshot, syncing: true, error: undefined };
    this.#emit();

    const run = (async (): Promise<QuotaSnapshot> => {
      try {
        const stdout = this.#options.execQuota
          ? await this.#options.execQuota()
          : await this.#execAgyUsage();
        const groups = parseAgyUsageJson(stdout);
        this.#snapshot = {
          groups,
          fetchedAt: this.#now(),
          syncing: false,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const unavailable = message.includes("未找到 agy");
        this.#snapshot = {
          ...this.#snapshot,
          syncing: false,
          error: unavailable ? undefined : message,
          unavailableReason: unavailable ? message : undefined,
        };
      } finally {
        this.#inFlight = undefined;
        this.#emit();
      }
      return this.snapshot();
    })();

    this.#inFlight = run;
    return run;
  }

  async #execAgyUsage(): Promise<string> {
    const cmd = (await this.#options.getCommand?.())?.trim() || "agy";
    const bin = await resolveBinaryPath(cmd);
    if (!bin) {
      throw new Error("未找到 agy CLI，请先安装并登录 Antigravity CLI");
    }
    return new Promise<string>((resolve, reject) => {
      execFile(
        bin,
        ["usage", "--json"],
        {
          timeout: QUOTA_TIMEOUT_MS,
          maxBuffer: 2 * 1024 * 1024,
          env: {
            ...process.env,
            PATH: buildAugmentedPath(process.env.PATH),
          },
        },
        (error, stdout, stderr) => {
          if (error) {
            const detail = stderr.trim() || error.message;
            reject(new Error(`获取 Antigravity 配额失败：${detail}`));
            return;
          }
          resolve(stdout);
        },
      );
    });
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
