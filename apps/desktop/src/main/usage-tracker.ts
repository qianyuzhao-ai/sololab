/**
 * ACP 会话用量与活跃任务跟踪器。
 *
 * 挂在 AgentCenter 上，实时跟踪：
 * - 每个会话当前的模型与标题；
 * - 正在执行中的 prompt 任务（活跃任务列表）；
 * - 每轮 prompt 的首字延迟（TTFT）与生成时长（供计算 tok/s）；
 * - prompt 完成后把 Token 拆解与费用记录写入 UsageStore。
 */
import type {
  PromptResponse,
  SessionConfigOption,
  SessionNotification,
} from "@sololab/agent-protocol";
import type { ActiveUsageTask } from "../shared/usage.ts";
import type { UsageStore } from "./usage-store.ts";

const COST_USD_TICKS_PER_USD = 1e10;

type ExtractedPromptUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  reportedCostUsd?: number;
  modelId?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * 从 ACP `PromptResponse` 提取单轮 Token 拆解与费用。
 *
 * - 优先读取标准 `response.usage`（例如 Antigravity CLI）；
 * - 若缺失，则兼容读取 `response._meta.usage` / `response._meta`（例如 Grok Build CLI），
 *   并将 Grok 包含缓存读取的 `inputTokens` 与包含思考的 `outputTokens` 折算为与 UsageStore 一致的非重叠拆解。
 */
export function extractPromptUsage(response?: PromptResponse): ExtractedPromptUsage | null {
  if (!response) return null;

  const meta = isRecord(response._meta) ? response._meta : undefined;
  const standard = response.usage;
  if (standard) {
    const inputTokens = finiteNonNeg(standard.inputTokens);
    const outputTokens = finiteNonNeg(standard.outputTokens);
    const cachedReadTokens = finiteNonNeg(standard.cachedReadTokens);
    const cachedWriteTokens = finiteNonNeg(standard.cachedWriteTokens);
    const thoughtTokens = finiteNonNeg(standard.thoughtTokens);
    const totalTokens = finiteNonNeg(standard.totalTokens);
    if (
      totalTokens > 0 ||
      inputTokens > 0 ||
      outputTokens > 0 ||
      cachedReadTokens > 0 ||
      thoughtTokens > 0
    ) {
      const reportedCostUsd =
        meta &&
        typeof meta.costUsd === "number" &&
        Number.isFinite(meta.costUsd) &&
        meta.costUsd >= 0
          ? meta.costUsd
          : undefined;
      const modelId =
        meta && typeof meta.modelId === "string" && meta.modelId.trim()
          ? meta.modelId.trim()
          : undefined;
      return {
        inputTokens,
        outputTokens,
        cachedReadTokens,
        cachedWriteTokens,
        thoughtTokens,
        totalTokens,
        ...(reportedCostUsd !== undefined ? { reportedCostUsd } : {}),
        ...(modelId ? { modelId } : {}),
      };
    }
  }

  if (!meta) return null;
  const metaUsage = isRecord(meta.usage) ? meta.usage : undefined;
  const src = metaUsage ?? meta;

  const rawInput = finiteNonNeg(src.inputTokens);
  const rawOutput = finiteNonNeg(src.outputTokens);
  const cachedReadTokens = finiteNonNeg(src.cachedReadTokens);
  const cachedWriteTokens = finiteNonNeg(src.cacheCreationTokens ?? src.cachedWriteTokens);
  const thoughtTokens = finiteNonNeg(src.reasoningTokens ?? src.thoughtTokens);
  const rawTotal = finiteNonNeg(src.totalTokens);

  if (
    rawTotal <= 0 &&
    rawInput <= 0 &&
    rawOutput <= 0 &&
    cachedReadTokens <= 0 &&
    thoughtTokens <= 0
  ) {
    return null;
  }

  // Grok 的 _meta.usage.inputTokens 包含 cachedReadTokens，outputTokens 包含 reasoningTokens。
  const inputIncludesCache =
    cachedReadTokens > 0 && rawInput >= cachedReadTokens && rawInput + rawOutput >= rawTotal;
  const inputTokens = inputIncludesCache ? rawInput - cachedReadTokens : rawInput;

  const outputIncludesThought =
    thoughtTokens > 0 &&
    rawOutput >= thoughtTokens &&
    (rawTotal === 0 || rawInput + rawOutput === rawTotal);
  const outputTokens = outputIncludesThought ? rawOutput - thoughtTokens : rawOutput;

  const totalTokens =
    rawTotal > 0
      ? rawTotal
      : inputTokens + outputTokens + cachedReadTokens + cachedWriteTokens + thoughtTokens;

  const costTicks = src.costUsdTicks;
  const reportedCostUsd =
    typeof costTicks === "number" && Number.isFinite(costTicks) && costTicks >= 0
      ? costTicks / COST_USD_TICKS_PER_USD
      : undefined;

  const modelId =
    typeof meta.modelId === "string" && meta.modelId.trim() ? meta.modelId.trim() : undefined;

  return {
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    thoughtTokens,
    totalTokens,
    reportedCostUsd,
    modelId,
  };
}

function extractModelId(configOptions?: SessionConfigOption[] | null): string | undefined {
  if (!configOptions?.length) return undefined;
  const modelOption =
    configOptions.find((option) => option.category === "model") ??
    configOptions.find((option) => option.id === "model");
  if (!modelOption || modelOption.type === "boolean") return undefined;
  const current = modelOption.currentValue;
  if (typeof current !== "string" || !current.trim()) return undefined;
  // 尽量展示易读选项名，找不到时回退到 value。
  for (const entry of modelOption.options) {
    if ("value" in entry && entry.value === current) {
      return entry.name || current;
    }
    if ("options" in entry) {
      const matched = entry.options.find((opt) => opt.value === current);
      if (matched) return matched.name || current;
    }
  }
  return current;
}

type ActiveTurn = {
  sessionId: string;
  presetId: string;
  title?: string;
  modelId?: string;
  startedAt: number;
  firstTokenAt?: number;
  streaming: boolean;
};

export class UsageTracker {
  readonly #store: UsageStore;
  readonly #now: () => number;
  readonly #models = new Map<string, string>();
  readonly #titles = new Map<string, string>();
  readonly #active = new Map<string, ActiveTurn>();
  readonly #listeners = new Set<(tasks: ActiveUsageTask[]) => void>();

  constructor(store: UsageStore, options: { now?: () => number } = {}) {
    this.#store = store;
    this.#now = options.now ?? (() => Date.now());
  }

  subscribe(listener: (tasks: ActiveUsageTask[]) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  activeTasks(): ActiveUsageTask[] {
    return Array.from(this.#active.values(), (entry) => ({
      sessionId: entry.sessionId,
      presetId: entry.presetId,
      title: entry.title,
      modelId: entry.modelId,
      startedAt: entry.startedAt,
      firstTokenAt: entry.firstTokenAt,
      streaming: entry.streaming,
    }));
  }

  recordSessionConfig(
    sessionId: string,
    configOptions?: SessionConfigOption[] | null,
    title?: string | null,
  ): void {
    const model = extractModelId(configOptions);
    if (model) this.#models.set(sessionId, model);
    if (title?.trim()) this.#titles.set(sessionId, title.trim());
  }

  onSessionUpdate(notification: SessionNotification): void {
    const { sessionId, update } = notification;
    if (update.sessionUpdate === "config_option_update") {
      const model = extractModelId(update.configOptions);
      if (model) {
        this.#models.set(sessionId, model);
        const active = this.#active.get(sessionId);
        if (active && active.modelId !== model) {
          active.modelId = model;
          this.#emit();
        }
      }
      return;
    }

    if (update.sessionUpdate === "session_info_update") {
      if (typeof update.title === "string" && update.title.trim()) {
        const title = update.title.trim();
        this.#titles.set(sessionId, title);
        const active = this.#active.get(sessionId);
        if (active && active.title !== title) {
          active.title = title;
          this.#emit();
        }
      }
      return;
    }

    if (
      update.sessionUpdate === "agent_message_chunk" ||
      update.sessionUpdate === "agent_thought_chunk"
    ) {
      const active = this.#active.get(sessionId);
      if (active && active.firstTokenAt === undefined) {
        active.firstTokenAt = this.#now();
        active.streaming = true;
        this.#emit();
      }
    }
  }

  beginPrompt(sessionId: string, presetId: string): (response?: PromptResponse) => void {
    const startedAt = this.#now();
    const entry: ActiveTurn = {
      sessionId,
      presetId,
      title: this.#titles.get(sessionId),
      modelId: this.#models.get(sessionId),
      startedAt,
      streaming: false,
    };
    this.#active.set(sessionId, entry);
    this.#emit();

    let finished = false;
    return (response?: PromptResponse) => {
      if (finished) return;
      finished = true;
      if (this.#active.get(sessionId) === entry) {
        this.#active.delete(sessionId);
        this.#emit();
      }
      const usage = extractPromptUsage(response);
      if (!usage) return;

      const finishedAt = this.#now();
      const ttftMs =
        entry.firstTokenAt !== undefined ? Math.max(0, entry.firstTokenAt - entry.startedAt) : null;
      const genStart = entry.firstTokenAt ?? entry.startedAt;
      const genDurationMs = Math.max(0, finishedAt - genStart);

      this.#store.recordTurn({
        sessionId,
        presetId,
        modelId: entry.modelId ?? this.#models.get(sessionId) ?? usage.modelId ?? presetId,
        startedAt: entry.startedAt,
        finishedAt,
        ttftMs,
        genDurationMs,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cachedReadTokens: usage.cachedReadTokens,
        cachedWriteTokens: usage.cachedWriteTokens,
        thoughtTokens: usage.thoughtTokens,
        totalTokens: usage.totalTokens,
        reportedCostUsd: usage.reportedCostUsd,
        stopReason: response?.stopReason,
      });
    };
  }

  clearActive(): void {
    if (this.#active.size === 0) return;
    this.#active.clear();
    this.#emit();
  }

  #emit(): void {
    const tasks = this.activeTasks();
    for (const listener of this.#listeners) {
      try {
        listener(tasks);
      } catch (error) {
        console.error("活跃任务监听器出错：", error);
      }
    }
  }
}
