import {
  type AgentPresetId,
  type ContextBudgetSnapshot,
  type ContextMcpServerItem,
  type ContextRuleItem,
  type ContextSkillItem,
  estimateTokens,
  type PromptResponse,
} from "@sololab/desktop/api";
import { t as translate } from "../i18n/index.ts";
import {
  type AgentSessionState,
  type AgentTimelineItem,
  type AgentToolCallItem,
  type AgentTurn,
  looksCompactedUsage,
} from "./session-reducer.ts";

export type NormalizedTurnTokens = {
  /** 新增非缓存输入 tokens。 */
  inputTokens: number;
  /** 缓存读取 tokens。 */
  cachedReadTokens: number;
  /** 缓存写入 tokens。 */
  cachedWriteTokens: number;
  /** 输出 tokens（含思考）。 */
  outputTokens: number;
  /** 思考 tokens。 */
  thoughtTokens: number;
  /** 本轮总 tokens。 */
  totalTokens: number;
  /** 本轮缓存命中率（0~1），输入总量为 0 时为 null。 */
  cacheHitRate: number | null;
};

export type ContextSessionTotals = {
  turns: number;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  cacheHitRate: number | null;
};

export type ContextTrendPoint = {
  key: string;
  percent: number;
};

export type ContextUsageDetails = {
  used: number;
  size: number;
  remaining: number;
  percent: number;
  remainingPercent: number;
  /** 保留一位小数的已用百分比（0~100）。 */
  percentExact: number;
  /** 保留一位小数的剩余百分比（0~100）。 */
  remainingPercentExact: number;
  /** 当前会话检测到的上下文压缩次数。 */
  compactionCount: number;
  /** 相比上一轮上下文占用的增减量；不足两轮时为 null。 */
  deltaFromPrevious: number | null;
  /** 是否出现明显回落（已压缩）。 */
  compacted: boolean;
  /** 最近若干轮上下文占用百分比（0~100），用于绘制迷你趋势条。 */
  historyPercents: number[];
  /** 带稳定 key 的近期趋势点，用于 React 渲染。 */
  trendPoints: ContextTrendPoint[];
  /** 最近一轮有 Token 记录的拆解。 */
  latestTurn: NormalizedTurnTokens | null;
  /** 当前会话所有带 Token 记录轮次的累计统计。 */
  sessionTotals: ContextSessionTotals | null;
  cost?: { amount: number; currency: string };
};

export type ContextCategoryId = "messages" | "system" | "rules" | "skills" | "mcp" | "remaining";

export type ContextWindowCategory = {
  id: ContextCategoryId;
  label: string;
  tokens: number;
  percent: number;
  estimated: boolean;
  drillable: boolean;
};

export type ContextToolBreakdownItem = {
  toolCallId: string;
  name: string;
  title: string;
  tokens: number;
};

export type ActiveMessagesEstimate = {
  userTokens: number;
  assistantTokens: number;
  thoughtTokens: number;
  toolTokens: number;
  totalTokens: number;
  hasCompactionBefore: boolean;
  topTools: ContextToolBreakdownItem[];
};

export type ContextWindowMessagesDetail = {
  userTokens: number;
  assistantTokens: number;
  toolTokens: number;
  compactedSummaryTokens: number;
  topTools: ContextToolBreakdownItem[];
};

export type ContextWindowBreakdown = {
  used: number;
  size: number;
  remaining: number;
  percentExact: number;
  remainingPercentExact: number;
  compactionCount: number;
  /** 本次满足早期校准条件时算出的系统基线（供外部写入缓存）。 */
  calibratedSystemBaseline?: number;
  categories: ContextWindowCategory[];
  messagesDetail: ContextWindowMessagesDetail;
  rulesDetail: ContextRuleItem[];
  skillsDetail: {
    totalCount: number;
    enabledCount: number;
    includedCount: number;
    truncatedCount: number;
    items: ContextSkillItem[];
  };
  mcpDetail: {
    enabledServerCount: number;
    probedEnabledServerCount: number;
    unprobedEnabledServerCount: number;
    totalToolCount: number;
    servers: ContextMcpServerItem[];
  };
};

const MAX_TREND_BARS = 12;
const MAX_TOP_TOOLS = 5;
const MAX_CALIBRATED_SYSTEM_TOKENS = 35_000;
const EARLY_CALIBRATION_MAX_TURNS = 2;
const EARLY_CALIBRATION_MAX_MESSAGE_TOKENS = 15_000;

const SYSTEM_BASELINE_CAP_BY_PRESET: Record<AgentPresetId, number> = {
  agy: 12_000,
  claude: 12_000,
  grok: 8_000,
  pi: 8_000,
  codex: 8_000,
  custom: 8_000,
};

const systemBaselineCache = new Map<string, number>();

export function buildSystemBaselineKey(presetId?: AgentPresetId, modelId?: string): string {
  return `${presetId ?? "unknown"}::${modelId?.trim() || "default"}`;
}

export function getCachedSystemBaseline(key: string): number | undefined {
  return systemBaselineCache.get(key);
}

export function setCachedSystemBaseline(key: string, tokens: number): void {
  if (!Number.isFinite(tokens) || tokens <= 0) return;
  systemBaselineCache.set(key, Math.round(tokens));
}

function clampPercent(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)));
}

function clampExactPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(Math.min(100, Math.max(0, value)).toFixed(1));
}

function finiteNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function safeJsonTokens(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value === "string") return estimateTokens(value);
  try {
    const serialized = JSON.stringify(value);
    return serialized ? estimateTokens(serialized) : 0;
  } catch {
    return 0;
  }
}

function allocateProportionally(total: number, weights: readonly number[]): number[] {
  const safeTotal = Math.max(0, Math.round(total));
  if (safeTotal === 0) return weights.map(() => 0);
  const positive = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const sum = positive.reduce((acc, w) => acc + w, 0);
  if (sum <= 0) return weights.map(() => 0);

  const result = positive.map((w) => Math.floor((w / sum) * safeTotal));
  const remainder = safeTotal - result.reduce((acc, value) => acc + value, 0);
  if (remainder > 0) {
    const ranked = positive
      .map((w, idx) => ({
        idx,
        w,
        frac: (w / sum) * safeTotal - (result[idx] ?? 0),
      }))
      .filter((item) => item.w > 0)
      .sort((a, b) => b.frac - a.frac || b.w - a.w);
    for (let i = 0; i < remainder && ranked.length > 0; i += 1) {
      const target = ranked[i % ranked.length];
      if (target) result[target.idx] = (result[target.idx] ?? 0) + 1;
    }
  }
  return result;
}

/**
 * 归一单轮 PromptResponse.usage，兼容 Antigravity 与 Grok 的口径差异：
 * Grok 的 inputTokens 包含 cachedReadTokens，这里统一折算为非重叠的「新增输入 + 缓存读取」。
 */
export function normalizeTurnUsage(
  usage: PromptResponse["usage"] | null | undefined,
): NormalizedTurnTokens | null {
  if (!usage) return null;
  const rawInput = finiteNonNeg(usage.inputTokens);
  const outputTokens = finiteNonNeg(usage.outputTokens);
  const cachedReadTokens = finiteNonNeg(usage.cachedReadTokens);
  const cachedWriteTokens = finiteNonNeg(usage.cachedWriteTokens);
  const thoughtTokens = finiteNonNeg(usage.thoughtTokens);
  const rawTotal = finiteNonNeg(usage.totalTokens);

  if (
    rawTotal <= 0 &&
    rawInput <= 0 &&
    outputTokens <= 0 &&
    cachedReadTokens <= 0 &&
    thoughtTokens <= 0
  ) {
    return null;
  }

  const inputIncludesCache =
    cachedReadTokens > 0 && rawInput >= cachedReadTokens && rawInput + outputTokens >= rawTotal;
  const inputTokens = inputIncludesCache ? rawInput - cachedReadTokens : rawInput;
  const totalTokens = rawTotal > 0 ? rawTotal : inputTokens + cachedReadTokens + outputTokens;
  const inputDenom = inputTokens + cachedReadTokens;
  const cacheHitRate = inputDenom > 0 ? cachedReadTokens / inputDenom : null;

  return {
    inputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    outputTokens,
    thoughtTokens,
    totalTokens,
    cacheHitRate,
  };
}

/** 汇总各轮次归一化后的最近一轮与会话累计 Token 拆解。 */
export function summarizeTurnUsages(turns: readonly AgentTurn[]): {
  latestTurn: NormalizedTurnTokens | null;
  sessionTotals: ContextSessionTotals | null;
} {
  let latestTurn: NormalizedTurnTokens | null = null;
  let turnsWithUsage = 0;
  let totalTokens = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedReadTokens = 0;
  let cachedWriteTokens = 0;
  let thoughtTokens = 0;

  for (const turn of turns) {
    const normalized = normalizeTurnUsage(turn.usage);
    if (!normalized) continue;
    latestTurn = normalized;
    turnsWithUsage += 1;
    totalTokens += normalized.totalTokens;
    inputTokens += normalized.inputTokens;
    outputTokens += normalized.outputTokens;
    cachedReadTokens += normalized.cachedReadTokens;
    cachedWriteTokens += normalized.cachedWriteTokens;
    thoughtTokens += normalized.thoughtTokens;
  }

  const totalInputDenom = inputTokens + cachedReadTokens;
  const sessionTotals: ContextSessionTotals | null =
    turnsWithUsage > 0
      ? {
          turns: turnsWithUsage,
          totalTokens,
          inputTokens,
          outputTokens,
          cachedReadTokens,
          cachedWriteTokens,
          thoughtTokens,
          cacheHitRate: totalInputDenom > 0 ? cachedReadTokens / totalInputDenom : null,
        }
      : null;

  return { latestTurn, sessionTotals };
}

/**
 * 统计会话发生的上下文压缩次数：
 * 合并显式 `compaction` 项与 `usageHistory` 中未对应显式事件的骤降（如 Grok），并避免同一轮重复计数。
 */
export function countSessionCompactions(sessionState: AgentSessionState | undefined): number {
  if (!sessionState) return 0;
  const turnIndexById = new Map<string, number>();
  const explicitTurnIndices: number[] = [];

  sessionState.turns.forEach((turn, idx) => {
    turnIndexById.set(turn.id, idx);
    for (const item of turn.items) {
      if (item.type === "compaction") {
        explicitTurnIndices.push(idx);
      }
    }
  });

  const history = sessionState.usageHistory ?? [];
  const matchedExplicit = new Set<number>();
  let implicitCount = 0;

  for (let i = 1; i < history.length; i += 1) {
    const prev = history[i - 1];
    const curr = history[i];
    if (!prev || !curr || !looksCompactedUsage(prev.used, curr.used)) continue;
    const currTurnIdx = turnIndexById.get(curr.turnId);
    const matchIdx = explicitTurnIndices.findIndex(
      (turnIdx, pos) =>
        !matchedExplicit.has(pos) &&
        (currTurnIdx === undefined || Math.abs(turnIdx - currTurnIdx) <= 1),
    );
    if (matchIdx >= 0) {
      matchedExplicit.add(matchIdx);
    } else {
      implicitCount += 1;
    }
  }

  return explicitTurnIndices.length + implicitCount;
}

/** 从会话状态汇总上下文窗口占用、增长趋势、最近一轮拆解与本会话累计统计。 */
export function buildContextUsageDetails(
  sessionState: AgentSessionState | undefined,
): ContextUsageDetails | null {
  const usage = sessionState?.usage;
  if (!usage || usage.size <= 0) return null;

  const used = Math.max(0, Math.round(usage.used));
  const size = Math.max(1, Math.round(usage.size));
  const remaining = Math.max(0, size - used);
  const percent = clampPercent((used / size) * 100);
  const remainingPercent = Math.max(0, 100 - percent);
  const percentExact = clampExactPercent((used / size) * 100);
  const remainingPercentExact = Number(Math.max(0, 100 - percentExact).toFixed(1));
  const compactionCount = countSessionCompactions(sessionState);

  const history = sessionState.usageHistory ?? [];
  const prevPoint = history.length >= 2 ? history.at(-2) : undefined;
  const currPoint = history.at(-1);
  const deltaFromPrevious =
    prevPoint && currPoint ? Math.round(currPoint.used - prevPoint.used) : null;
  const compacted = Boolean(
    prevPoint && currPoint && looksCompactedUsage(prevPoint.used, currPoint.used),
  );
  const recentHistory = history.slice(-MAX_TREND_BARS);
  const historyPercents = recentHistory.map((point) =>
    point.size > 0 ? clampPercent((point.used / point.size) * 100) : 0,
  );
  const startOffset = history.length - recentHistory.length;
  const trendPoints = recentHistory.map((point, offset) => ({
    key: `${point.turnId}-${startOffset + offset}`,
    percent: point.size > 0 ? clampPercent((point.used / point.size) * 100) : 0,
  }));

  const { latestTurn, sessionTotals } = summarizeTurnUsages(sessionState.turns);

  return {
    used,
    size,
    remaining,
    percent,
    remainingPercent,
    percentExact,
    remainingPercentExact,
    compactionCount,
    deltaFromPrevious,
    compacted,
    historyPercents,
    trendPoints,
    latestTurn,
    sessionTotals,
    cost: usage.cost ?? undefined,
  };
}

export function formatTokenDelta(delta: number, formatTokens: (count: number) => string): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "-" : "";
  return `${sign}${formatTokens(Math.abs(delta))}`;
}

function matchesRuleForPreset(item: ContextRuleItem, presetId: AgentPresetId): boolean {
  if (item.kind === "sololab-memory") return true;
  if (presetId === "custom") return true;

  const source = item.sourceLabel;
  const fileName = item.name.toLowerCase();

  if (item.kind === "project-rule") {
    const isPlainProject = source === "当前项目" || source === "Current project";
    if (presetId === "agy") {
      return (
        source.includes("Gemini") ||
        source.includes("Agents") ||
        source.includes("Agent") ||
        (isPlainProject &&
          (fileName === "agents.md" ||
            fileName === "agents.override.md" ||
            fileName === "gemini.md"))
      );
    }
    if (presetId === "grok" || presetId === "pi" || presetId === "codex") {
      return (
        source.includes("Agents") ||
        (isPlainProject && (fileName === "agents.md" || fileName === "agents.override.md"))
      );
    }
    if (presetId === "claude") {
      return (
        source.includes("Claude") ||
        (isPlainProject && (fileName === "claude.md" || fileName === "claude.local.md"))
      );
    }
    return true;
  }

  // global-rule
  if (presetId === "agy") {
    return source.includes("Gemini") || source.includes("Agents") || source.includes("Antigravity");
  }
  if (presetId === "grok") {
    return source.includes("Agents");
  }
  if (presetId === "pi") {
    return source.includes("Pi") || source.includes("Agents");
  }
  if (presetId === "codex") {
    return source.includes("Codex") || source.includes("Agents");
  }
  if (presetId === "claude") {
    return source.includes("Claude");
  }
  return true;
}

/** 按当前会话所属 Agent 筛选真正会被注入的规则与记忆，避免把其他 CLI 的全局规则算进来。 */
export function filterContextRulesForPreset(
  items: readonly ContextRuleItem[],
  presetId?: AgentPresetId,
): { items: ContextRuleItem[]; enabledTokens: number } {
  const filtered = presetId
    ? items.filter((item) => matchesRuleForPreset(item, presetId))
    : [...items];
  const enabledTokens = filtered.reduce((sum, item) => sum + (item.enabled ? item.tokens : 0), 0);
  return { items: filtered, enabledTokens };
}

function estimateUserBlockTokens(
  item: Extract<AgentTimelineItem, { type: "userMessage" }>,
): number {
  let total = 0;
  for (const block of item.blocks) {
    if (block.type === "text") {
      total += estimateTokens(block.text);
    } else if (block.type === "resource") {
      const content = "text" in block.resource ? block.resource.text : block.resource.uri;
      total += estimateTokens(content);
    } else if (block.type === "resource_link") {
      total += estimateTokens(block.title || block.name || block.uri);
    } else if (block.type === "image" || block.type === "localImage") {
      total += 258;
    } else if (block.type === "audio") {
      total += 100;
    }
  }
  return total;
}

function estimateToolCallTokens(item: AgentToolCallItem): number {
  let contentTokens = 0;
  for (const entry of item.content) {
    if (entry.type === "content") {
      if (entry.content.type === "text") {
        contentTokens += estimateTokens(entry.content.text);
      } else if (entry.content.type === "resource") {
        const text =
          "text" in entry.content.resource
            ? entry.content.resource.text
            : entry.content.resource.uri;
        contentTokens += estimateTokens(text);
      }
    } else if (entry.type === "diff") {
      contentTokens +=
        estimateTokens(entry.path) +
        estimateTokens(entry.oldText ?? "") +
        estimateTokens(entry.newText);
    }
  }
  const headerTokens = estimateTokens(item.name || item.title || "");
  const inputTokens = safeJsonTokens(item.rawInput);
  const rawOutputTokens = safeJsonTokens(item.rawOutput);
  return headerTokens + inputTokens + Math.max(contentTokens, rawOutputTokens);
}

/** 估算最近一次压缩点之后仍在活跃上下文中的消息分项与最占空间的工具调用。 */
export function estimateActiveMessages(
  sessionState: AgentSessionState | undefined,
): ActiveMessagesEstimate {
  if (!sessionState || sessionState.turns.length === 0) {
    return {
      userTokens: 0,
      assistantTokens: 0,
      thoughtTokens: 0,
      toolTokens: 0,
      totalTokens: 0,
      hasCompactionBefore: false,
      topTools: [],
    };
  }

  const turns = sessionState.turns;
  const turnIndexById = new Map<string, number>();
  let explicitBoundary: { turnIndex: number; itemIndex: number } | undefined;

  turns.forEach((turn, turnIndex) => {
    turnIndexById.set(turn.id, turnIndex);
    turn.items.forEach((item, itemIndex) => {
      if (item.type === "compaction") {
        explicitBoundary = { turnIndex, itemIndex };
      }
    });
  });

  let implicitTurnIndex: number | undefined;
  const history = sessionState.usageHistory ?? [];
  for (let i = 1; i < history.length; i += 1) {
    const prev = history[i - 1];
    const curr = history[i];
    if (!prev || !curr || !looksCompactedUsage(prev.used, curr.used)) continue;
    const idx = turnIndexById.get(curr.turnId);
    if (idx !== undefined) implicitTurnIndex = idx;
  }

  let startTurnIndex = 0;
  let startItemIndex = 0;
  let hasCompactionBefore = countSessionCompactions(sessionState) > 0;

  if (
    implicitTurnIndex !== undefined &&
    (!explicitBoundary || implicitTurnIndex > explicitBoundary.turnIndex)
  ) {
    startTurnIndex = implicitTurnIndex;
    startItemIndex = 0;
    hasCompactionBefore = true;
  } else if (explicitBoundary) {
    startTurnIndex = explicitBoundary.turnIndex;
    startItemIndex = explicitBoundary.itemIndex + 1;
    hasCompactionBefore = true;
  }

  let userTokens = 0;
  let replyTokens = 0;
  let thoughtTokens = 0;
  let toolTokens = 0;
  const tools: ContextToolBreakdownItem[] = [];

  for (let t = startTurnIndex; t < turns.length; t += 1) {
    const turn = turns[t];
    if (!turn) continue;
    const firstItem = t === startTurnIndex ? startItemIndex : 0;
    for (let i = firstItem; i < turn.items.length; i += 1) {
      const item = turn.items[i];
      if (!item) continue;
      switch (item.type) {
        case "userMessage":
          userTokens += estimateUserBlockTokens(item);
          break;
        case "thought":
          thoughtTokens += estimateTokens(item.text);
          break;
        case "agentMessage": {
          if (item.text) {
            replyTokens += estimateTokens(item.text);
          } else {
            for (const block of item.blocks) {
              if (block.type === "text") replyTokens += estimateTokens(block.text);
            }
          }
          break;
        }
        case "toolCall": {
          const tokens = estimateToolCallTokens(item);
          toolTokens += tokens;
          if (tokens > 0) {
            const fallbackLabel = translate("plugins.context.toolCallFallback");
            tools.push({
              toolCallId: item.toolCallId,
              name: item.name || item.title || fallbackLabel,
              title: item.title || item.name || fallbackLabel,
              tokens,
            });
          }
          break;
        }
        case "plan":
          replyTokens += safeJsonTokens(item.entries);
          break;
        case "compaction":
        case "notice":
          break;
      }
    }
  }

  tools.sort((a, b) => b.tokens - a.tokens);
  const assistantTokens = replyTokens + thoughtTokens;
  const totalTokens = userTokens + assistantTokens + toolTokens;

  return {
    userTokens,
    assistantTokens,
    thoughtTokens,
    toolTokens,
    totalTokens,
    hasCompactionBefore,
    topTools: tools.slice(0, MAX_TOP_TOOLS),
  };
}

/**
 * 估算 CLI 黑盒部分（系统提示词、内置工具与内部插件定义）的基线 Token：
 * - 未压缩且处于会话早期时，直接用 `used - 静态已知项 - 消息估算` 实测并供外部缓存；
 * - 长对话或历史会话无缓存时按预设上限裁剪，避免把消息分词误差归进系统提示。
 */
export function resolveSystemBaselineTokens({
  presetId,
  used,
  knownStaticTokens,
  messageEstimateTokens,
  turnCount,
  compactionCount,
  cachedBaseline,
}: {
  presetId?: AgentPresetId;
  used: number;
  knownStaticTokens: number;
  messageEstimateTokens: number;
  turnCount: number;
  compactionCount: number;
  cachedBaseline?: number;
}): { tokens: number; calibratedBaseline?: number } {
  const safeUsed = Math.max(0, Math.round(used));
  const residual = safeUsed - knownStaticTokens - messageEstimateTokens;
  const isEarlyUncompacted =
    compactionCount === 0 &&
    (turnCount <= EARLY_CALIBRATION_MAX_TURNS ||
      messageEstimateTokens <= EARLY_CALIBRATION_MAX_MESSAGE_TOKENS);

  if (isEarlyUncompacted && residual > 0 && residual <= MAX_CALIBRATED_SYSTEM_TOKENS) {
    const rounded = Math.round(residual);
    return { tokens: rounded, calibratedBaseline: rounded };
  }

  if (cachedBaseline !== undefined && cachedBaseline > 0) {
    return { tokens: Math.min(safeUsed, Math.round(cachedBaseline)) };
  }

  const cap = SYSTEM_BASELINE_CAP_BY_PRESET[presetId ?? "custom"] ?? 8_000;
  if (residual > 0) {
    return { tokens: Math.min(safeUsed, cap, Math.round(residual)) };
  }

  // 长会话无缓存且本地消息估算偏高导致 residual <= 0 时，只要实际占用明显大于静态+系统基线，
  // 仍给出该 Agent 的典型系统开销兜底，避免长会话里「系统与内置工具」显示为 0。
  if (safeUsed >= knownStaticTokens + cap * 2) {
    return { tokens: cap };
  }

  return { tokens: 0 };
}

/**
 * 生成上下文窗口详细拆解（锚定 Agent 上报的真实 `used` 与 `size`，保证分项之和严格守恒）。
 */
export function buildContextWindowBreakdown({
  sessionState,
  contextBudget,
  presetId,
  cachedSystemBaseline,
}: {
  sessionState: AgentSessionState | undefined;
  contextBudget?: ContextBudgetSnapshot | null;
  presetId?: AgentPresetId;
  cachedSystemBaseline?: number;
}): ContextWindowBreakdown | null {
  const usage = sessionState?.usage;
  if (!usage || usage.size <= 0) return null;

  const used = Math.max(0, Math.round(usage.used));
  const size = Math.max(1, Math.round(usage.size));
  const remaining = Math.max(0, size - used);
  const percentExact = clampExactPercent((used / size) * 100);
  const remainingPercentExact = Number(Math.max(0, 100 - percentExact).toFixed(1));
  const compactionCount = countSessionCompactions(sessionState);

  const filteredRules = filterContextRulesForPreset(contextBudget?.rules.items ?? [], presetId);
  const rawRules = filteredRules.enabledTokens;
  const rawSkills = Math.max(0, Math.round(contextBudget?.skills.totalTokens ?? 0));
  const rawMcp = Math.max(0, Math.round(contextBudget?.mcp.totalTokens ?? 0));
  const knownStatic = rawRules + rawSkills + rawMcp;

  const messageEst = estimateActiveMessages(sessionState);
  const systemRes = resolveSystemBaselineTokens({
    presetId,
    used,
    knownStaticTokens: knownStatic,
    messageEstimateTokens: messageEst.totalTokens,
    turnCount: sessionState.turns.length,
    compactionCount,
    cachedBaseline: cachedSystemBaseline,
  });
  const rawSystem = systemRes.tokens;
  const fixedTotal = rawSystem + knownStatic;

  let messagesTokens: number;
  let systemTokens: number;
  let rulesTokens: number;
  let skillsTokens: number;
  let mcpTokens: number;

  if (used >= fixedTotal) {
    messagesTokens = used - fixedTotal;
    systemTokens = rawSystem;
    rulesTokens = rawRules;
    skillsTokens = rawSkills;
    mcpTokens = rawMcp;
  } else {
    const weights = [messageEst.totalTokens, rawSystem, rawRules, rawSkills, rawMcp];
    const [m, sys, r, s, mcp] = allocateProportionally(used, weights);
    messagesTokens = m ?? 0;
    systemTokens = sys ?? 0;
    rulesTokens = r ?? 0;
    skillsTokens = s ?? 0;
    mcpTokens = mcp ?? 0;
  }

  let detailUser = 0;
  let detailAssistant = 0;
  let detailTool = 0;
  let detailCompactedSummary = 0;

  if (messagesTokens > 0) {
    if (messageEst.hasCompactionBefore) {
      if (messagesTokens > messageEst.totalTokens) {
        detailUser = messageEst.userTokens;
        detailAssistant = messageEst.assistantTokens;
        detailTool = messageEst.toolTokens;
        detailCompactedSummary = messagesTokens - messageEst.totalTokens;
      } else {
        const [u, a, t] = allocateProportionally(messagesTokens, [
          messageEst.userTokens,
          messageEst.assistantTokens,
          messageEst.toolTokens,
        ]);
        detailUser = u ?? 0;
        detailAssistant = a ?? 0;
        detailTool = t ?? 0;
      }
    } else if (messageEst.totalTokens > 0) {
      const [u, a, t] = allocateProportionally(messagesTokens, [
        messageEst.userTokens,
        messageEst.assistantTokens,
        messageEst.toolTokens,
      ]);
      detailUser = u ?? 0;
      detailAssistant = a ?? 0;
      detailTool = t ?? 0;
    } else {
      detailAssistant = messagesTokens;
    }
  }

  const pct = (tokens: number) => clampExactPercent((tokens / size) * 100);
  const categories: ContextWindowCategory[] = [
    {
      id: "messages",
      label: translate("plugins.context.cat.messages"),
      tokens: messagesTokens,
      percent: pct(messagesTokens),
      estimated: true,
      drillable: true,
    },
    {
      id: "system",
      label: translate("plugins.context.cat.system"),
      tokens: systemTokens,
      percent: pct(systemTokens),
      estimated: true,
      drillable: false,
    },
    {
      id: "rules",
      label: translate("plugins.context.cat.rules"),
      tokens: rulesTokens,
      percent: pct(rulesTokens),
      estimated: true,
      drillable: true,
    },
    {
      id: "skills",
      label: translate("plugins.context.cat.skills"),
      tokens: skillsTokens,
      percent: pct(skillsTokens),
      estimated: true,
      drillable: true,
    },
    {
      id: "mcp",
      label: translate("plugins.context.cat.mcp"),
      tokens: mcpTokens,
      percent: pct(mcpTokens),
      estimated: true,
      drillable: true,
    },
    {
      id: "remaining",
      label: translate("plugins.context.cat.remaining"),
      tokens: remaining,
      percent: remainingPercentExact,
      estimated: false,
      drillable: false,
    },
  ];

  return {
    used,
    size,
    remaining,
    percentExact,
    remainingPercentExact,
    compactionCount,
    ...(systemRes.calibratedBaseline !== undefined
      ? { calibratedSystemBaseline: systemRes.calibratedBaseline }
      : {}),
    categories,
    messagesDetail: {
      userTokens: detailUser,
      assistantTokens: detailAssistant,
      toolTokens: detailTool,
      compactedSummaryTokens: detailCompactedSummary,
      topTools: messageEst.topTools,
    },
    rulesDetail: filteredRules.items,
    skillsDetail: {
      totalCount: contextBudget?.skills.totalCount ?? 0,
      enabledCount: contextBudget?.skills.enabledCount ?? 0,
      includedCount: contextBudget?.skills.includedCount ?? 0,
      truncatedCount: contextBudget?.skills.truncatedCount ?? 0,
      items: contextBudget?.skills.items ?? [],
    },
    mcpDetail: {
      enabledServerCount: contextBudget?.mcp.enabledServerCount ?? 0,
      probedEnabledServerCount: contextBudget?.mcp.probedEnabledServerCount ?? 0,
      unprobedEnabledServerCount: contextBudget?.mcp.unprobedEnabledServerCount ?? 0,
      totalToolCount: contextBudget?.mcp.totalToolCount ?? 0,
      servers: contextBudget?.mcp.servers ?? [],
    },
  };
}
