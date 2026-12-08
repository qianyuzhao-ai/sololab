import type { ToolCallContent } from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";
import type {
  AcpSubagentSnapshot,
  AgentSessionState,
  AgentTimelineItem,
  AgentToolCallItem,
} from "./session-reducer.ts";

export type CodingSubagentStatus =
  | "launching"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled";

export type CodingSubagentMessage = {
  id: string;
  direction: "to_subagent" | "from_subagent";
  text: string;
  atMs?: number;
};

export type CodingSubagentChildStep = {
  id: string;
  title: string;
  status?: string;
  kind?: string;
};

export type CodingSubagentChildActivity = {
  stepCount: number;
  activeLabel?: string;
  recentSteps: CodingSubagentChildStep[];
  canCancel?: boolean;
};

export type CodingSubagent = {
  /** 稳定唯一键：优先关联的子会话 ID，否则回退到派发 toolCallId。 */
  id: string;
  /** 发起派发的原始 toolCallId（纯 ACP subagent_update 兜底时可能为空）。 */
  toolCallId?: string;
  /** 关联的子会话 ID（来自 ToolCallContent.session、rawOutput.conversationId 或 ACP subagent_update）。 */
  sessionId?: string;
  /** 展示名：优先 Role > description > nickname > subagent_update.title > TypeName > 默认名。 */
  role: string;
  /** 智能体类型，如 research / self / Explore / Plan / general-purpose / image-generator。 */
  typeName?: string;
  /** 显式指定的模型（省略 inherit），如 flash / flash_lite / pro / sonnet / haiku。 */
  model?: string;
  /** 隔离工作区模式（省略 inherit），如 branch / share / worktree。 */
  workspace?: string;
  /** 派发给子智能体的完整任务指令。 */
  prompt?: string;
  /** 最终汇报或返回内容（排除仅表示「已后台启动」的简短回执）。 */
  output?: string;
  /** 简短的启动回执信息（仅在无正式输出时用于详情兜底参考）。 */
  launchNote?: string;
  /** 失败或报错信息。 */
  error?: string;
  /** 当前展示状态。 */
  status: CodingSubagentStatus;
  /** 是否为后台异步派发（如 agy invoke_subagent、Codex spawn_agent、Claude run_in_background）。 */
  background?: boolean;
  startedAtMs?: number;
  completedAtMs?: number;
  /** 同一轮内主 Agent 追加发给该子智能体的消息。 */
  followUps: CodingSubagentMessage[];
  /** 若存在 ACP 原生子会话推送，记录其步骤摘要。 */
  childActivity?: CodingSubagentChildActivity;
};

export type CodingSubagentsSummary = {
  total: number;
  running: number;
  waiting: number;
  completed: number;
  failed: number;
  cancelled: number;
  allDone: boolean;
};

export type ActiveSessionSubagentEntry = {
  subagent: CodingSubagent;
  turnId?: string;
  inActiveTurn: boolean;
  /** 若能映射回原始工具调用，保留引用供「通知 Agent 停止」或「标为结束」使用。 */
  toolItem?: AgentToolCallItem;
};

const EXPLICIT_SPAWN_NAME_RE =
  /^(?:invoke_subagent|spawn_agent|launch_subagent|create_subagent|dispatch_agent)$/i;
const GENERIC_SPAWN_NAME_RE = /^(?:Agent|Task)$/i;
const EXPLICIT_SPAWN_TITLE_RE =
  /^(?:(?:Run\s+)?(?:invoke_subagent|spawn_agent|launch_subagent|create_subagent|dispatch_agent)|派出子智能体|Spawn subagent)$/i;
const GENERIC_SPAWN_TITLE_RE = /^(?:Run\s+)?(?:Agent|Task)$/i;

const SEND_MESSAGE_NAME_RE = /^(?:send_message|send_input|SendMessage)$/i;
const SEND_MESSAGE_TITLE_RE =
  /^(?:(?:Run\s+)?(?:send_message|send_input|SendMessage)|向子智能体发消息|Message subagent)$/i;

const WAIT_AGENT_NAME_RE = /^(?:wait_agent|wait_subagent)$/i;
const WAIT_AGENT_TITLE_RE =
  /^(?:(?:Run\s+)?(?:wait_agent|wait_subagent)|等待子智能体|Wait for subagent)$/i;

const MANAGE_SUBAGENTS_NAME_RE = /^(?:manage_subagents|close_agent)$/i;
const MANAGE_SUBAGENTS_TITLE_RE =
  /^(?:(?:Run\s+)?(?:manage_subagents|close_agent)|管理子智能体|关闭子智能体|Manage subagents|Close subagent)$/i;

const CONVERSATION_ID_TEXT_RE =
  /(?:conversation[_\s-]?id|session[_\s-]?id|subagent[_\s-]?id|agent[_\s-]?id)\s*[:=]\s*["'`]?([a-zA-Z0-9][a-zA-Z0-9._:-]{3,})["'`]?/i;

const LAUNCH_ACK_PHRASE_RE =
  /\b(?:launched|started|spawned|dispatched|running in(?: the)? background|background subagent|notify you when|send(?:s)? you a message)\b|已在后台启动|已派发|后台运行/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonRecord(raw: unknown): Record<string, unknown> | undefined {
  if (isRecord(raw)) return raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("{")) return undefined;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isRecord(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function pickString(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function pickStringArray(record: Record<string, unknown>, keys: readonly string[]): string[] {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      const list = value
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim());
      if (list.length > 0) return list;
    }
    if (typeof value === "string" && value.trim()) {
      return [value.trim()];
    }
  }
  return [];
}

function normalizeOptionalTag(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "inherit" || trimmed.toLowerCase() === "default") {
    return undefined;
  }
  return trimmed;
}

function hasSubagentSpawnFields(input: Record<string, unknown> | undefined): boolean {
  if (!input) return false;
  return Boolean(
    pickString(input, [
      "Prompt",
      "prompt",
      "message",
      "Role",
      "role",
      "description",
      "TypeName",
      "typeName",
      "subagent_type",
      "agent_type",
    ]),
  );
}

/** 判断一个工具调用是否是派发子智能体类工具（兼容 Antigravity / Claude Code / Codex）。 */
export function isSubagentSpawnToolCall(
  item: Pick<AgentToolCallItem, "name" | "title" | "rawInput" | "status">,
): boolean {
  const name = item.name?.trim() ?? "";
  const title = item.title?.trim() ?? "";
  if (EXPLICIT_SPAWN_NAME_RE.test(name) || EXPLICIT_SPAWN_TITLE_RE.test(title)) {
    return true;
  }
  if (GENERIC_SPAWN_NAME_RE.test(name) || GENERIC_SPAWN_TITLE_RE.test(title)) {
    const input = parseJsonRecord(item.rawInput);
    if (hasSubagentSpawnFields(input)) return true;
    return input === undefined && (item.status === "in_progress" || item.status === "pending");
  }
  return false;
}

/** 从子智能体派发工具调用里提炼一个简短可读的角色名，供折叠摘要与侧栏使用。 */
export function subagentDisplayName(
  item: Pick<AgentToolCallItem, "name" | "title" | "rawInput">,
): string {
  const input = parseJsonRecord(item.rawInput);
  if (input) {
    const role = pickString(input, [
      "Role",
      "role",
      "description",
      "nickname",
      "name",
      "TypeName",
      "typeName",
      "subagent_type",
      "agent_type",
    ]);
    if (role) return role;
  }
  return t("coding.subagent.defaultRole");
}

function isSendMessageToolCall(item: Pick<AgentToolCallItem, "name" | "title">): boolean {
  const name = item.name?.trim() ?? "";
  const title = item.title?.trim() ?? "";
  return SEND_MESSAGE_NAME_RE.test(name) || SEND_MESSAGE_TITLE_RE.test(title);
}

function isWaitAgentToolCall(item: Pick<AgentToolCallItem, "name" | "title">): boolean {
  const name = item.name?.trim() ?? "";
  const title = item.title?.trim() ?? "";
  return WAIT_AGENT_NAME_RE.test(name) || WAIT_AGENT_TITLE_RE.test(title);
}

function isManageSubagentsToolCall(item: Pick<AgentToolCallItem, "name" | "title">): boolean {
  const name = item.name?.trim() ?? "";
  const title = item.title?.trim() ?? "";
  return MANAGE_SUBAGENTS_NAME_RE.test(name) || MANAGE_SUBAGENTS_TITLE_RE.test(title);
}

function collectToolOutputTexts(
  content: readonly ToolCallContent[],
  rawOutput: unknown,
): { texts: string[]; linkedSessionId?: string; outputRecord?: Record<string, unknown> } {
  const texts: string[] = [];
  let linkedSessionId: string | undefined;

  for (const entry of content) {
    if (entry.type === "session" && entry.sessionId.trim()) {
      linkedSessionId ??= entry.sessionId.trim();
    } else if (entry.type === "content" && entry.content.type === "text" && entry.content.text) {
      texts.push(entry.content.text);
    } else if (entry.type === "content" && entry.content.type === "resource") {
      if ("text" in entry.content.resource && entry.content.resource.text) {
        texts.push(entry.content.resource.text);
      }
    }
  }

  let outputRecord = parseJsonRecord(rawOutput);
  if (!outputRecord && texts.length === 1) {
    outputRecord = parseJsonRecord(texts[0]);
  }
  if (texts.length === 0 && rawOutput !== undefined && rawOutput !== null) {
    if (typeof rawOutput === "string") {
      if (rawOutput.trim()) texts.push(rawOutput.trim());
    } else {
      try {
        const serialized = JSON.stringify(rawOutput, null, 2);
        if (serialized && serialized !== "{}" && serialized !== "[]") {
          texts.push(serialized);
        }
      } catch {
        // 忽略不可序列化的输出
      }
    }
  }

  if (!linkedSessionId && outputRecord) {
    linkedSessionId = pickString(outputRecord, [
      "conversationId",
      "conversation_id",
      "sessionId",
      "session_id",
      "subagentId",
      "subagent_id",
      "agentId",
      "agent_id",
      "id",
    ]);
  }
  if (!linkedSessionId) {
    for (const text of texts) {
      const match = CONVERSATION_ID_TEXT_RE.exec(text);
      if (match?.[1]) {
        linkedSessionId = match[1].trim();
        break;
      }
    }
  }

  return { texts, linkedSessionId, outputRecord };
}

const LAUNCH_META_KEYS = new Set([
  "conversationid",
  "conversation_id",
  "sessionid",
  "session_id",
  "agentid",
  "agent_id",
  "subagentid",
  "id",
  "status",
  "state",
  "role",
  "typename",
  "type",
  "model",
  "workspace",
  "message",
  "note",
  "launched",
  "started",
]);

/**
 * 判断一次异步子智能体工具的返回文本是不是「仅确认已后台启动」的回执，而非最终汇报内容。
 */
function isLaunchAckOnly(
  text: string,
  outputRecord: Record<string, unknown> | undefined,
  isBackgroundTool: boolean,
): boolean {
  if (!isBackgroundTool) return false;
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (outputRecord) {
    const keys = Object.keys(outputRecord);
    const hasRichResultField = keys.some((key) =>
      /^(?:result|output|report|response|summary|answer|content|findings|reply)$/i.test(key),
    );
    if (hasRichResultField) return false;
    if (keys.length > 0 && keys.every((key) => LAUNCH_META_KEYS.has(key.toLowerCase()))) {
      return true;
    }
  }
  return trimmed.length <= 420 && LAUNCH_ACK_PHRASE_RE.test(trimmed);
}

function extractReadableOutputText(
  texts: readonly string[],
  outputRecord: Record<string, unknown> | undefined,
): string | undefined {
  if (outputRecord) {
    const preferred = pickString(outputRecord, [
      "result",
      "output",
      "report",
      "response",
      "summary",
      "answer",
      "content",
      "message",
    ]);
    if (preferred) return preferred;
  }
  const joined = texts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");
  return joined || undefined;
}

function summarizeChildSession(
  childState: AgentSessionState | undefined,
  snapshot: AcpSubagentSnapshot | undefined,
): { activity?: CodingSubagentChildActivity; latestReply?: string } {
  if (!childState) {
    if (snapshot?.canCancel) {
      return {
        activity: { stepCount: 0, recentSteps: [], canCancel: true },
      };
    }
    return {};
  }

  const recentSteps: CodingSubagentChildStep[] = [];
  let activeLabel: string | undefined;
  let latestReply: string | undefined;
  let stepCount = 0;

  for (const turn of childState.turns) {
    for (const item of turn.items) {
      if (item.type === "toolCall") {
        stepCount += 1;
        recentSteps.push({
          id: item.id,
          title: item.title,
          status: item.status,
          kind: item.kind,
        });
        if (item.status === "in_progress" || item.status === "pending") {
          activeLabel = item.title;
        }
      } else if (item.type === "thought" && item.text.trim()) {
        stepCount += 1;
        if (!activeLabel && snapshot?.state === "running") {
          activeLabel = t("coding.subagent.thinking");
        }
      } else if (item.type === "agentMessage" && item.text.trim()) {
        latestReply = item.text.trim();
      }
    }
  }

  if (stepCount === 0 && !snapshot?.canCancel) {
    return latestReply ? { latestReply } : {};
  }

  return {
    activity: {
      stepCount,
      ...(activeLabel ? { activeLabel } : {}),
      recentSteps: recentSteps.slice(-8),
      ...(snapshot?.canCancel ? { canCancel: true } : {}),
    },
    ...(latestReply ? { latestReply } : {}),
  };
}

function statusFromAcpSnapshot(snapshot: AcpSubagentSnapshot): {
  status: CodingSubagentStatus;
  error?: string;
} {
  switch (snapshot.state) {
    case "running":
      return { status: "running" };
    case "requires_action":
      return { status: "waiting" };
    case "idle":
      if (snapshot.stopReason === "error") {
        return { status: "failed", error: snapshot.errorMessage };
      }
      if (snapshot.stopReason === "cancelled") {
        return { status: "cancelled" };
      }
      return { status: "completed" };
    default:
      return { status: "running" };
  }
}

function isBackgroundSpawn(
  item: Pick<AgentToolCallItem, "name" | "title">,
  input: Record<string, unknown> | undefined,
): boolean {
  if (input && typeof input.run_in_background === "boolean") {
    return input.run_in_background;
  }
  const name = item.name?.trim().toLowerCase() ?? "";
  const title = item.title?.trim().toLowerCase() ?? "";
  return (
    name === "invoke_subagent" ||
    name === "spawn_agent" ||
    name === "launch_subagent" ||
    title.includes("invoke_subagent") ||
    title.includes("spawn_agent")
  );
}

function findMatchingSubagent(
  list: readonly CodingSubagent[],
  identifier: string | undefined,
): CodingSubagent | undefined {
  if (!identifier) return undefined;
  const target = identifier.trim();
  if (!target) return undefined;
  return (
    list.find((entry) => entry.sessionId === target || entry.id === target) ??
    list.find((entry) => entry.toolCallId === target) ??
    list.find((entry) => entry.role.toLowerCase() === target.toLowerCase())
  );
}

export type ExtractTurnSubagentsOptions = {
  /** 本轮是否仍在执行中（决定无原生推送的异步子智能体是否继续显示运行中）。 */
  isRunning?: boolean;
  /** 父会话收到的 ACP 原生 `subagent_update` 快照映射。 */
  subagentSnapshots?: Readonly<Record<string, AcpSubagentSnapshot>>;
  /** 已缓存的子会话状态映射（按 childSessionId 索引）。 */
  childSessions?: Readonly<Record<string, AgentSessionState>>;
};

/**
 * 从单轮对话的时间线条目中提炼统一的子智能体列表，并关联同轮内的
 * `send_message` / `wait_agent` / `manage_subagents` 与 ACP 原生子会话进度。
 *
 * 返回的 `consumedItemIds` 会从「执行过程」折叠块里剔除，避免出现重复的裸 JSON 工具条目。
 */
export function extractTurnSubagents(
  items: readonly AgentTimelineItem[],
  options: ExtractTurnSubagentsOptions = {},
): { subagents: CodingSubagent[]; consumedItemIds: ReadonlySet<string> } {
  const { isRunning = false, subagentSnapshots, childSessions } = options;
  const subagents: CodingSubagent[] = [];
  const consumedItemIds = new Set<string>();
  const spawnedSessionIds = new Set<string>();

  for (const item of items) {
    if (item.type !== "toolCall") continue;

    // 1. 派发子智能体工具调用
    if (isSubagentSpawnToolCall(item)) {
      const input = parseJsonRecord(item.rawInput);
      const background = isBackgroundSpawn(item, input);
      const { texts, linkedSessionId, outputRecord } = collectToolOutputTexts(
        item.content,
        item.rawOutput,
      );
      const readableOutput = extractReadableOutputText(texts, outputRecord);
      const ackOnly = isLaunchAckOnly(readableOutput ?? "", outputRecord, background);

      const snapshot = linkedSessionId ? subagentSnapshots?.[linkedSessionId] : undefined;
      const role =
        (input && pickString(input, ["Role", "role", "description", "nickname", "name"])) ??
        snapshot?.title ??
        (input && pickString(input, ["TypeName", "typeName", "subagent_type", "agent_type"])) ??
        t("coding.subagent.defaultRole");
      const typeName =
        input && pickString(input, ["TypeName", "typeName", "subagent_type", "agent_type"]);
      const model = normalizeOptionalTag(input && pickString(input, ["Model", "model"]));
      const workspace = normalizeOptionalTag(
        input && pickString(input, ["Workspace", "workspace", "isolation"]),
      );
      const prompt =
        (input && pickString(input, ["Prompt", "prompt", "message", "task"])) ??
        snapshot?.description;

      let status: CodingSubagentStatus;
      let error: string | undefined;
      if (item.status === "failed") {
        status = "failed";
        error = readableOutput || t("coding.subagent.spawnFailed");
      } else if (item.status === "pending" || item.status === "in_progress") {
        status = background ? "launching" : "running";
      } else if (snapshot?.state) {
        const mapped = statusFromAcpSnapshot(snapshot);
        status = mapped.status;
        error = mapped.error;
      } else if (background && ackOnly) {
        // 异步派发在当前轮进行中展示「后台工作中」；历史轮或已结束轮次收敛为已完成，不假转圈。
        status = isRunning ? "running" : "completed";
      } else {
        status = "completed";
      }

      const id = linkedSessionId ?? item.toolCallId;
      if (linkedSessionId) spawnedSessionIds.add(linkedSessionId);

      const entry: CodingSubagent = {
        id,
        toolCallId: item.toolCallId,
        ...(linkedSessionId ? { sessionId: linkedSessionId } : {}),
        role,
        ...(typeName && typeName !== role ? { typeName } : {}),
        ...(model ? { model } : {}),
        ...(workspace ? { workspace } : {}),
        ...(prompt ? { prompt } : {}),
        ...(!ackOnly && readableOutput && status !== "failed" ? { output: readableOutput } : {}),
        ...(ackOnly && readableOutput ? { launchNote: readableOutput } : {}),
        ...(error ? { error } : {}),
        status,
        ...(background ? { background: true } : {}),
        ...(item.startedAtMs !== undefined ? { startedAtMs: item.startedAtMs } : {}),
        ...(status === "completed" || status === "failed" || status === "cancelled"
          ? { completedAtMs: item.completedAtMs }
          : {}),
        followUps: [],
      };

      subagents.push(entry);
      consumedItemIds.add(item.id);
      continue;
    }

    // 2. 向子智能体追加消息（send_message / send_input）
    if (isSendMessageToolCall(item) && subagents.length > 0) {
      const input = parseJsonRecord(item.rawInput);
      const recipient =
        input && pickString(input, ["Recipient", "recipient", "id", "agent_id", "to", "target"]);
      const message = input && pickString(input, ["Message", "message", "input", "text", "prompt"]);
      const target = findMatchingSubagent(subagents, recipient);
      if (target && message) {
        target.followUps.push({
          id: item.id,
          direction: "to_subagent",
          text: message,
          atMs: item.startedAtMs ?? item.completedAtMs,
        });
        if (item.status === "in_progress" || item.status === "pending") {
          target.status = "running";
          target.completedAtMs = undefined;
        }
        consumedItemIds.add(item.id);
      }
      continue;
    }

    // 3. 等待子智能体返回（Codex wait_agent）
    if (isWaitAgentToolCall(item) && subagents.length > 0) {
      const input = parseJsonRecord(item.rawInput);
      const targetIds = input ? pickStringArray(input, ["ids", "id", "targets", "agent_ids"]) : [];
      const matched = targetIds
        .map((id) => findMatchingSubagent(subagents, id))
        .filter((entry): entry is CodingSubagent => entry !== undefined);
      if (matched.length > 0) {
        const { texts, outputRecord } = collectToolOutputTexts(item.content, item.rawOutput);
        const readableOutput = extractReadableOutputText(texts, outputRecord);
        for (const target of matched) {
          if (item.status === "in_progress" || item.status === "pending") {
            target.status = "running";
            target.completedAtMs = undefined;
          } else if (item.status === "failed") {
            target.status = "failed";
            target.error = readableOutput || target.error;
            target.completedAtMs = item.completedAtMs ?? target.completedAtMs;
          } else {
            target.status = "completed";
            if (readableOutput && matched.length === 1) {
              target.output = readableOutput;
            }
            target.completedAtMs = item.completedAtMs ?? target.completedAtMs;
          }
        }
        if (matched.length === targetIds.length) {
          consumedItemIds.add(item.id);
        }
      }
      continue;
    }

    // 4. 终止/关闭子智能体（manage_subagents kill / close_agent）
    if (isManageSubagentsToolCall(item) && subagents.length > 0) {
      const input = parseJsonRecord(item.rawInput);
      const action = input && pickString(input, ["Action", "action"])?.toLowerCase();
      const isClose =
        (item.name?.trim().toLowerCase() ?? "") === "close_agent" ||
        (item.title?.trim().toLowerCase() ?? "").includes("close_agent");
      if (isClose || action === "kill" || action === "kill_all") {
        const targets =
          action === "kill_all"
            ? subagents.filter(
                (entry) => entry.status === "launching" || entry.status === "running",
              )
            : (input
                ? pickStringArray(input, [
                    "ConversationIds",
                    "conversationIds",
                    "ids",
                    "id",
                    "agent_id",
                  ])
                : []
              )
                .map((id) => findMatchingSubagent(subagents, id))
                .filter((entry): entry is CodingSubagent => entry !== undefined);
        if (targets.length > 0) {
          for (const target of targets) {
            if (item.status !== "failed") {
              target.status = "cancelled";
              target.completedAtMs = item.completedAtMs ?? target.completedAtMs;
            }
          }
          consumedItemIds.add(item.id);
        }
      }
    }
  }

  // 5. 合并 ACP 原生子会话活动与最新汇报
  for (const entry of subagents) {
    if (!entry.sessionId) continue;
    const snapshot = subagentSnapshots?.[entry.sessionId];
    const childState = childSessions?.[entry.sessionId];
    const { activity, latestReply } = summarizeChildSession(childState, snapshot);
    if (activity) entry.childActivity = activity;
    if (!entry.output && latestReply && entry.status !== "failed") {
      entry.output = latestReply;
    }
    if (snapshot?.state && entry.status !== "cancelled") {
      const mapped = statusFromAcpSnapshot(snapshot);
      entry.status = mapped.status;
      if (mapped.error) entry.error = mapped.error;
      if (mapped.status === "running" || mapped.status === "waiting") {
        entry.completedAtMs = undefined;
      } else if (entry.completedAtMs === undefined && snapshot.updatedAtMs !== undefined) {
        entry.completedAtMs = snapshot.updatedAtMs;
      }
    }
  }

  // 6. 若当前轮次尚无工具派发但 ACP 直接推送了独立 `subagent_update`（且本轮正在跑），也兜底展示。
  if (isRunning && subagentSnapshots) {
    for (const snapshot of Object.values(subagentSnapshots)) {
      if (spawnedSessionIds.has(snapshot.sessionId)) continue;
      if (snapshot.state !== "running" && snapshot.state !== "requires_action") continue;
      const mapped = statusFromAcpSnapshot(snapshot);
      const { activity, latestReply } = summarizeChildSession(
        childSessions?.[snapshot.sessionId],
        snapshot,
      );
      subagents.push({
        id: snapshot.sessionId,
        sessionId: snapshot.sessionId,
        role: snapshot.title || t("coding.subagent.defaultRole"),
        ...(snapshot.description ? { prompt: snapshot.description } : {}),
        ...(latestReply ? { output: latestReply } : {}),
        ...(mapped.error ? { error: mapped.error } : {}),
        status: mapped.status,
        startedAtMs: snapshot.updatedAtMs,
        followUps: [],
        ...(activity ? { childActivity: activity } : {}),
      });
    }
  }

  return { subagents, consumedItemIds };
}

/** 汇总一组子智能体的状态分布，用于卡片头部的进度与状态文案。 */
export function summarizeSubagents(subagents: readonly CodingSubagent[]): CodingSubagentsSummary {
  let running = 0;
  let waiting = 0;
  let completed = 0;
  let failed = 0;
  let cancelled = 0;

  for (const entry of subagents) {
    switch (entry.status) {
      case "launching":
      case "running":
        running += 1;
        break;
      case "waiting":
        waiting += 1;
        break;
      case "completed":
        completed += 1;
        break;
      case "failed":
        failed += 1;
        break;
      case "cancelled":
        cancelled += 1;
        break;
    }
  }

  const total = subagents.length;
  const allDone = total > 0 && running === 0 && waiting === 0 && failed === 0;
  return { total, running, waiting, completed, failed, cancelled, allDone };
}

/**
 * 提取整个会话里当前仍在干活（`launching` / `running` / `waiting`）的子智能体列表，
 * 供右侧「会话」侧栏实时展示与控制。
 */
export function extractSessionActiveSubagents(
  sessionState: AgentSessionState | undefined,
  childSessions?: Readonly<Record<string, AgentSessionState>>,
): ActiveSessionSubagentEntry[] {
  if (!sessionState) return [];
  const entries: ActiveSessionSubagentEntry[] = [];
  const seenIds = new Set<string>();

  for (const turn of sessionState.turns) {
    const inActiveTurn = turn.status === "inProgress";
    const { subagents } = extractTurnSubagents(turn.items, {
      isRunning: inActiveTurn,
      subagentSnapshots: sessionState.subagents,
      childSessions,
    });
    const toolsById = new Map<string, AgentToolCallItem>();
    for (const item of turn.items) {
      if (item.type === "toolCall") toolsById.set(item.toolCallId, item);
    }
    for (const subagent of subagents) {
      if (
        subagent.status !== "launching" &&
        subagent.status !== "running" &&
        subagent.status !== "waiting"
      ) {
        continue;
      }
      if (seenIds.has(subagent.id)) continue;
      seenIds.add(subagent.id);
      entries.push({
        subagent,
        turnId: turn.id,
        inActiveTurn,
        toolItem: subagent.toolCallId ? toolsById.get(subagent.toolCallId) : undefined,
      });
    }
  }

  return entries;
}
