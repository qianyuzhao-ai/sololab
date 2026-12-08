/**
 * Antigravity 官方配额查询服务。
 *
 * 通过本机官方 `agy usage --json` 子命令拉取 5 小时 / 本周剩余配额与重置时间。
 * - 不触碰任何 OAuth token 或非公开本地接口；
 * - 并发刷新自动合并（single-flight）；
 * - 支持定时后台低频刷新与按需手动刷新。
 */
import { type ExecFileException, execFile } from "node:child_process";
import { tmpdir } from "node:os";
import type { QuotaBucket, QuotaGroup, QuotaSnapshot, QuotaWindow } from "../shared/usage.ts";
import { buildAugmentedPath, resolveBinaryPath } from "./agent-config.ts";
import { mt } from "./i18n/index.ts";

class AgyCliMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgyCliMissingError";
  }
}

// agy usage --json 每次冷启动 language server 及已启用的 MCP 常需 20~30 秒，15 秒会把正常刷新强杀。
const QUOTA_TIMEOUT_MS = 60_000;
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

export type UsageQuotaOptions = {
  /** 测试用：替换实际执行 `agy usage --json` 的函数。 */
  execQuota?: () => Promise<string>;
  /** 可选：自定义 `agy` 可执行路径（若用户在 ACP 配置里改过）。 */
  getCommand?: () => Promise<string>;
  now?: () => number;
  pollIntervalMs?: number;
  staleMs?: number;
  /** 单次拉取配额的超时毫秒数（默认 60 秒）。 */
  timeoutMs?: number;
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
  #activeAbort: AbortController | undefined;

  constructor(options: UsageQuotaOptions = {}) {
    this.#options = options;
    this.#now = options.now ?? (() => Date.now());
  }

  snapshot(): QuotaSnapshot {
    return {
      ...this.#snapshot,
      groups: this.#snapshot.groups.map((g) => ({
        ...g,
        buckets: g.buckets.map((b) => ({ ...b })),
      })),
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
    if (this.#snapshot.fetchedAt === 0) {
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

  /** 若缓存已过期、上次失败或跨过重置点则触发刷新，否则直接返回当前快照。 */
  refreshIfStale(): Promise<QuotaSnapshot> {
    const staleMs = this.#options.staleMs ?? DEFAULT_STALE_MS;
    const now = this.#now();
    if (
      this.#snapshot.fetchedAt > 0 &&
      !this.#snapshot.error &&
      now - this.#snapshot.fetchedAt < staleMs &&
      !hasCrossedResetTime(this.#snapshot.groups, this.#snapshot.fetchedAt, now)
    ) {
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
        if (isAbortError(error)) {
          this.#snapshot = {
            ...this.#snapshot,
            syncing: false,
          };
        } else {
          const message = error instanceof Error ? error.message : String(error);
          const unavailable =
            error instanceof AgyCliMissingError ||
            message.includes("未找到 agy") ||
            message.includes("agy CLI not found");
          this.#snapshot = {
            ...this.#snapshot,
            syncing: false,
            error: unavailable ? undefined : message,
            unavailableReason: unavailable ? message : undefined,
          };
        }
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
      throw new AgyCliMissingError(mt("quota.cliMissing"));
    }
    const controller = new AbortController();
    this.#activeAbort = controller;
    return new Promise<string>((resolve, reject) => {
      execFile(
        bin,
        ["usage", "--json"],
        {
          timeout: this.#options.timeoutMs ?? QUOTA_TIMEOUT_MS,
          signal: controller.signal,
          cwd: tmpdir(),
          maxBuffer: 2 * 1024 * 1024,
          env: {
            ...process.env,
            PATH: buildAugmentedPath(process.env.PATH),
          },
        },
        (error, stdout, stderr) => {
          if (this.#activeAbort === controller) {
            this.#activeAbort = undefined;
          }
          if (error) {
            if (controller.signal.aborted) {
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
