/**
 * 远程操控端的会话状态模型与纯归约函数。
 *
 * Mac 主进程（RemoteSessionMirror）和 iOS 客户端（apps/mobile）共用同一份状态结构与更新函数，
 * 这样手机中途打开电脑上正在跑的会话时，拿到的快照跟后续增量推送能无缝拼接，不会错位。
 */
import type {
  AvailableCommand,
  ContentBlock,
  PlanEntry,
  PromptResponse,
  SessionConfigOption,
  SessionModeState,
  SessionUpdate,
  StopReason,
  ToolCallContent,
  ToolCallLocation,
  ToolCallStatus,
  ToolKind,
  UsageUpdate,
} from "@sololab/agent-protocol/types";

const MEMORY_TAG_OPEN = "<sololab_memory>";
const SKILLS_TAG_OPEN = "<sololab_skills>";
const SKILL_INVOKE_TAG_OPEN = "<sololab_skill_invoke>";

const COMPLETE_MEMORY_BLOCK_RE = /\n*<sololab_memory>[\s\S]*?<\/sololab_memory>\n*/g;
const TRAILING_UNCLOSED_MEMORY_RE = /\n*<sololab_memory>[\s\S]*$/;
const COMPLETE_SKILLS_BLOCK_RE = /\n*<sololab_skills>[\s\S]*?<\/sololab_skills>\n*/g;
const TRAILING_UNCLOSED_SKILLS_RE = /\n*<sololab_skills>[\s\S]*$/;
const COMPLETE_SKILL_INVOKE_BLOCK_RE =
  /\n*<sololab_skill_invoke>[\s\S]*?<\/sololab_skill_invoke>\n*/g;
const TRAILING_UNCLOSED_SKILL_INVOKE_RE = /\n*<sololab_skill_invoke>[\s\S]*$/;

/**
 * 剥离主进程自动拼进用户提问里的个人记忆与全局 Skill 提示块。
 * 这些块只给 Agent 读，手机聊天气泡里展示出来会淹没用户真正说的话。
 */
export function stripInjectedSystemTags(text: string): string {
  let result = text;
  if (result.includes(MEMORY_TAG_OPEN)) {
    result = result
      .replace(COMPLETE_MEMORY_BLOCK_RE, "\n")
      .replace(TRAILING_UNCLOSED_MEMORY_RE, "");
  }
  if (result.includes(SKILLS_TAG_OPEN)) {
    result = result
      .replace(COMPLETE_SKILLS_BLOCK_RE, "\n")
      .replace(TRAILING_UNCLOSED_SKILLS_RE, "");
  }
  if (result.includes(SKILL_INVOKE_TAG_OPEN)) {
    result = result
      .replace(COMPLETE_SKILL_INVOKE_BLOCK_RE, "\n")
      .replace(TRAILING_UNCLOSED_SKILL_INVOKE_RE, "");
  }
  return result === text ? text : result.trim();
}

export type RemoteUserMessageItem = {
  id: string;
  type: "userMessage";
  text: string;
  rawText?: string;
  imageCount?: number;
};

export type RemoteThoughtItem = {
  id: string;
  type: "thought";
  text: string;
  messageId?: string | null;
  startedAtMs?: number;
  completedAtMs?: number;
};

export type RemoteAgentMessageItem = {
  id: string;
  type: "agentMessage";
  text: string;
  messageId?: string | null;
  startedAtMs?: number;
  completedAtMs?: number;
};

export type RemoteToolCallItem = {
  id: string;
  type: "toolCall";
  toolCallId: string;
  title: string;
  name?: string | null;
  kind?: ToolKind;
  status: ToolCallStatus;
  summary?: string;
  outputPreview?: string;
  locations: ToolCallLocation[];
  startedAtMs?: number;
  completedAtMs?: number;
};

export type RemotePlanItem = {
  id: string;
  type: "plan";
  entries: PlanEntry[];
};

export type RemoteNoticeItem = {
  id: string;
  type: "notice";
  severity: string;
  message: string;
};

export type RemoteTimelineItem =
  | RemoteUserMessageItem
  | RemoteThoughtItem
  | RemoteAgentMessageItem
  | RemoteToolCallItem
  | RemotePlanItem
  | RemoteNoticeItem;

export type RemoteTurnStatus = "inProgress" | "completed" | "cancelled" | "failed";

export type RemoteTurn = {
  id: string;
  status: RemoteTurnStatus;
  stopReason?: StopReason;
  error?: string;
  startedAtMs?: number;
  completedAtMs?: number;
  localEchoPending?: boolean;
  items: RemoteTimelineItem[];
};

export type RemoteSessionSnapshot = {
  sessionId: string;
  presetId?: string;
  cwd?: string;
  title?: string;
  updatedAt?: string;
  turns: RemoteTurn[];
  latestPlan: PlanEntry[];
  configOptions: SessionConfigOption[];
  modes: SessionModeState | null;
  availableCommands: AvailableCommand[];
  usage: UsageUpdate | null;
  isRunning: boolean;
  hydrated: boolean;
  /** 单调递增的事件序号，手机断线重连后靠它判断有没有漏掉增量包。 */
  seq: number;
  nextItemSeq: number;
};

export type RemoteSessionEvent =
  | {
      kind: "update";
      update: SessionUpdate;
      nowMs?: number;
      meta?: Record<string, unknown> | null;
    }
  | {
      kind: "promptStarted";
      turnId: string;
      text: string;
      imageCount?: number;
      startedAtMs?: number;
    }
  | {
      kind: "promptFinished";
      turnId: string;
      ok: boolean;
      stopReason?: StopReason;
      error?: string;
      cancelled?: boolean;
      completedAtMs?: number;
    }
  | {
      kind: "replayFinished";
    }
  | {
      kind: "metadata";
      presetId?: string;
      cwd?: string;
      title?: string;
      updatedAt?: string;
      configOptions?: SessionConfigOption[];
      modes?: SessionModeState | null;
    };

const MAX_PREVIEW_CHARS = 4_000;

function truncatePreview(text: string, maxChars = MAX_PREVIEW_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}…`;
}

function textOfContentBlock(block: ContentBlock): string {
  if (block.type === "text") return block.text;
  if (block.type === "resource" && "text" in block.resource) return block.resource.text;
  return "";
}

/** 从工具入参里提炼一行适合手机小屏展示的摘要（如执行的命令或目标文件路径）。 */
export function summarizeToolInput(
  rawInput: unknown,
  locations?: readonly ToolCallLocation[] | null,
): string | undefined {
  if (rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)) {
    const record = rawInput as Record<string, unknown>;
    for (const key of ["command", "CommandLine", "cmd", "path", "Path", "file_path", "query"]) {
      const val = record[key];
      if (typeof val === "string" && val.trim()) {
        return truncatePreview(val.replace(/\s+/g, " "), 180);
      }
    }
  }
  const firstPath = locations?.[0]?.path?.trim();
  if (firstPath) return firstPath;
  return undefined;
}

/** 从工具输出块或原始返回值里提取可读文本预览，截断超长日志以节省无线流量。 */
export function extractToolOutputPreview(
  content?: readonly ToolCallContent[] | null,
  rawOutput?: unknown,
): string | undefined {
  const parts: string[] = [];
  if (content) {
    for (const entry of content) {
      if (entry.type === "content" && entry.content.type === "text" && entry.content.text.trim()) {
        parts.push(entry.content.text.trim());
      } else if (entry.type === "diff" && entry.path) {
        parts.push(`Diff: ${entry.path}`);
      }
    }
  }
  if (parts.length === 0 && typeof rawOutput === "string" && rawOutput.trim()) {
    parts.push(rawOutput.trim());
  }
  if (parts.length === 0) return undefined;
  return truncatePreview(parts.join("\n"));
}

const TOOL_FALLBACK_LABELS: Record<string, string> = {
  bash: "执行命令",
  run_command: "执行命令",
  read_file: "读取文件",
  write_file: "写入文件",
  edit_file: "编辑文件",
  search_web: "搜索网页",
};

function resolveToolTitle(
  title: string | null | undefined,
  name: string | null | undefined,
): string {
  const rawTitle = title?.trim() ?? "";
  const rawName = name?.trim() ?? "";
  if (rawTitle && rawTitle !== rawName) return rawTitle;
  if (rawName && TOOL_FALLBACK_LABELS[rawName]) {
    return TOOL_FALLBACK_LABELS[rawName] as string;
  }
  return rawTitle || rawName || "工具调用";
}

/** 创建一份空白的远程会话快照。 */
export function createRemoteSessionSnapshot(init: {
  sessionId: string;
  presetId?: string;
  cwd?: string;
  title?: string;
  updatedAt?: string;
  configOptions?: SessionConfigOption[];
  modes?: SessionModeState | null;
}): RemoteSessionSnapshot {
  return {
    sessionId: init.sessionId,
    ...(init.presetId ? { presetId: init.presetId } : {}),
    ...(init.cwd ? { cwd: init.cwd } : {}),
    ...(init.title ? { title: init.title } : {}),
    ...(init.updatedAt ? { updatedAt: init.updatedAt } : {}),
    turns: [],
    latestPlan: [],
    configOptions: init.configOptions ? [...init.configOptions] : [],
    modes: init.modes ?? null,
    availableCommands: [],
    usage: null,
    isRunning: false,
    hydrated: false,
    seq: 0,
    nextItemSeq: 1,
  };
}

function computeIsRunning(turns: readonly RemoteTurn[]): boolean {
  return turns.some((turn) => turn.status === "inProgress");
}

function ensureActiveTurn(
  state: RemoteSessionSnapshot,
  startedAtMs: number | undefined,
): {
  turns: RemoteTurn[];
  index: number;
  nextItemSeq: number;
} {
  if (state.turns.length > 0) {
    return {
      turns: state.turns,
      index: state.turns.length - 1,
      nextItemSeq: state.nextItemSeq,
    };
  }
  const itemSeq = state.nextItemSeq;
  const turn: RemoteTurn = {
    id: `turn-${itemSeq}`,
    status: state.hydrated ? "inProgress" : "completed",
    ...(startedAtMs !== undefined ? { startedAtMs } : {}),
    items: [],
  };
  return {
    turns: [turn],
    index: 0,
    nextItemSeq: itemSeq + 1,
  };
}

/** 把 PromptResponse 转换成 promptFinished 事件所需的收尾摘要。 */
export function promptResponseToFinishEvent(
  turnId: string,
  response: PromptResponse,
  completedAtMs = Date.now(),
): Extract<RemoteSessionEvent, { kind: "promptFinished" }> {
  return {
    kind: "promptFinished",
    turnId,
    ok: true,
    stopReason: response.stopReason,
    cancelled: response.stopReason === "cancelled",
    completedAtMs,
  };
}

/**
 * 将单条远程会话事件归约到快照中，并递增 `seq`。
 */
export function applyRemoteSessionEvent(
  state: RemoteSessionSnapshot,
  event: RemoteSessionEvent,
): RemoteSessionSnapshot {
  const nextSeq = state.seq + 1;

  switch (event.kind) {
    case "metadata": {
      const next: RemoteSessionSnapshot = {
        ...state,
        seq: nextSeq,
        ...(event.presetId !== undefined ? { presetId: event.presetId } : {}),
        ...(event.cwd !== undefined ? { cwd: event.cwd } : {}),
        ...(event.title !== undefined ? { title: event.title || undefined } : {}),
        ...(event.updatedAt !== undefined ? { updatedAt: event.updatedAt || undefined } : {}),
        ...(event.configOptions !== undefined ? { configOptions: [...event.configOptions] } : {}),
        ...(event.modes !== undefined ? { modes: event.modes } : {}),
      };
      return next;
    }

    case "promptStarted": {
      const cleaned = stripInjectedSystemTags(event.text).trim();
      const startedAtMs = event.startedAtMs ?? Date.now();
      // 去重：如果该 turnId 已经存在，避免重复插入气泡。
      if (state.turns.some((turn) => turn.id === event.turnId)) {
        return { ...state, seq: nextSeq };
      }
      const userItem: RemoteUserMessageItem = {
        id: `${event.turnId}-user`,
        type: "userMessage",
        text: cleaned,
        ...(event.imageCount && event.imageCount > 0 ? { imageCount: event.imageCount } : {}),
      };
      const turn: RemoteTurn = {
        id: event.turnId,
        status: "inProgress",
        startedAtMs,
        localEchoPending: true,
        items: cleaned || event.imageCount ? [userItem] : [],
      };
      const turns = [...state.turns, turn];
      return {
        ...state,
        seq: nextSeq,
        hydrated: true,
        turns,
        isRunning: true,
      };
    }

    case "promptFinished": {
      const completedAtMs = event.completedAtMs ?? Date.now();
      let matched = false;
      const turns = state.turns.map((turn, idx) => {
        const isTarget =
          turn.id === event.turnId ||
          (!matched && idx === state.turns.length - 1 && turn.status === "inProgress");
        if (!isTarget) return turn;
        matched = true;
        const nextStatus: RemoteTurnStatus = event.ok
          ? event.stopReason === "cancelled" || event.cancelled
            ? "cancelled"
            : "completed"
          : event.cancelled
            ? "cancelled"
            : "failed";
        return {
          ...turn,
          status: nextStatus,
          ...(event.stopReason ? { stopReason: event.stopReason } : {}),
          ...(!event.ok && !event.cancelled && event.error ? { error: event.error } : {}),
          completedAtMs,
          localEchoPending: undefined,
        };
      });
      return {
        ...state,
        seq: nextSeq,
        turns,
        isRunning: computeIsRunning(turns),
      };
    }

    case "replayFinished": {
      const turns = state.turns.map((turn) => ({
        ...turn,
        status: turn.status === "inProgress" ? ("completed" as const) : turn.status,
        localEchoPending: undefined,
      }));
      return {
        ...state,
        seq: nextSeq,
        hydrated: true,
        turns,
        isRunning: false,
      };
    }

    case "update":
      return applyAcpUpdate({ ...state, seq: nextSeq }, event.update, event.nowMs);
  }
}

function applyAcpUpdate(
  state: RemoteSessionSnapshot,
  update: SessionUpdate,
  nowMs = Date.now(),
): RemoteSessionSnapshot {
  const isLive = state.hydrated;
  const liveNow = isLive ? nowMs : undefined;

  switch (update.sessionUpdate) {
    case "user_message_chunk": {
      const chunkText = textOfContentBlock(update.content);
      const isImage = update.content.type === "image";
      const lastTurn = state.turns.at(-1);
      if (lastTurn?.localEchoPending && lastTurn.status === "inProgress") {
        return state;
      }
      const lastItem = lastTurn?.items.at(-1);
      if (lastTurn && lastTurn.items.length === 1 && lastItem?.type === "userMessage") {
        const nextRaw = `${lastItem.rawText ?? lastItem.text}${chunkText}`;
        const cleaned = stripInjectedSystemTags(nextRaw);
        const nextImageCount = (lastItem.imageCount ?? 0) + (isImage ? 1 : 0);
        if (!cleaned && nextImageCount === 0) {
          const remaining = state.turns.slice(0, -1);
          return {
            ...state,
            turns: remaining,
            isRunning: computeIsRunning(remaining),
          };
        }
        const updatedUser: RemoteUserMessageItem = {
          ...lastItem,
          text: cleaned,
          rawText: nextRaw,
          ...(nextImageCount > 0 ? { imageCount: nextImageCount } : {}),
        };
        const updatedTurn: RemoteTurn = {
          ...lastTurn,
          items: [updatedUser],
        };
        return {
          ...state,
          turns: [...state.turns.slice(0, -1), updatedTurn],
        };
      }

      const cleaned = stripInjectedSystemTags(chunkText);
      if (!cleaned && !isImage) return state;

      const itemSeq = state.nextItemSeq;
      const closedPrev = state.turns.map((turn, idx) =>
        idx === state.turns.length - 1 && turn.status === "inProgress"
          ? { ...turn, status: "completed" as const, localEchoPending: undefined }
          : turn,
      );
      const newTurn: RemoteTurn = {
        id: `turn-${itemSeq}`,
        status: isLive ? "inProgress" : "completed",
        ...(liveNow !== undefined ? { startedAtMs: liveNow } : {}),
        items: [
          {
            id: `item-${itemSeq}-user`,
            type: "userMessage",
            text: cleaned,
            rawText: chunkText,
            ...(isImage ? { imageCount: 1 } : {}),
          },
        ],
      };
      const turns = [...closedPrev, newTurn];
      return {
        ...state,
        turns,
        isRunning: computeIsRunning(turns),
        nextItemSeq: itemSeq + 1,
      };
    }

    case "agent_thought_chunk": {
      const chunkText = textOfContentBlock(update.content);
      if (!chunkText) return state;
      const { turns, index, nextItemSeq } = ensureActiveTurn(state, liveNow);
      const turn = turns[index] as RemoteTurn;
      const lastItem = turn.items.at(-1);
      let items: RemoteTimelineItem[];
      let itemSeq = nextItemSeq;
      if (
        lastItem?.type === "thought" &&
        (update.messageId == null || lastItem.messageId === update.messageId)
      ) {
        items = [
          ...turn.items.slice(0, -1),
          {
            ...lastItem,
            text: lastItem.text + chunkText,
            ...(liveNow !== undefined ? { completedAtMs: liveNow } : {}),
          },
        ];
      } else {
        items = [
          ...turn.items,
          {
            id: `item-${itemSeq}-thought`,
            type: "thought",
            text: chunkText,
            messageId: update.messageId,
            ...(liveNow !== undefined ? { startedAtMs: liveNow, completedAtMs: liveNow } : {}),
          },
        ];
        itemSeq += 1;
      }
      const nextTurn: RemoteTurn = { ...turn, localEchoPending: undefined, items };
      const nextTurns = turns.map((entry, idx) => (idx === index ? nextTurn : entry));
      return {
        ...state,
        turns: nextTurns,
        isRunning: computeIsRunning(nextTurns),
        nextItemSeq: itemSeq,
      };
    }

    case "agent_message_chunk": {
      const chunkText = textOfContentBlock(update.content);
      if (!chunkText) return state;
      const { turns, index, nextItemSeq } = ensureActiveTurn(state, liveNow);
      const turn = turns[index] as RemoteTurn;
      const lastItem = turn.items.at(-1);
      let items: RemoteTimelineItem[];
      let itemSeq = nextItemSeq;
      if (
        lastItem?.type === "agentMessage" &&
        (update.messageId == null || lastItem.messageId === update.messageId)
      ) {
        items = [
          ...turn.items.slice(0, -1),
          {
            ...lastItem,
            text: lastItem.text + chunkText,
            ...(liveNow !== undefined ? { completedAtMs: liveNow } : {}),
          },
        ];
      } else {
        items = [
          ...turn.items,
          {
            id: `item-${itemSeq}-msg`,
            type: "agentMessage",
            text: chunkText,
            messageId: update.messageId,
            ...(liveNow !== undefined ? { startedAtMs: liveNow, completedAtMs: liveNow } : {}),
          },
        ];
        itemSeq += 1;
      }
      const nextTurn: RemoteTurn = { ...turn, localEchoPending: undefined, items };
      const nextTurns = turns.map((entry, idx) => (idx === index ? nextTurn : entry));
      return {
        ...state,
        turns: nextTurns,
        isRunning: computeIsRunning(nextTurns),
        nextItemSeq: itemSeq,
      };
    }

    case "tool_call": {
      const { turns, index, nextItemSeq } = ensureActiveTurn(state, liveNow);
      const turn = turns[index] as RemoteTurn;
      const existingIndex = turn.items.findIndex(
        (item) => item.type === "toolCall" && item.toolCallId === update.toolCallId,
      );
      const existing =
        existingIndex >= 0 ? (turn.items[existingIndex] as RemoteToolCallItem) : undefined;
      const rawInput =
        update.rawInput !== undefined ? update.rawInput : (update as { args?: unknown }).args;
      const status = update.status ?? "in_progress";
      const locations = update.locations ? [...update.locations] : (existing?.locations ?? []);
      const summary = summarizeToolInput(rawInput, locations) ?? existing?.summary;
      const outputPreview =
        extractToolOutputPreview(update.content, update.rawOutput) ?? existing?.outputPreview;
      const isDone = status === "completed" || status === "failed";
      const nextItem: RemoteToolCallItem = {
        id: `tool-${update.toolCallId}`,
        type: "toolCall",
        toolCallId: update.toolCallId,
        title: resolveToolTitle(update.title, update.name),
        name: update.name,
        kind: update.kind,
        status,
        locations,
        ...(summary ? { summary } : {}),
        ...(outputPreview ? { outputPreview } : {}),
        ...(existing?.startedAtMs !== undefined
          ? { startedAtMs: existing.startedAtMs }
          : liveNow !== undefined
            ? { startedAtMs: liveNow }
            : {}),
        ...(isDone && liveNow !== undefined
          ? { completedAtMs: liveNow }
          : existing?.completedAtMs !== undefined
            ? { completedAtMs: existing.completedAtMs }
            : {}),
      };
      const items =
        existingIndex >= 0
          ? turn.items.map((item, idx) => (idx === existingIndex ? nextItem : item))
          : [...turn.items, nextItem];
      const nextTurn: RemoteTurn = { ...turn, localEchoPending: undefined, items };
      const nextTurns = turns.map((entry, idx) => (idx === index ? nextTurn : entry));
      return {
        ...state,
        turns: nextTurns,
        isRunning: computeIsRunning(nextTurns),
        nextItemSeq,
      };
    }

    case "tool_call_update": {
      const { turns, index, nextItemSeq } = ensureActiveTurn(state, liveNow);
      let targetTurnIdx = -1;
      let targetItemIdx = -1;
      for (let t = turns.length - 1; t >= 0; t -= 1) {
        const found = turns[t]?.items.findIndex(
          (item) => item.type === "toolCall" && item.toolCallId === update.toolCallId,
        );
        if (found !== undefined && found >= 0) {
          targetTurnIdx = t;
          targetItemIdx = found;
          break;
        }
      }
      const rawInput =
        update.rawInput !== undefined ? update.rawInput : (update as { args?: unknown }).args;
      if (targetTurnIdx >= 0 && targetItemIdx >= 0) {
        const targetTurn = turns[targetTurnIdx] as RemoteTurn;
        const prev = targetTurn.items[targetItemIdx] as RemoteToolCallItem;
        const nextName =
          update.name !== undefined && update.name !== null ? update.name : prev.name;
        const nextStatus =
          update.status !== undefined && update.status !== null ? update.status : prev.status;
        const locations =
          update.locations !== undefined && update.locations !== null
            ? [...update.locations]
            : prev.locations;
        const summary = summarizeToolInput(rawInput, locations) ?? prev.summary;
        const outputPreview =
          extractToolOutputPreview(update.content, update.rawOutput) ?? prev.outputPreview;
        const isDone = nextStatus === "completed" || nextStatus === "failed";
        const merged: RemoteToolCallItem = {
          ...prev,
          title:
            update.title !== undefined || update.name !== undefined
              ? resolveToolTitle(update.title ?? prev.title, nextName)
              : prev.title,
          name: nextName,
          kind: update.kind !== undefined && update.kind !== null ? update.kind : prev.kind,
          status: nextStatus,
          locations,
          ...(summary ? { summary } : {}),
          ...(outputPreview ? { outputPreview } : {}),
          ...(isDone && liveNow !== undefined ? { completedAtMs: liveNow } : {}),
        };
        const updatedTurn: RemoteTurn = {
          ...targetTurn,
          localEchoPending: undefined,
          items: targetTurn.items.map((item, idx) => (idx === targetItemIdx ? merged : item)),
        };
        const nextTurns = turns.map((entry, idx) => (idx === targetTurnIdx ? updatedTurn : entry));
        return {
          ...state,
          turns: nextTurns,
          isRunning: computeIsRunning(nextTurns),
          nextItemSeq,
        };
      }

      const turn = turns[index] as RemoteTurn;
      const status = update.status ?? "in_progress";
      const locations = update.locations ? [...update.locations] : [];
      const summary = summarizeToolInput(rawInput, locations);
      const outputPreview = extractToolOutputPreview(update.content, update.rawOutput);
      const created: RemoteToolCallItem = {
        id: `tool-${update.toolCallId}`,
        type: "toolCall",
        toolCallId: update.toolCallId,
        title: resolveToolTitle(update.title, update.name),
        name: update.name,
        kind: update.kind ?? undefined,
        status,
        locations,
        ...(summary ? { summary } : {}),
        ...(outputPreview ? { outputPreview } : {}),
        ...(liveNow !== undefined ? { startedAtMs: liveNow } : {}),
      };
      const nextTurn: RemoteTurn = {
        ...turn,
        localEchoPending: undefined,
        items: [...turn.items, created],
      };
      const nextTurns = turns.map((entry, idx) => (idx === index ? nextTurn : entry));
      return {
        ...state,
        turns: nextTurns,
        isRunning: computeIsRunning(nextTurns),
        nextItemSeq,
      };
    }

    case "plan": {
      const { turns, index, nextItemSeq } = ensureActiveTurn(state, liveNow);
      const turn = turns[index] as RemoteTurn;
      const existingIndex = turn.items.findIndex((item) => item.type === "plan");
      let itemSeq = nextItemSeq;
      const entries = [...update.entries];
      const planItem: RemotePlanItem = {
        id:
          existingIndex >= 0
            ? (turn.items[existingIndex]?.id ?? `item-${itemSeq}-plan`)
            : `item-${itemSeq}-plan`,
        type: "plan",
        entries,
      };
      if (existingIndex < 0) itemSeq += 1;
      const items =
        existingIndex >= 0
          ? turn.items.map((item, idx) => (idx === existingIndex ? planItem : item))
          : [...turn.items, planItem];
      const nextTurn: RemoteTurn = { ...turn, localEchoPending: undefined, items };
      const nextTurns = turns.map((entry, idx) => (idx === index ? nextTurn : entry));
      return {
        ...state,
        turns: nextTurns,
        latestPlan: entries,
        isRunning: computeIsRunning(nextTurns),
        nextItemSeq: itemSeq,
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
      const modes = state.modes ? { ...state.modes, currentModeId: update.currentModeId } : null;
      const configOptions = state.configOptions.map((option) =>
        option.type === "select" && (option.category === "mode" || option.id === "mode")
          ? { ...option, currentValue: update.currentModeId }
          : option,
      );
      return {
        ...state,
        modes,
        configOptions,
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

    case "usage_update":
      return {
        ...state,
        usage: {
          used: update.used,
          size: update.size,
          cost: update.cost,
          _meta: update._meta,
        },
      };

    case "notice": {
      const message = [update.title, update.description].filter(Boolean).join("：");
      if (!message) return state;
      const { turns, index, nextItemSeq } = ensureActiveTurn(state, liveNow);
      const turn = turns[index] as RemoteTurn;
      const nextTurn: RemoteTurn = {
        ...turn,
        items: [
          ...turn.items,
          {
            id: `item-${nextItemSeq}-notice`,
            type: "notice",
            severity: update.severity,
            message,
          },
        ],
      };
      return {
        ...state,
        turns: turns.map((entry, idx) => (idx === index ? nextTurn : entry)),
        nextItemSeq: nextItemSeq + 1,
      };
    }

    default:
      return state;
  }
}
