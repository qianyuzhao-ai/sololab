import {
  type AgentPromptInput,
  type AvailableCommand,
  type ContentBlock,
  MEMORY_TAG_OPEN,
  type PlanEntry,
  type PromptResponse,
  type SessionConfigOption,
  type SessionModeState,
  type SessionUpdate,
  SKILL_INVOKE_TAG_OPEN,
  SKILLS_TAG_OPEN,
  type StopReason,
  stripInjectedMemoryText,
  stripInjectedSkillsText,
  type ToolCallContent,
  type ToolCallLocation,
  type ToolCallStatus,
  type ToolKind,
  type UsageUpdate,
} from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";
import { toolLabel } from "../tool-labels.ts";
import { stripInjectedMentionsText } from "./agent-mentions.ts";
import { stripLocalAttachmentsText } from "./local-attachments.ts";

export type SessionTurnImages = {
  turnIndex: number;
  signature: string;
  paths: string[];
};

export type AgentUserItem = {
  id: string;
  type: "userMessage";
  blocks: AgentPromptInput[];
  /** 重放合并分片时保留原始文本，避免跨分片的 `<sololab_memory>` 闭合标签残留。 */
  rawBlocks?: AgentPromptInput[];
};

export type AgentThoughtItem = {
  id: string;
  type: "thought";
  text: string;
  messageId?: string | null;
  startedAtMs?: number;
  completedAtMs?: number;
};

export type AgentMessageItem = {
  id: string;
  type: "agentMessage";
  text: string;
  blocks: ContentBlock[];
  messageId?: string | null;
  startedAtMs?: number;
  completedAtMs?: number;
};

export type AgentToolCallItem = {
  id: string;
  type: "toolCall";
  toolCallId: string;
  title: string;
  name?: string | null;
  kind?: ToolKind;
  status: ToolCallStatus;
  content: ToolCallContent[];
  locations: ToolCallLocation[];
  rawInput?: unknown;
  rawOutput?: unknown;
  startedAtMs?: number;
  completedAtMs?: number;
};

export type AgentPlanItem = {
  id: string;
  type: "plan";
  entries: PlanEntry[];
};

export type AgentCompactionItem = {
  id: string;
  type: "compaction";
  summary?: string;
};

export type AgentNoticeItem = {
  id: string;
  type: "notice";
  severity: string;
  message: string;
};

export type AgentTimelineItem =
  | AgentUserItem
  | AgentThoughtItem
  | AgentMessageItem
  | AgentToolCallItem
  | AgentPlanItem
  | AgentCompactionItem
  | AgentNoticeItem;

export type AgentTurnStatus = "inProgress" | "completed" | "cancelled" | "failed";

export type AgentTurn = {
  id: string;
  status: AgentTurnStatus;
  stopReason?: StopReason;
  error?: string;
  startedAtMs?: number;
  completedAtMs?: number;
  usage?: PromptResponse["usage"];
  /** 仅标记本地刚乐观插入的用户消息，避免服务端如果回显 user_message_chunk 时重复显示。 */
  localEchoPending?: boolean;
  /** 标记由本次进程实时发起的轮次，用于后台异步唤醒追加内容时顺延轮次完成时间。 */
  live?: boolean;
  items: AgentTimelineItem[];
};

export type AgentUsagePoint = {
  turnId: string;
  used: number;
  size: number;
};

export type AgentTierInfo = {
  name: string;
  id?: string;
};

export type AcpSubagentStateKind = "running" | "idle" | "requires_action" | "unknown";

/** ACP 原生 `subagent_update` 推送的子智能体会话快照（按 sessionId 索引）。 */
export type AcpSubagentSnapshot = {
  sessionId: string;
  title?: string;
  description?: string;
  state?: AcpSubagentStateKind;
  stopReason?: string;
  errorMessage?: string;
  cwd?: string;
  canCancel?: boolean;
  updatedAtMs?: number;
};

export type AgentSessionState = {
  turns: AgentTurn[];
  title?: string;
  updatedAt?: string;
  configOptions: SessionConfigOption[];
  modes: SessionModeState | null;
  tier: AgentTierInfo | null;
  availableCommands: AvailableCommand[];
  usage: UsageUpdate | null;
  usageHistory: AgentUsagePoint[];
  /** 父会话收到的 ACP 原生子智能体会话快照（可选，兼容旧快照）。 */
  subagents?: Record<string, AcpSubagentSnapshot>;
  nextSeq: number;
  /** 是否已完成过一次 session/load 或由本次运行新建。切回已加载会话时直接复用内存状态。 */
  hydrated?: boolean;
  /** session/load 成功但服务端重放了 0 条历史消息（如旧版外部导入空壳会话）。 */
  emptyHistory?: boolean;
};

const MAX_USAGE_HISTORY = 200;

export function extractAgentTier(
  meta: Record<string, unknown> | null | undefined,
): AgentTierInfo | null {
  if (!meta || typeof meta !== "object") return null;
  const antigravity = (meta as { antigravity?: unknown }).antigravity;
  if (!antigravity || typeof antigravity !== "object") return null;
  const tier = (antigravity as { tier?: unknown }).tier;
  if (!tier || typeof tier !== "object") return null;
  const name = (tier as { name?: unknown }).name;
  const id = (tier as { id?: unknown }).id;
  if (typeof name !== "string" || !name.trim()) return null;
  return { name: name.trim(), id: typeof id === "string" ? id : undefined };
}

export function createSessionState(init?: {
  title?: string;
  updatedAt?: string;
  configOptions?: SessionConfigOption[] | null;
  modes?: SessionModeState | null;
  meta?: Record<string, unknown> | null;
  hydrated?: boolean;
}): AgentSessionState {
  return {
    turns: [],
    title: init?.title,
    updatedAt: init?.updatedAt,
    configOptions: init?.configOptions ? [...init.configOptions] : [],
    modes: init?.modes ?? null,
    tier: extractAgentTier(init?.meta),
    availableCommands: [],
    usage: null,
    usageHistory: [],
    subagents: {},
    nextSeq: 1,
    hydrated: init?.hydrated ?? false,
    emptyHistory: false,
  };
}

/** 合并 newSession / loadSession / forkSession 返回的元数据，不丢已有对话。 */
export function applySessionMetadata(
  state: AgentSessionState,
  meta: {
    title?: string;
    updatedAt?: string;
    configOptions?: SessionConfigOption[] | null;
    modes?: SessionModeState | null;
    _meta?: Record<string, unknown> | null;
  },
): AgentSessionState {
  const tier = extractAgentTier(meta._meta) ?? state.tier;
  const nextTitle = state.title?.trim() ? state.title : meta.title;
  return {
    ...state,
    title: nextTitle,
    updatedAt: meta.updatedAt ?? state.updatedAt,
    configOptions: meta.configOptions ? [...meta.configOptions] : state.configOptions,
    modes: meta.modes !== undefined ? (meta.modes ?? null) : state.modes,
    tier,
  };
}

/** 在调用 session/load 之前清空旧时间线，准备接收完整的重放流。 */
export function resetSessionTimeline(state: AgentSessionState): AgentSessionState {
  return {
    ...state,
    turns: [],
    usageHistory: [],
    subagents: {},
    nextSeq: 1,
    hydrated: false,
    emptyHistory: false,
  };
}

function inferTurnBoundsFromItems(items: readonly AgentTimelineItem[]): {
  startedAtMs?: number;
  completedAtMs?: number;
} {
  let minStart: number | undefined;
  let maxEnd: number | undefined;
  for (const item of items) {
    if (item.type !== "thought" && item.type !== "toolCall" && item.type !== "agentMessage") {
      continue;
    }
    const start = item.startedAtMs ?? item.completedAtMs;
    const end = item.completedAtMs ?? item.startedAtMs;
    if (start != null && (minStart === undefined || start < minStart)) minStart = start;
    if (end != null && (maxEnd === undefined || end > maxEnd)) maxEnd = end;
  }
  return { startedAtMs: minStart, completedAtMs: maxEnd };
}

function userPromptSignature(turn: AgentTurn): string {
  const user = turn.items.find((item): item is AgentUserItem => item.type === "userMessage");
  if (!user) return "";
  const joined = user.blocks
    .filter((block): block is Extract<AgentPromptInput, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  if (!joined) return "";
  const cleaned = stripLocalAttachmentsText(
    stripInjectedMentionsText(stripInjectedSkillsText(stripInjectedMemoryText(joined))),
  );
  return cleaned.replace(/\s+/g, " ").trim();
}

function isImagePromptBlock(
  block: AgentPromptInput,
): block is Extract<AgentPromptInput, { type: "localImage" | "image" }> {
  return block.type === "localImage" || block.type === "image";
}

function hasImagePromptBlocks(blocks: readonly AgentPromptInput[]): boolean {
  return blocks.some(isImagePromptBlock);
}

/** 提取会话中各轮用户消息附带的本地图片路径，供重启或 `session/load` 重放后还原预览。 */
export function extractSessionSentImages(state: AgentSessionState): SessionTurnImages[] {
  const records: SessionTurnImages[] = [];
  for (let turnIndex = 0; turnIndex < state.turns.length; turnIndex += 1) {
    const turn = state.turns[turnIndex];
    if (!turn) continue;
    const paths: string[] = [];
    const seen = new Set<string>();
    for (const item of turn.items) {
      if (item.type !== "userMessage") continue;
      for (const block of item.blocks) {
        if (block.type !== "localImage" || !block.path.trim()) continue;
        const normalized = block.path.trim();
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        paths.push(normalized);
      }
    }
    if (paths.length > 0) {
      records.push({
        turnIndex,
        signature: userPromptSignature(turn),
        paths,
      });
    }
  }
  return records;
}

/**
 * 将本地持久化的用户发送图片路径还原到 `session/load` 重放结果中。
 * 部分 ACP Agent（如 `agy acp`）重放历史时只回放用户文本不回放图片块；
 * 若服务端已经回放了图片块（如 Pi），则保持原样不重复追加。
 */
export function restoreSessionSentImages(
  state: AgentSessionState,
  saved: readonly SessionTurnImages[],
): AgentSessionState {
  if (saved.length === 0 || state.turns.length === 0) return state;
  const usedTurnIndices = new Set<number>();
  const additionsByTurn = new Map<number, string[]>();

  for (const record of saved) {
    if (record.paths.length === 0) continue;
    let matchedIndex = -1;
    const direct = state.turns[record.turnIndex];
    if (
      direct &&
      !usedTurnIndices.has(record.turnIndex) &&
      userPromptSignature(direct) === record.signature
    ) {
      matchedIndex = record.turnIndex;
    } else if (record.signature) {
      matchedIndex = state.turns.findIndex(
        (candidate, idx) =>
          !usedTurnIndices.has(idx) && userPromptSignature(candidate) === record.signature,
      );
    } else if (direct && !usedTurnIndices.has(record.turnIndex)) {
      const hasUser = direct.items.some((item) => item.type === "userMessage");
      if (!hasUser) matchedIndex = record.turnIndex;
    }
    if (matchedIndex < 0) continue;
    usedTurnIndices.add(matchedIndex);
    additionsByTurn.set(matchedIndex, record.paths);
  }

  if (additionsByTurn.size === 0) return state;

  let changed = false;
  const turns = state.turns.map((turn, index) => {
    const paths = additionsByTurn.get(index);
    if (!paths || paths.length === 0) return turn;
    const userIndex = turn.items.findIndex((item) => item.type === "userMessage");
    const imageBlocks: AgentPromptInput[] = paths.map((path) => ({ type: "localImage", path }));
    if (userIndex < 0) {
      changed = true;
      const syntheticUser: AgentUserItem = {
        id: `${turn.id}-user-restored`,
        type: "userMessage",
        blocks: imageBlocks,
      };
      return {
        ...turn,
        items: [syntheticUser, ...turn.items],
      };
    }
    const existingUser = turn.items[userIndex] as AgentUserItem;
    if (hasImagePromptBlocks(existingUser.blocks)) {
      return turn;
    }
    changed = true;
    const updatedUser: AgentUserItem = {
      ...existingUser,
      blocks: [...existingUser.blocks, ...imageBlocks],
      ...(existingUser.rawBlocks ? { rawBlocks: [...existingUser.rawBlocks, ...imageBlocks] } : {}),
    };
    return {
      ...turn,
      items: turn.items.map((item, idx) => (idx === userIndex ? updatedUser : item)),
    };
  });

  return changed ? { ...state, turns } : state;
}

/** loadSession 完成后把重放出来的未收尾轮次标记为 completed，补全可推导的时间范围并标记已加载。 */
export function finishSessionReplay(state: AgentSessionState): AgentSessionState {
  return {
    ...state,
    hydrated: true,
    emptyHistory: state.turns.length === 0,
    turns: state.turns.map((turn) => {
      const inferred =
        turn.startedAtMs === undefined || turn.completedAtMs === undefined
          ? inferTurnBoundsFromItems(turn.items)
          : undefined;
      const startedAtMs = turn.startedAtMs ?? inferred?.startedAtMs;
      const completedAtMs = turn.completedAtMs ?? inferred?.completedAtMs;
      return {
        ...turn,
        status: turn.status === "inProgress" ? "completed" : turn.status,
        ...(startedAtMs !== undefined ? { startedAtMs } : {}),
        ...(completedAtMs !== undefined ? { completedAtMs } : {}),
        localEchoPending: undefined,
        live: undefined,
      };
    }),
  };
}

/**
 * 将本地已记录的轮次耗时与消息完成时间合并回 `session/load` 重放结果。
 * 标准 ACP `session/load` 重放流不带每轮起止时间戳，合并后重启或切回会话不会丢失总耗时。
 */
export function preserveReplayTimings(
  state: AgentSessionState,
  previous?: AgentSessionState,
): AgentSessionState {
  if (!previous?.turns.length || !state.turns.length) return state;
  const usedIndices = new Set<number>();
  const turns = state.turns.map((turn, index) => {
    const signature = userPromptSignature(turn);
    let matchedIndex = -1;
    const direct = previous.turns[index];
    if (direct && !usedIndices.has(index) && userPromptSignature(direct) === signature) {
      matchedIndex = index;
    } else if (signature) {
      matchedIndex = previous.turns.findIndex(
        (candidate, idx) => !usedIndices.has(idx) && userPromptSignature(candidate) === signature,
      );
    }
    if (matchedIndex < 0) return turn;
    usedIndices.add(matchedIndex);
    const prevTurn = previous.turns[matchedIndex] as AgentTurn;

    const prevTools = new Map<string, AgentToolCallItem>();
    const prevMessages: AgentMessageItem[] = [];
    const prevThoughts: AgentThoughtItem[] = [];
    const prevUserImages: AgentPromptInput[] = [];
    for (const entry of prevTurn.items) {
      if (entry.type === "toolCall") prevTools.set(entry.toolCallId, entry);
      else if (entry.type === "agentMessage") prevMessages.push(entry);
      else if (entry.type === "thought") prevThoughts.push(entry);
      else if (entry.type === "userMessage") {
        for (const block of entry.blocks) {
          if (isImagePromptBlock(block)) prevUserImages.push(block);
        }
      }
    }
    let msgIdx = 0;
    let thoughtIdx = 0;
    let restoredUserImages = false;
    const items = turn.items.map((item) => {
      if (item.type === "userMessage") {
        if (
          restoredUserImages ||
          prevUserImages.length === 0 ||
          hasImagePromptBlocks(item.blocks)
        ) {
          return item;
        }
        restoredUserImages = true;
        return {
          ...item,
          blocks: [...item.blocks, ...prevUserImages],
          ...(item.rawBlocks ? { rawBlocks: [...item.rawBlocks, ...prevUserImages] } : {}),
        };
      }
      if (item.type === "toolCall") {
        const prev = prevTools.get(item.toolCallId);
        if (!prev) return item;
        return {
          ...item,
          startedAtMs: item.startedAtMs ?? prev.startedAtMs,
          completedAtMs: item.completedAtMs ?? prev.completedAtMs,
        };
      }
      if (item.type === "agentMessage") {
        const prev = prevMessages[msgIdx++];
        if (!prev) return item;
        return {
          ...item,
          startedAtMs: item.startedAtMs ?? prev.startedAtMs,
          completedAtMs: item.completedAtMs ?? prev.completedAtMs,
        };
      }
      if (item.type === "thought") {
        const prev = prevThoughts[thoughtIdx++];
        if (!prev) return item;
        return {
          ...item,
          startedAtMs: item.startedAtMs ?? prev.startedAtMs,
          completedAtMs: item.completedAtMs ?? prev.completedAtMs,
        };
      }
      return item;
    });

    return {
      ...turn,
      startedAtMs: turn.startedAtMs ?? prevTurn.startedAtMs,
      completedAtMs: turn.completedAtMs ?? prevTurn.completedAtMs,
      usage: turn.usage ?? prevTurn.usage,
      items,
    };
  });
  return { ...state, turns };
}

/** 用户发出一条 prompt 时，乐观创建新一轮对话。 */
export function startLocalTurn(
  state: AgentSessionState,
  input: { id: string; blocks: AgentPromptInput[]; startedAtMs?: number },
): AgentSessionState {
  const startedAtMs = input.startedAtMs ?? Date.now();
  const userItem: AgentUserItem = {
    id: `${input.id}-user`,
    type: "userMessage",
    blocks: input.blocks,
  };
  const turn: AgentTurn = {
    id: input.id,
    status: "inProgress",
    startedAtMs,
    localEchoPending: true,
    live: true,
    items: [userItem],
  };
  return {
    ...state,
    hydrated: true,
    emptyHistory: false,
    turns: [...state.turns, turn],
  };
}

function extractTurnUsage(response: PromptResponse): PromptResponse["usage"] | undefined {
  if (response.usage) return response.usage;
  const meta = response._meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return undefined;
  const rawUsage =
    meta.usage && typeof meta.usage === "object" && !Array.isArray(meta.usage)
      ? (meta.usage as Record<string, unknown>)
      : (meta as Record<string, unknown>);
  const num = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
  const inputTokens = num(rawUsage.inputTokens);
  const outputTokens = num(rawUsage.outputTokens);
  const totalTokens = num(rawUsage.totalTokens);
  const cachedReadTokens = num(rawUsage.cachedReadTokens);
  const cachedWriteTokens = num(rawUsage.cacheCreationTokens ?? rawUsage.cachedWriteTokens);
  const thoughtTokens = num(rawUsage.reasoningTokens ?? rawUsage.thoughtTokens);
  if (totalTokens <= 0 && inputTokens <= 0 && outputTokens <= 0) return undefined;
  return {
    inputTokens,
    outputTokens,
    totalTokens: totalTokens || inputTokens + outputTokens,
    ...(cachedReadTokens > 0 ? { cachedReadTokens } : {}),
    ...(cachedWriteTokens > 0 ? { cachedWriteTokens } : {}),
    ...(thoughtTokens > 0 ? { thoughtTokens } : {}),
  };
}

/** session/prompt 结束（或失败/取消）时收尾当前轮次。 */
export function finishLocalTurn(
  state: AgentSessionState,
  turnId: string,
  outcome:
    | { ok: true; response: PromptResponse; completedAtMs?: number }
    | { ok: false; error: string; cancelled?: boolean; completedAtMs?: number },
): AgentSessionState {
  const completedAtMs = outcome.completedAtMs ?? Date.now();
  return {
    ...state,
    turns: state.turns.map((turn) => {
      if (turn.id !== turnId) return turn;
      const items = turn.items.map((item) =>
        (item.type === "agentMessage" || item.type === "thought" || item.type === "toolCall") &&
        item.completedAtMs === undefined
          ? { ...item, completedAtMs }
          : item,
      );
      if (outcome.ok) {
        const status: AgentTurnStatus =
          outcome.response.stopReason === "cancelled" ? "cancelled" : "completed";
        return {
          ...turn,
          status,
          stopReason: outcome.response.stopReason,
          usage: extractTurnUsage(outcome.response) ?? turn.usage,
          completedAtMs,
          localEchoPending: undefined,
          items,
        };
      }
      return {
        ...turn,
        status: outcome.cancelled ? "cancelled" : "failed",
        error: outcome.cancelled ? undefined : outcome.error,
        completedAtMs,
        localEchoPending: undefined,
        items,
      };
    }),
  };
}

function textOfBlock(block: ContentBlock): string {
  if (block.type === "text") return block.text;
  if (block.type === "resource" && "text" in block.resource) return block.resource.text;
  return "";
}

function appendContentBlock(
  blocks: AgentPromptInput[],
  incoming: ContentBlock,
): AgentPromptInput[] {
  const last = blocks.at(-1);
  if (incoming.type === "text" && last?.type === "text") {
    return [...blocks.slice(0, -1), { ...last, text: last.text + incoming.text }];
  }
  return [...blocks, incoming];
}

function appendReplyBlock(blocks: ContentBlock[], incoming: ContentBlock): ContentBlock[] {
  const last = blocks.at(-1);
  if (incoming.type === "text" && last?.type === "text") {
    return [...blocks.slice(0, -1), { ...last, text: last.text + incoming.text }];
  }
  return [...blocks, incoming];
}

function sanitizeUserBlocks(blocks: AgentPromptInput[]): AgentPromptInput[] {
  const result: AgentPromptInput[] = [];
  for (const block of blocks) {
    if (block.type !== "text") {
      result.push(block);
      continue;
    }
    const cleaned = stripInjectedSkillsText(stripInjectedMemoryText(block.text));
    if (
      !cleaned &&
      (block.text.includes(MEMORY_TAG_OPEN) ||
        block.text.includes(SKILLS_TAG_OPEN) ||
        block.text.includes(SKILL_INVOKE_TAG_OPEN))
    ) {
      continue;
    }
    result.push(cleaned === block.text ? block : { ...block, text: cleaned });
  }
  return result;
}

function resolveToolTitle(
  title: string | null | undefined,
  name: string | null | undefined,
): string {
  const rawName = name?.trim() ?? "";
  const rawTitle = title?.trim() ?? "";
  if (!rawTitle || rawTitle === rawName || /^(?:mcp__?|sololab_)/i.test(rawTitle)) {
    if (rawName) {
      const labeled = toolLabel(rawName);
      if (labeled !== rawName) return labeled;
    }
    if (rawTitle) {
      const labeled = toolLabel(rawTitle);
      if (labeled !== rawTitle) return labeled;
    }
  }
  return rawTitle || (rawName ? toolLabel(rawName) : "") || t("coding.tool.fallbackTitle");
}

const CREATED_AT_RE = /Created At:\s*(\d{4}-\d{2}-\d{2}T[^\s\r\n]+)/;
const COMPLETED_AT_RE = /Completed At:\s*(\d{4}-\d{2}-\d{2}T[^\s\r\n]+)/;
const LOCAL_TIME_META_RE = /The current local time is:\s*(\d{4}-\d{2}-\d{2}T[^\s<\r\n]+)/;

function parseTimestampMs(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value >= 1e12 ? value : value >= 1e9 ? value * 1000 : undefined;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function extractMetaTimeRange(
  updateMeta: unknown,
  notificationMeta?: unknown,
): { startedAtMs?: number; completedAtMs?: number } {
  let startedAtMs: number | undefined;
  let completedAtMs: number | undefined;
  for (const candidate of [updateMeta, notificationMeta]) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const record = candidate as Record<string, unknown>;
    startedAtMs ??=
      parseTimestampMs(record.startedAt) ??
      parseTimestampMs(record.createdAt) ??
      parseTimestampMs(record.timestamp) ??
      parseTimestampMs(record.time);
    completedAtMs ??=
      parseTimestampMs(record.completedAt) ??
      parseTimestampMs(record.updatedAt) ??
      parseTimestampMs(record.timestamp);
  }
  return { startedAtMs, completedAtMs };
}

function extractToolContentTimeRange(
  content?: readonly ToolCallContent[] | null,
  rawOutput?: unknown,
): { startedAtMs?: number; completedAtMs?: number } {
  const texts: string[] = [];
  if (content) {
    for (const entry of content) {
      if (entry.type === "content" && entry.content.type === "text" && entry.content.text) {
        texts.push(entry.content.text);
      }
    }
  }
  if (typeof rawOutput === "string" && rawOutput) texts.push(rawOutput);
  let startedAtMs: number | undefined;
  let completedAtMs: number | undefined;
  for (const text of texts) {
    if (startedAtMs === undefined) {
      const m = CREATED_AT_RE.exec(text);
      if (m?.[1]) startedAtMs = parseTimestampMs(m[1]);
    }
    if (completedAtMs === undefined) {
      const m = COMPLETED_AT_RE.exec(text);
      if (m?.[1]) completedAtMs = parseTimestampMs(m[1]);
    }
  }
  return { startedAtMs, completedAtMs };
}

function extractUserBlocksTimestamp(blocks: readonly AgentPromptInput[]): number | undefined {
  for (const block of blocks) {
    if (block.type !== "text") continue;
    const match = LOCAL_TIME_META_RE.exec(block.text);
    if (match?.[1]) {
      const ts = parseTimestampMs(match[1]);
      if (ts !== undefined) return ts;
    }
  }
  return undefined;
}

function ensureActiveTurn(
  state: AgentSessionState,
  startedAtMs: number | undefined,
): {
  turns: AgentTurn[];
  index: number;
  nextSeq: number;
} {
  if (state.turns.length > 0) {
    return { turns: state.turns, index: state.turns.length - 1, nextSeq: state.nextSeq };
  }
  const seq = state.nextSeq;
  const turn: AgentTurn = {
    id: `turn-${seq}`,
    status: "completed",
    ...(startedAtMs !== undefined ? { startedAtMs } : {}),
    items: [],
  };
  return { turns: [turn], index: 0, nextSeq: seq + 1 };
}

function recordUsageHistory(
  history: AgentUsagePoint[],
  turnId: string,
  used: number,
  size: number,
): AgentUsagePoint[] {
  const entry: AgentUsagePoint = { turnId, used, size };
  const index = history.findIndex((item) => item.turnId === turnId);
  const next =
    index >= 0 ? history.map((item, i) => (i === index ? entry : item)) : [...history, entry];
  return next.slice(-MAX_USAGE_HISTORY);
}

/**
 * 将一条 ACP `session/update` 通知规约到会话状态。
 * 既用于实时流式输出，也用于 `session/load` 历史重放。
 */
export function applySessionUpdate(
  state: AgentSessionState,
  update: SessionUpdate,
  nowMs = Date.now(),
  notificationMeta?: Record<string, unknown> | null,
): AgentSessionState {
  const isLive = Boolean(state.hydrated);
  const metaTimes = extractMetaTimeRange((update as { _meta?: unknown })._meta, notificationMeta);
  const eventStartMs = metaTimes.startedAtMs ?? (isLive ? nowMs : undefined);
  const eventEndMs = metaTimes.completedAtMs ?? (isLive ? nowMs : undefined);

  switch (update.sessionUpdate) {
    case "user_message_chunk": {
      const lastTurn = state.turns.at(-1);
      // 本地乐观插入的这一轮还没收到任何 agent 输出：如果服务端回显 user_message_chunk，则忽略重复文本。
      if (lastTurn?.localEchoPending && lastTurn.status === "inProgress") {
        return state;
      }
      // 重放场景下，上一轮只有 userMessage 且还没出现任何助手项时，把连续分片合并到同一条用户消息。
      const lastItem = lastTurn?.items.at(-1);
      if (lastTurn && lastTurn.items.length === 1 && lastItem?.type === "userMessage") {
        const nextRawBlocks = appendContentBlock(
          lastItem.rawBlocks ?? lastItem.blocks,
          update.content,
        );
        const sanitizedBlocks = sanitizeUserBlocks(nextRawBlocks);
        if (sanitizedBlocks.length === 0) {
          return {
            ...state,
            turns: state.turns.slice(0, -1),
          };
        }
        const promptTs = extractUserBlocksTimestamp(nextRawBlocks) ?? metaTimes.startedAtMs;
        const updatedItem: AgentUserItem = {
          ...lastItem,
          blocks: sanitizedBlocks,
          rawBlocks: nextRawBlocks,
        };
        const updatedTurn: AgentTurn = {
          ...lastTurn,
          ...(lastTurn.startedAtMs === undefined && promptTs !== undefined
            ? { startedAtMs: promptTs }
            : {}),
          items: [updatedItem],
        };
        return {
          ...state,
          turns: [...state.turns.slice(0, -1), updatedTurn],
        };
      }
      const rawNewBlocks: AgentPromptInput[] = [update.content];
      const sanitizedNewBlocks = sanitizeUserBlocks(rawNewBlocks);
      if (sanitizedNewBlocks.length === 0) {
        return state;
      }
      const promptTs =
        extractUserBlocksTimestamp(rawNewBlocks) ??
        metaTimes.startedAtMs ??
        (isLive ? nowMs : undefined);
      // 否则开启新一轮，同时把前一轮收尾为 completed。
      const seq = state.nextSeq;
      const closedPrevious = state.turns.map((turn, idx) =>
        idx === state.turns.length - 1 && turn.status === "inProgress"
          ? {
              ...turn,
              status: "completed" as const,
              completedAtMs: turn.completedAtMs ?? eventEndMs,
              localEchoPending: undefined,
            }
          : turn,
      );
      const newTurn: AgentTurn = {
        id: `turn-${seq}`,
        status: "completed",
        ...(promptTs !== undefined ? { startedAtMs: promptTs } : {}),
        items: [
          {
            id: `item-${seq}-user`,
            type: "userMessage",
            blocks: sanitizedNewBlocks,
            rawBlocks: rawNewBlocks,
          },
        ],
      };
      return {
        ...state,
        turns: [...closedPrevious, newTurn],
        nextSeq: seq + 1,
      };
    }

    case "agent_thought_chunk": {
      const chunkText = textOfBlock(update.content);
      if (!chunkText) return state;
      const { turns, index, nextSeq } = ensureActiveTurn(state, eventStartMs);
      const turn = turns[index] as AgentTurn;
      const lastItem = turn.items.at(-1);
      let items: AgentTimelineItem[];
      let seq = nextSeq;
      if (
        lastItem?.type === "thought" &&
        (update.messageId == null || lastItem.messageId === update.messageId)
      ) {
        items = [
          ...turn.items.slice(0, -1),
          {
            ...lastItem,
            text: lastItem.text + chunkText,
            ...(lastItem.startedAtMs === undefined && eventStartMs !== undefined
              ? { startedAtMs: eventStartMs }
              : {}),
            ...(eventEndMs !== undefined ? { completedAtMs: eventEndMs } : {}),
          },
        ];
      } else {
        items = [
          ...turn.items,
          {
            id: `item-${seq}-thought`,
            type: "thought",
            text: chunkText,
            messageId: update.messageId,
            ...(eventStartMs !== undefined ? { startedAtMs: eventStartMs } : {}),
            ...(eventEndMs !== undefined ? { completedAtMs: eventEndMs } : {}),
          },
        ];
        seq += 1;
      }
      const extendLiveCompleted = Boolean(turn.live && turn.status !== "inProgress" && eventEndMs);
      const nextTurn: AgentTurn = {
        ...turn,
        ...(turn.startedAtMs === undefined && eventStartMs !== undefined
          ? { startedAtMs: eventStartMs }
          : {}),
        ...(extendLiveCompleted ? { completedAtMs: eventEndMs } : {}),
        localEchoPending: undefined,
        items,
      };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextSeq: seq,
      };
    }

    case "agent_message_chunk": {
      const chunkText = textOfBlock(update.content);
      const { turns, index, nextSeq } = ensureActiveTurn(state, eventStartMs);
      const turn = turns[index] as AgentTurn;
      const lastItem = turn.items.at(-1);
      const extendLiveCompleted = Boolean(turn.live && turn.status !== "inProgress" && eventEndMs);
      let items: AgentTimelineItem[];
      let seq = nextSeq;
      if (
        lastItem?.type === "agentMessage" &&
        (update.messageId == null || lastItem.messageId === update.messageId)
      ) {
        items = [
          ...turn.items.slice(0, -1),
          {
            ...lastItem,
            text: lastItem.text + chunkText,
            blocks: appendReplyBlock(lastItem.blocks, update.content),
            ...(lastItem.startedAtMs === undefined && eventStartMs !== undefined
              ? { startedAtMs: eventStartMs }
              : {}),
            ...(extendLiveCompleted || metaTimes.completedAtMs !== undefined
              ? { completedAtMs: metaTimes.completedAtMs ?? eventEndMs }
              : {}),
          },
        ];
      } else {
        items = [
          ...turn.items,
          {
            id: `item-${seq}-msg`,
            type: "agentMessage",
            text: chunkText,
            blocks: [update.content],
            messageId: update.messageId,
            ...(eventStartMs !== undefined ? { startedAtMs: eventStartMs } : {}),
            ...(extendLiveCompleted || metaTimes.completedAtMs !== undefined
              ? { completedAtMs: metaTimes.completedAtMs ?? eventEndMs }
              : {}),
          },
        ];
        seq += 1;
      }
      const nextTurn: AgentTurn = {
        ...turn,
        ...(turn.startedAtMs === undefined && eventStartMs !== undefined
          ? { startedAtMs: eventStartMs }
          : {}),
        ...(extendLiveCompleted ? { completedAtMs: eventEndMs } : {}),
        localEchoPending: undefined,
        items,
      };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextSeq: seq,
      };
    }

    case "tool_call": {
      const contentTimes = extractToolContentTimeRange(update.content, update.rawOutput);
      const toolStartMs = contentTimes.startedAtMs ?? eventStartMs;
      const status = update.status ?? "in_progress";
      const isDone = status === "completed" || status === "failed";
      const toolEndMs =
        contentTimes.completedAtMs ?? (isDone ? eventEndMs : metaTimes.completedAtMs);
      const { turns, index, nextSeq } = ensureActiveTurn(state, toolStartMs);
      const turn = turns[index] as AgentTurn;
      const existingIndex = turn.items.findIndex(
        (item) => item.type === "toolCall" && item.toolCallId === update.toolCallId,
      );
      const existing =
        existingIndex >= 0 ? (turn.items[existingIndex] as AgentToolCallItem) : undefined;
      const rawInput =
        update.rawInput !== undefined ? update.rawInput : (update as { args?: unknown }).args;
      const resolvedStartMs = existing?.startedAtMs ?? toolStartMs;
      const resolvedEndMs = toolEndMs ?? existing?.completedAtMs;
      const nextItem: AgentToolCallItem = {
        id: `tool-${update.toolCallId}`,
        type: "toolCall",
        toolCallId: update.toolCallId,
        title: resolveToolTitle(update.title, update.name),
        name: update.name,
        kind: update.kind,
        status,
        content: update.content ? [...update.content] : [],
        locations: update.locations ? [...update.locations] : [],
        rawInput,
        rawOutput: update.rawOutput,
        ...(resolvedStartMs !== undefined ? { startedAtMs: resolvedStartMs } : {}),
        ...(resolvedEndMs !== undefined ? { completedAtMs: resolvedEndMs } : {}),
      };
      const items =
        existingIndex >= 0
          ? turn.items.map((item, idx) => (idx === existingIndex ? nextItem : item))
          : [...turn.items, nextItem];
      const extendLiveCompleted = Boolean(
        turn.live && turn.status !== "inProgress" && (resolvedEndMs ?? eventEndMs),
      );
      const nextTurn: AgentTurn = {
        ...turn,
        ...(turn.startedAtMs === undefined && resolvedStartMs !== undefined
          ? { startedAtMs: resolvedStartMs }
          : {}),
        ...(extendLiveCompleted
          ? { completedAtMs: Math.max(turn.completedAtMs ?? 0, resolvedEndMs ?? eventEndMs ?? 0) }
          : {}),
        localEchoPending: undefined,
        items,
      };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextSeq,
      };
    }

    case "tool_call_update": {
      const contentTimes = extractToolContentTimeRange(update.content, update.rawOutput);
      const { turns, index, nextSeq } = ensureActiveTurn(
        state,
        contentTimes.startedAtMs ?? eventStartMs,
      );
      // toolCallId 可能属于当前轮，也可能属于稍早一轮（如后台异步更新）。
      let targetTurnIndex = -1;
      let targetItemIndex = -1;
      for (let t = turns.length - 1; t >= 0; t -= 1) {
        const idx = turns[t]?.items.findIndex(
          (item) => item.type === "toolCall" && item.toolCallId === update.toolCallId,
        );
        if (idx !== undefined && idx >= 0) {
          targetTurnIndex = t;
          targetItemIndex = idx;
          break;
        }
      }
      if (targetTurnIndex >= 0 && targetItemIndex >= 0) {
        const targetTurn = turns[targetTurnIndex] as AgentTurn;
        const previous = targetTurn.items[targetItemIndex] as AgentToolCallItem;
        const nextName =
          update.name !== undefined && update.name !== null ? update.name : previous.name;
        const nextStatus =
          update.status !== undefined && update.status !== null ? update.status : previous.status;
        const isDone = nextStatus === "completed" || nextStatus === "failed";
        const resolvedStartMs = previous.startedAtMs ?? contentTimes.startedAtMs ?? eventStartMs;
        const resolvedEndMs =
          contentTimes.completedAtMs ??
          (isDone ? (eventEndMs ?? previous.completedAtMs) : previous.completedAtMs);
        const merged: AgentToolCallItem = {
          ...previous,
          title:
            update.title !== undefined || update.name !== undefined
              ? resolveToolTitle(update.title ?? previous.title, nextName)
              : previous.title,
          name: nextName,
          kind: update.kind !== undefined && update.kind !== null ? update.kind : previous.kind,
          status: nextStatus,
          content:
            update.content !== undefined && update.content !== null
              ? [...update.content]
              : previous.content,
          locations:
            update.locations !== undefined && update.locations !== null
              ? [...update.locations]
              : previous.locations,
          rawInput:
            update.rawInput !== undefined
              ? update.rawInput
              : (update as { args?: unknown }).args !== undefined
                ? (update as { args?: unknown }).args
                : previous.rawInput,
          rawOutput: update.rawOutput !== undefined ? update.rawOutput : previous.rawOutput,
          ...(resolvedStartMs !== undefined ? { startedAtMs: resolvedStartMs } : {}),
          ...(resolvedEndMs !== undefined ? { completedAtMs: resolvedEndMs } : {}),
        };
        const extendLiveCompleted = Boolean(
          targetTurn.live && targetTurn.status !== "inProgress" && (resolvedEndMs ?? eventEndMs),
        );
        const updatedTurn: AgentTurn = {
          ...targetTurn,
          ...(targetTurn.startedAtMs === undefined && resolvedStartMs !== undefined
            ? { startedAtMs: resolvedStartMs }
            : {}),
          ...(extendLiveCompleted
            ? {
                completedAtMs: Math.max(
                  targetTurn.completedAtMs ?? 0,
                  resolvedEndMs ?? eventEndMs ?? 0,
                ),
              }
            : {}),
          localEchoPending: undefined,
          items: targetTurn.items.map((item, idx) => (idx === targetItemIndex ? merged : item)),
        };
        return {
          ...state,
          turns: turns.map((entry, idx) => (idx === targetTurnIndex ? updatedTurn : entry)),
          nextSeq,
        };
      }
      // 如果服务端先发了 tool_call_update 而未先发 tool_call，兜底建一条。
      const turn = turns[index] as AgentTurn;
      const createdStatus = update.status ?? "in_progress";
      const createdDone = createdStatus === "completed" || createdStatus === "failed";
      const createdStartMs = contentTimes.startedAtMs ?? eventStartMs;
      const createdEndMs =
        contentTimes.completedAtMs ?? (createdDone ? eventEndMs : metaTimes.completedAtMs);
      const created: AgentToolCallItem = {
        id: `tool-${update.toolCallId}`,
        type: "toolCall",
        toolCallId: update.toolCallId,
        title: resolveToolTitle(update.title, update.name),
        name: update.name,
        kind: update.kind ?? undefined,
        status: createdStatus,
        content: update.content ? [...update.content] : [],
        locations: update.locations ? [...update.locations] : [],
        rawInput:
          update.rawInput !== undefined ? update.rawInput : (update as { args?: unknown }).args,
        rawOutput: update.rawOutput,
        ...(createdStartMs !== undefined ? { startedAtMs: createdStartMs } : {}),
        ...(createdEndMs !== undefined ? { completedAtMs: createdEndMs } : {}),
      };
      const extendLiveCompleted = Boolean(
        turn.live && turn.status !== "inProgress" && (createdEndMs ?? eventEndMs),
      );
      const nextTurn: AgentTurn = {
        ...turn,
        ...(turn.startedAtMs === undefined && createdStartMs !== undefined
          ? { startedAtMs: createdStartMs }
          : {}),
        ...(extendLiveCompleted
          ? { completedAtMs: Math.max(turn.completedAtMs ?? 0, createdEndMs ?? eventEndMs ?? 0) }
          : {}),
        localEchoPending: undefined,
        items: [...turn.items, created],
      };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextSeq,
      };
    }

    case "plan": {
      const { turns, index, nextSeq } = ensureActiveTurn(state, eventStartMs);
      const turn = turns[index] as AgentTurn;
      const existingIndex = turn.items.findIndex((item) => item.type === "plan");
      let seq = nextSeq;
      const planItem: AgentPlanItem = {
        id:
          existingIndex >= 0
            ? (turn.items[existingIndex]?.id ?? `item-${seq}-plan`)
            : `item-${seq}-plan`,
        type: "plan",
        entries: [...update.entries],
      };
      if (existingIndex < 0) seq += 1;
      const items =
        existingIndex >= 0
          ? turn.items.map((item, idx) => (idx === existingIndex ? planItem : item))
          : [...turn.items, planItem];
      const nextTurn: AgentTurn = { ...turn, localEchoPending: undefined, items };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextSeq: seq,
      };
    }

    case "available_commands_update":
      return {
        ...state,
        availableCommands: [...update.availableCommands],
      };

    case "config_option_update":
      return {
        ...state,
        configOptions: [...update.configOptions],
      };

    case "current_mode_update": {
      const nextModes = state.modes
        ? { ...state.modes, currentModeId: update.currentModeId }
        : state.modes;
      const nextConfigOptions = state.configOptions.map((option) =>
        option.type === "select" && (option.category === "mode" || option.id === "mode")
          ? { ...option, currentValue: update.currentModeId }
          : option,
      );
      return {
        ...state,
        modes: nextModes,
        configOptions: nextConfigOptions,
      };
    }

    case "session_info_update":
      return {
        ...state,
        title:
          update.title === undefined
            ? state.title
            : update.title === null
              ? undefined
              : update.title,
        updatedAt:
          update.updatedAt === undefined
            ? state.updatedAt
            : update.updatedAt === null
              ? undefined
              : update.updatedAt,
      };

    case "usage_update": {
      const currentTurnId = state.turns.at(-1)?.id ?? "session";
      return {
        ...state,
        usage: {
          used: update.used,
          size: update.size,
          cost: update.cost,
          _meta: update._meta,
        },
        usageHistory: recordUsageHistory(
          state.usageHistory,
          currentTurnId,
          update.used,
          update.size,
        ),
      };
    }

    case "compaction_update": {
      const { turns, index, nextSeq } = ensureActiveTurn(state, eventStartMs);
      const turn = turns[index] as AgentTurn;
      if (turn.items.at(-1)?.type === "compaction") return state;
      const nextTurn: AgentTurn = {
        ...turn,
        items: [...turn.items, { id: `item-${nextSeq}-compaction`, type: "compaction" }],
      };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextSeq: nextSeq + 1,
      };
    }

    case "notice": {
      const message = [update.title, update.description].filter(Boolean).join("：");
      if (!message) return state;
      const { turns, index, nextSeq } = ensureActiveTurn(state, eventStartMs);
      const turn = turns[index] as AgentTurn;
      const nextTurn: AgentTurn = {
        ...turn,
        items: [
          ...turn.items,
          {
            id: `item-${nextSeq}-notice`,
            type: "notice",
            severity: update.severity,
            message,
          },
        ],
      };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextSeq: nextSeq + 1,
      };
    }

    case "subagent_update": {
      const childId = typeof update.sessionId === "string" ? update.sessionId.trim() : "";
      if (!childId) return state;
      const previous = state.subagents?.[childId];
      const resolvedUpdatedAtMs =
        metaTimes.completedAtMs ??
        metaTimes.startedAtMs ??
        (isLive ? nowMs : previous?.updatedAtMs);
      const nextSnapshot: AcpSubagentSnapshot = {
        ...(previous ?? { sessionId: childId }),
        sessionId: childId,
        ...(resolvedUpdatedAtMs !== undefined ? { updatedAtMs: resolvedUpdatedAtMs } : {}),
      };
      if (update.title !== undefined) {
        nextSnapshot.title = update.title === null ? undefined : update.title.trim() || undefined;
      }
      if (update.description !== undefined) {
        nextSnapshot.description =
          update.description === null ? undefined : update.description.trim() || undefined;
      }
      if (update.cwd !== undefined) {
        nextSnapshot.cwd = update.cwd === null ? undefined : update.cwd.trim() || undefined;
      }
      if (update.capabilities !== undefined) {
        nextSnapshot.canCancel =
          update.capabilities === null ? false : Boolean(update.capabilities?.cancel);
      }
      if (update.state !== undefined) {
        if (update.state === null) {
          nextSnapshot.state = undefined;
          nextSnapshot.stopReason = undefined;
          nextSnapshot.errorMessage = undefined;
        } else {
          const rawState = update.state.state;
          nextSnapshot.state =
            rawState === "running" ||
            rawState === "idle" ||
            rawState === "requires_action" ||
            rawState === "unknown"
              ? rawState
              : "unknown";
          const idleRecord = update.state as {
            stopReason?: unknown;
            error?: { message?: unknown } | null;
          };
          nextSnapshot.stopReason =
            typeof idleRecord.stopReason === "string" && idleRecord.stopReason.trim()
              ? idleRecord.stopReason.trim()
              : undefined;
          nextSnapshot.errorMessage =
            idleRecord.error &&
            typeof idleRecord.error === "object" &&
            typeof idleRecord.error.message === "string" &&
            idleRecord.error.message.trim()
              ? idleRecord.error.message.trim()
              : undefined;
        }
      }
      return {
        ...state,
        subagents: {
          ...state.subagents,
          [childId]: nextSnapshot,
        },
      };
    }

    default:
      return state;
  }
}

/** 手动把卡住或不再关注的工具调用标为已结束（仅更新前端展示状态，不影响远端进程）。 */
export function dismissToolCall(state: AgentSessionState, toolCallId: string): AgentSessionState {
  let changed = false;
  const turns = state.turns.map((turn) => {
    let turnChanged = false;
    const items = turn.items.map((item) => {
      if (
        item.type === "toolCall" &&
        item.toolCallId === toolCallId &&
        (item.status === "in_progress" || item.status === "pending")
      ) {
        turnChanged = true;
        changed = true;
        return { ...item, status: "completed" as const };
      }
      return item;
    });
    return turnChanged ? { ...turn, items } : turn;
  });
  return changed ? { ...state, turns } : state;
}

/** 判断两轮上下文用量是否出现明显回落（压缩过）。 */
export function looksCompactedUsage(previous: number | undefined, current: number): boolean {
  return previous !== undefined && previous > 0 && current < previous * 0.8;
}
