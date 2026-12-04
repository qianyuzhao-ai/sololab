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
      const usage = response?.usage;
      if (!usage) return;
      const hasTokens =
        usage.totalTokens > 0 ||
        usage.inputTokens > 0 ||
        usage.outputTokens > 0 ||
        (usage.cachedReadTokens ?? 0) > 0 ||
        (usage.thoughtTokens ?? 0) > 0;
      if (!hasTokens) return;

      const finishedAt = this.#now();
      const ttftMs =
        entry.firstTokenAt !== undefined ? Math.max(0, entry.firstTokenAt - entry.startedAt) : null;
      const genStart = entry.firstTokenAt ?? entry.startedAt;
      const genDurationMs = Math.max(0, finishedAt - genStart);

      this.#store.recordTurn({
        sessionId,
        presetId,
        modelId: entry.modelId ?? this.#models.get(sessionId) ?? presetId,
        startedAt: entry.startedAt,
        finishedAt,
        ttftMs,
        genDurationMs,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cachedReadTokens: usage.cachedReadTokens ?? 0,
        cachedWriteTokens: usage.cachedWriteTokens ?? 0,
        thoughtTokens: usage.thoughtTokens ?? 0,
        totalTokens: usage.totalTokens,
        stopReason: response.stopReason,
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
