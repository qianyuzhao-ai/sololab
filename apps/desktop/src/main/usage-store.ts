/**
 * 用量记录存储（SQLite）与用量偏好设置（JSON）。
 *
 * - 使用 Node 内置 `node:sqlite`（`DatabaseSync`），不引 Electron，单元测试可直接运行。
 * - 每完成一轮 ACP `prompt()` 记一条记录（模型、Token 拆解、TTFT、生成耗时、折算费用）。
 * - 汇总查询支持 `today / 7d / 30d / all`，并按本地日期补齐每日趋势空缺天数。
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type {
  ActiveUsageTask,
  UsageDailyPoint,
  UsageEvent,
  UsageFilter,
  UsageLogsQuery,
  UsageModelStats,
  UsagePresetStats,
  UsageRange,
  UsageSettings,
  UsageSettingsInput,
  UsageSummary,
  UsageTurnLog,
} from "../shared/usage.ts";
import { estimateTurnCost } from "./usage-pricing.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usage_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  preset_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  ttft_ms INTEGER,
  duration_ms INTEGER NOT NULL,
  gen_duration_ms INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cached_read_tokens INTEGER NOT NULL DEFAULT 0,
  cached_write_tokens INTEGER NOT NULL DEFAULT 0,
  thought_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  saved_cache_usd REAL NOT NULL DEFAULT 0,
  stop_reason TEXT
);
CREATE INDEX IF NOT EXISTS usage_turns_finished_at ON usage_turns(finished_at);
CREATE INDEX IF NOT EXISTS usage_turns_model ON usage_turns(model_id);
`;

const settingsSchema = z.object({
  menuBarEnabled: z.boolean().default(true),
});

export const DEFAULT_USAGE_SETTINGS: UsageSettings = {
  menuBarEnabled: true,
};

export type RecordTurnInput = {
  sessionId: string;
  presetId: string;
  modelId: string;
  startedAt: number;
  finishedAt: number;
  ttftMs: number | null;
  /** 从首字出现（或请求开始）到结束的生成时长（毫秒）。 */
  genDurationMs: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens?: number;
  cachedWriteTokens?: number;
  thoughtTokens?: number;
  totalTokens?: number;
  /** 若 ACP 协议本身返回了 USD 费用，可覆盖估算值。 */
  reportedCostUsd?: number;
  stopReason?: string;
};

type TurnRow = {
  preset_id: string;
  model_id: string;
  finished_at: number;
  ttft_ms: number | null;
  gen_duration_ms: number;
  input_tokens: number;
  output_tokens: number;
  cached_read_tokens: number;
  cached_write_tokens: number;
  thought_tokens: number;
  total_tokens: number;
  cost_usd: number;
  saved_cache_usd: number;
};

type LogRow = TurnRow & {
  id: number;
  session_id: string;
  started_at: number;
  stop_reason: string | null;
};

function buildWhereClause(
  cutoff: number | null,
  filter: UsageFilter,
): { whereSql: string; params: (string | number)[] } {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (cutoff !== null) {
    clauses.push("finished_at >= ?");
    params.push(cutoff);
  }
  const presetId = filter.presetId?.trim();
  if (presetId) {
    clauses.push("preset_id = ?");
    params.push(presetId);
  }
  const modelId = filter.modelId?.trim();
  if (modelId) {
    clauses.push("model_id = ?");
    params.push(modelId);
  }
  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    params,
  };
}

/** 格式化为本地时区 YYYY-MM-DD。 */
export function localDateKey(timestampMs: number): string {
  const date = new Date(timestampMs);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfLocalDay(timestampMs: number): number {
  const date = new Date(timestampMs);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function rangeCutoff(range: UsageRange, nowMs: number): number | null {
  const todayStart = startOfLocalDay(nowMs);
  if (range === "today") return todayStart;
  if (range === "7d") return todayStart - 6 * 24 * 60 * 60 * 1000;
  if (range === "30d") return todayStart - 29 * 24 * 60 * 60 * 1000;
  return null;
}

function computeTokensPerSec(outputTokens: number, thoughtTokens: number, genDurationMs: number) {
  const generated = outputTokens + thoughtTokens;
  if (generated <= 0 || genDurationMs < 50) return null;
  return generated / (genDurationMs / 1000);
}

export class UsageStore {
  readonly #settingsPath: string;
  readonly #planCachePath: string;
  readonly #db: DatabaseSync;
  readonly #now: () => number;
  readonly #listeners = new Set<(event: UsageEvent) => void>();
  #settings: UsageSettings;
  #agyPlanLabel: string | undefined;

  constructor(dir: string, options: { now?: () => number } = {}) {
    this.#settingsPath = join(dir, "usage-settings.json");
    this.#planCachePath = join(dir, "usage-plan-cache.json");
    this.#now = options.now ?? (() => Date.now());
    mkdirSync(dir, { recursive: true });
    this.#db = new DatabaseSync(join(dir, "usage.db"));
    this.#db.exec("PRAGMA journal_mode = WAL;");
    this.#db.exec(SCHEMA);
    this.#settings = this.#loadSettings();
    this.#agyPlanLabel = this.#loadAgyPlanLabel();
  }

  close(): void {
    this.#db.close();
  }

  subscribe(listener: (event: UsageEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  getSettings(): UsageSettings {
    return { ...this.#settings };
  }

  saveSettings(input: UsageSettingsInput): UsageSettings {
    const parsed = settingsSchema.parse({ ...this.#settings, ...input });
    this.#settings = parsed;
    const tmp = `${this.#settingsPath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
    renameSync(tmp, this.#settingsPath);
    this.#emit({ kind: "settingsChanged", settings: { ...parsed } });
    return { ...parsed };
  }

  /** 读取上次从 Antigravity 会话自动识别并缓存的套餐标签（如 Ultra / Pro / Free）。 */
  getAgyPlanLabel(): string | undefined {
    return this.#agyPlanLabel;
  }

  /** 缓存最新自动识别到的 Antigravity 套餐标签，供下次冷启动菜单栏立即展示。 */
  setAgyPlanLabel(label: string): void {
    const trimmed = label.trim();
    if (!trimmed || trimmed === this.#agyPlanLabel) return;
    this.#agyPlanLabel = trimmed;
    try {
      const tmp = `${this.#planCachePath}.tmp`;
      writeFileSync(tmp, `${JSON.stringify({ agyPlanLabel: trimmed }, null, 2)}\n`, "utf8");
      renameSync(tmp, this.#planCachePath);
    } catch {
      // 缓存写盘失败不影响内存生效。
    }
  }

  recordTurn(input: RecordTurnInput): void {
    const modelId = input.modelId.trim() || "unknown";
    const inputTokens = Math.max(0, Math.round(input.inputTokens));
    const outputTokens = Math.max(0, Math.round(input.outputTokens));
    const cachedReadTokens = Math.max(0, Math.round(input.cachedReadTokens ?? 0));
    const cachedWriteTokens = Math.max(0, Math.round(input.cachedWriteTokens ?? 0));
    const thoughtTokens = Math.max(0, Math.round(input.thoughtTokens ?? 0));
    const totalTokens = Math.max(
      0,
      Math.round(
        input.totalTokens ??
          inputTokens + outputTokens + cachedReadTokens + cachedWriteTokens + thoughtTokens,
      ),
    );
    const durationMs = Math.max(0, Math.round(input.finishedAt - input.startedAt));
    const genDurationMs = Math.max(0, Math.round(input.genDurationMs));
    const ttftMs =
      input.ttftMs !== null && Number.isFinite(input.ttftMs)
        ? Math.max(0, Math.round(input.ttftMs))
        : null;

    const estimate = estimateTurnCost(modelId, {
      inputTokens,
      outputTokens,
      cachedReadTokens,
      cachedWriteTokens,
      thoughtTokens,
    });
    const costUsd =
      typeof input.reportedCostUsd === "number" &&
      Number.isFinite(input.reportedCostUsd) &&
      input.reportedCostUsd >= 0
        ? input.reportedCostUsd
        : estimate.costUsd;

    this.#db
      .prepare(
        `INSERT INTO usage_turns (
          session_id, preset_id, model_id, started_at, finished_at,
          ttft_ms, duration_ms, gen_duration_ms,
          input_tokens, output_tokens, cached_read_tokens, cached_write_tokens,
          thought_tokens, total_tokens, cost_usd, saved_cache_usd, stop_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.sessionId,
        input.presetId,
        modelId,
        Math.round(input.startedAt),
        Math.round(input.finishedAt),
        ttftMs,
        durationMs,
        genDurationMs,
        inputTokens,
        outputTokens,
        cachedReadTokens,
        cachedWriteTokens,
        thoughtTokens,
        totalTokens,
        costUsd,
        estimate.savedByCacheUsd,
        input.stopReason ?? null,
      );

    this.#emit({ kind: "recordAdded" });
  }

  summary(
    range: UsageRange,
    activeTasks: ActiveUsageTask[] = [],
    filter: UsageFilter = {},
  ): UsageSummary {
    const nowMs = this.#now();
    const cutoff = rangeCutoff(range, nowMs);
    const { whereSql, params } = buildWhereClause(cutoff, filter);
    const rows = this.#db
      .prepare(
        `SELECT preset_id, model_id, finished_at, ttft_ms, gen_duration_ms,
                input_tokens, output_tokens, cached_read_tokens, cached_write_tokens,
                thought_tokens, total_tokens, cost_usd, saved_cache_usd
         FROM usage_turns
         ${whereSql}
         ORDER BY finished_at ASC, id ASC`,
      )
      .all(...params) as unknown as TurnRow[];

    const availablePresets = (
      this.#db
        .prepare("SELECT DISTINCT preset_id FROM usage_turns ORDER BY preset_id ASC")
        .all() as unknown as { preset_id: string }[]
    )
      .map((row) => row.preset_id)
      .filter(Boolean);

    const availableModels = (
      this.#db
        .prepare("SELECT DISTINCT model_id FROM usage_turns ORDER BY model_id ASC")
        .all() as unknown as { model_id: string }[]
    )
      .map((row) => row.model_id)
      .filter(Boolean);

    let inputTokens = 0;
    let outputTokens = 0;
    let cachedReadTokens = 0;
    let cachedWriteTokens = 0;
    let thoughtTokens = 0;
    let totalTokens = 0;
    let estimatedCostUsd = 0;
    let savedByCacheUsd = 0;
    let ttftSum = 0;
    let ttftCount = 0;
    let genTokensSum = 0;
    let genDurationSum = 0;

    let latestTtftMs: number | null = null;
    let latestTokensPerSec: number | null = null;
    let latestModelId: string | null = null;

    const dailyMap = new Map<string, UsageDailyPoint>();
    const presetMap = new Map<string, UsagePresetStats>();
    const modelMap = new Map<
      string,
      UsageModelStats & {
        ttftSum: number;
        ttftCount: number;
        genTokensSum: number;
        genDurationSum: number;
      }
    >();

    // 7d / 30d 预先铺平日期轴，柱状图不会跳日。
    if (range === "7d" || range === "30d") {
      const days = range === "7d" ? 7 : 30;
      const todayStart = startOfLocalDay(nowMs);
      for (let offset = days - 1; offset >= 0; offset -= 1) {
        const key = localDateKey(todayStart - offset * 24 * 60 * 60 * 1000);
        dailyMap.set(key, {
          date: key,
          requests: 0,
          inputTokens: 0,
          outputTokens: 0,
          cachedReadTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
        });
      }
    } else if (range === "today") {
      const key = localDateKey(nowMs);
      dailyMap.set(key, {
        date: key,
        requests: 0,
        inputTokens: 0,
        outputTokens: 0,
        cachedReadTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
      });
    }

    for (const row of rows) {
      inputTokens += row.input_tokens;
      outputTokens += row.output_tokens;
      cachedReadTokens += row.cached_read_tokens;
      cachedWriteTokens += row.cached_write_tokens;
      thoughtTokens += row.thought_tokens;
      totalTokens += row.total_tokens;
      estimatedCostUsd += row.cost_usd;
      savedByCacheUsd += row.saved_cache_usd;

      if (row.ttft_ms !== null) {
        ttftSum += row.ttft_ms;
        ttftCount += 1;
        latestTtftMs = row.ttft_ms;
      }
      const generated = row.output_tokens + row.thought_tokens;
      if (generated > 0 && row.gen_duration_ms >= 50) {
        genTokensSum += generated;
        genDurationSum += row.gen_duration_ms;
        latestTokensPerSec = computeTokensPerSec(
          row.output_tokens,
          row.thought_tokens,
          row.gen_duration_ms,
        );
      }
      latestModelId = row.model_id;

      const dayKey = localDateKey(row.finished_at);
      let day = dailyMap.get(dayKey);
      if (!day) {
        day = {
          date: dayKey,
          requests: 0,
          inputTokens: 0,
          outputTokens: 0,
          cachedReadTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
        };
        dailyMap.set(dayKey, day);
      }
      day.requests += 1;
      day.inputTokens += row.input_tokens;
      day.outputTokens += row.output_tokens;
      day.cachedReadTokens += row.cached_read_tokens;
      day.totalTokens += row.total_tokens;
      day.estimatedCostUsd += row.cost_usd;

      const presetKey = row.preset_id || "unknown";
      let preset = presetMap.get(presetKey);
      if (!preset) {
        preset = {
          presetId: presetKey,
          requests: 0,
          inputTokens: 0,
          outputTokens: 0,
          cachedReadTokens: 0,
          cachedWriteTokens: 0,
          thoughtTokens: 0,
          totalTokens: 0,
          cacheHitRate: null,
          estimatedCostUsd: 0,
          savedByCacheUsd: 0,
        };
        presetMap.set(presetKey, preset);
      }
      preset.requests += 1;
      preset.inputTokens += row.input_tokens;
      preset.outputTokens += row.output_tokens;
      preset.cachedReadTokens += row.cached_read_tokens;
      preset.cachedWriteTokens += row.cached_write_tokens;
      preset.thoughtTokens += row.thought_tokens;
      preset.totalTokens += row.total_tokens;
      preset.estimatedCostUsd += row.cost_usd;
      preset.savedByCacheUsd += row.saved_cache_usd;

      let model = modelMap.get(row.model_id);
      if (!model) {
        model = {
          modelId: row.model_id,
          requests: 0,
          inputTokens: 0,
          outputTokens: 0,
          cachedReadTokens: 0,
          cachedWriteTokens: 0,
          thoughtTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          savedByCacheUsd: 0,
          avgTtftMs: null,
          avgTokensPerSec: null,
          ttftSum: 0,
          ttftCount: 0,
          genTokensSum: 0,
          genDurationSum: 0,
        };
        modelMap.set(row.model_id, model);
      }
      model.requests += 1;
      model.inputTokens += row.input_tokens;
      model.outputTokens += row.output_tokens;
      model.cachedReadTokens += row.cached_read_tokens;
      model.cachedWriteTokens += row.cached_write_tokens;
      model.thoughtTokens += row.thought_tokens;
      model.totalTokens += row.total_tokens;
      model.estimatedCostUsd += row.cost_usd;
      model.savedByCacheUsd += row.saved_cache_usd;
      if (row.ttft_ms !== null) {
        model.ttftSum += row.ttft_ms;
        model.ttftCount += 1;
      }
      if (generated > 0 && row.gen_duration_ms >= 50) {
        model.genTokensSum += generated;
        model.genDurationSum += row.gen_duration_ms;
      }
    }

    const totalInputDenominator = inputTokens + cachedReadTokens;
    const cacheHitRate =
      totalInputDenominator > 0 ? cachedReadTokens / totalInputDenominator : null;
    const avgTtftMs = ttftCount > 0 ? Math.round(ttftSum / ttftCount) : null;
    const avgTokensPerSec =
      genTokensSum > 0 && genDurationSum >= 50 ? genTokensSum / (genDurationSum / 1000) : null;

    const byModel: UsageModelStats[] = Array.from(modelMap.values())
      .map((entry) => ({
        modelId: entry.modelId,
        requests: entry.requests,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        cachedReadTokens: entry.cachedReadTokens,
        cachedWriteTokens: entry.cachedWriteTokens,
        thoughtTokens: entry.thoughtTokens,
        totalTokens: entry.totalTokens,
        estimatedCostUsd: entry.estimatedCostUsd,
        savedByCacheUsd: entry.savedByCacheUsd,
        avgTtftMs: entry.ttftCount > 0 ? Math.round(entry.ttftSum / entry.ttftCount) : null,
        avgTokensPerSec:
          entry.genTokensSum > 0 && entry.genDurationSum >= 50
            ? entry.genTokensSum / (entry.genDurationSum / 1000)
            : null,
      }))
      .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.totalTokens - a.totalTokens);

    const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const byPreset: UsagePresetStats[] = Array.from(presetMap.values())
      .map((entry) => {
        const denom = entry.inputTokens + entry.cachedReadTokens;
        return {
          ...entry,
          cacheHitRate: denom > 0 ? entry.cachedReadTokens / denom : null,
        };
      })
      .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.totalTokens - a.totalTokens);

    return {
      range,
      requests: rows.length,
      inputTokens,
      outputTokens,
      cachedReadTokens,
      cachedWriteTokens,
      thoughtTokens,
      totalTokens,
      cacheHitRate,
      estimatedCostUsd,
      savedByCacheUsd,
      avgTtftMs,
      avgTokensPerSec,
      latestTtftMs,
      latestTokensPerSec,
      latestModelId,
      daily,
      byModel,
      byPreset,
      availablePresets,
      availableModels,
      activeTasks: [...activeTasks],
    };
  }

  recentTurns(query: UsageLogsQuery = {}): UsageTurnLog[] {
    const range = query.range ?? "all";
    const cutoff = rangeCutoff(range, this.#now());
    const { whereSql, params } = buildWhereClause(cutoff, {
      presetId: query.presetId,
      modelId: query.modelId,
    });
    const limit = Math.min(500, Math.max(1, Math.round(query.limit ?? 100)));
    const offset = Math.max(0, Math.round(query.offset ?? 0));
    const rows = this.#db
      .prepare(
        `SELECT id, session_id, preset_id, model_id, started_at, finished_at,
                ttft_ms, gen_duration_ms, input_tokens, output_tokens,
                cached_read_tokens, cached_write_tokens, thought_tokens,
                total_tokens, cost_usd, saved_cache_usd, stop_reason
         FROM usage_turns
         ${whereSql}
         ORDER BY finished_at DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as unknown as LogRow[];

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      presetId: row.preset_id,
      modelId: row.model_id,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      ttftMs: row.ttft_ms,
      genDurationMs: row.gen_duration_ms,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      cachedReadTokens: row.cached_read_tokens,
      cachedWriteTokens: row.cached_write_tokens,
      thoughtTokens: row.thought_tokens,
      totalTokens: row.total_tokens,
      estimatedCostUsd: row.cost_usd,
      savedByCacheUsd: row.saved_cache_usd,
      tokensPerSec: computeTokensPerSec(row.output_tokens, row.thought_tokens, row.gen_duration_ms),
      stopReason: row.stop_reason,
    }));
  }

  #loadSettings(): UsageSettings {
    try {
      const raw = readFileSync(this.#settingsPath, "utf8");
      return settingsSchema.parse(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_USAGE_SETTINGS };
    }
  }

  #loadAgyPlanLabel(): string | undefined {
    try {
      const raw = readFileSync(this.#planCachePath, "utf8");
      const parsed = JSON.parse(raw) as { agyPlanLabel?: unknown };
      if (typeof parsed.agyPlanLabel === "string" && parsed.agyPlanLabel.trim()) {
        return parsed.agyPlanLabel.trim();
      }
    } catch {
      // 尚未缓存或文件损坏时返回 undefined。
    }
    return undefined;
  }

  #emit(event: UsageEvent): void {
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error("用量事件监听器出错：", error);
      }
    }
  }
}
