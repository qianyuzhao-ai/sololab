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
  /** 子智能体实际分配到的工作区本地路径列表（来自 invoke_subagent 返回的 workspace_uris 或 subagent_update.cwd）。 */
  workspacePaths?: string[];
  /** 子智能体本地执行日志（transcript.jsonl）路径（来自 log_absolute_uri 或 manage_subagents 的 transcript）。 */
  transcriptPath?: string;
  /** manage_subagents(list) 返回的当前步骤/状态说明。 */
  stateDetail?: string;
  /** manage_subagents(list) 返回的最近一步时间戳（毫秒）。 */
  lastStepAtMs?: number;
  /** 派发给子智能体的完整任务指令。 */
  prompt?: string;
  /** 最终汇报或返回内容（排除仅表示「已后台启动」的简短回执）。 */
  output?: string;
  /** 简短的启动回执信息（仅在无结构化元数据且无正式输出时用于详情兜底参考）。 */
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
  /** 若存在子会话步骤流（ACP 原生或本地 transcript 同步），记录其步骤摘要。 */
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

const MANAGE_SUBAGENTS_NAME_RE = /^(?:manage_subagents|close_agent|list_agents)$/i;
const MANAGE_SUBAGENTS_TITLE_RE =
  /^(?:(?:Run\s+)?(?:manage_subagents|close_agent|list_agents)|管理子智能体|关闭子智能体|查看智能体|Manage subagents|Close subagent|List agents)$/i;

const CONVERSATION_ID_TEXT_RE =
  /(?:conversation[_\s-]?id|session[_\s-]?id|subagent[_\s-]?id|agent[_\s-]?id)\s*[:=]\s*["'`]?([a-zA-Z0-9][a-zA-Z0-9._:-]{3,})["'`]?/i;

const LAUNCH_ACK_PHRASE_RE =
  /\b(?:created the following subagents|launched|started|spawned|dispatched|running in(?: the)? background|background subagent|notify you when|send(?:s)? you a message|no need to poll)\b|已在后台启动|已派发|后台运行/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 从可能前后包着提示语的文本里提取第一段完整的顶层 JSON（对象 `{...}` 或数组 `[...]`）。
 * 例如 agy 返回的 `Created the following subagents:\n[{...}]\nThe subagents will send you a message...`。
 */
export function extractEmbeddedJson(raw: unknown): unknown {
  if (isRecord(raw) || Array.isArray(raw)) return raw;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // 继续走扫描兜底
    }
  }

  for (let start = 0; start < trimmed.length; start += 1) {
    const open = trimmed[start];
    if (open !== "{" && open !== "[") continue;
    const stack: string[] = [open === "{" ? "}" : "]"];
    let inString = false;
    let escaped = false;

    for (let i = start + 1; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "{") {
        stack.push("}");
      } else if (ch === "[") {
        stack.push("]");
      } else if (ch === "}" || ch === "]") {
        if (stack.at(-1) !== ch) break;
        stack.pop();
        if (stack.length === 0) {
          const candidate = trimmed.slice(start, i + 1);
          try {
            return JSON.parse(candidate);
          } catch {
            break;
          }
        }
      }
    }
  }
  return undefined;
}

function parseJsonRecord(raw: unknown): Record<string, unknown> | undefined {
  const parsed = extractEmbeddedJson(raw);
  return isRecord(parsed) ? parsed : undefined;
}

/** 把 `file:///Users/...` 解码成干净的本地文件系统路径；普通路径保持原样。 */
export function normalizeFileUriToPath(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^file:\/\//i.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const decoded = decodeURIComponent(url.pathname);
    // 兼容 Windows 形如 `/C:/Users/...` 的 pathname
    return /^\/[a-zA-Z]:\//.test(decoded) ? decoded.slice(1) : decoded;
  } catch {
    return trimmed.replace(/^file:\/\//i, "");
  }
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

function parseOptionalTimestampMs(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

function hasSingleSubagentSpawnFields(input: Record<string, unknown>): boolean {
  return Boolean(
    pickString(input, [
      "Prompt",
      "prompt",
      "initial_prompt",
      "initialPrompt",
      "message",
      "Role",
      "role",
      "description",
      "TypeName",
      "typeName",
      "type_name",
      "subagent_type",
      "agent_type",
    ]),
  );
}

function hasSubagentSpawnFields(input: Record<string, unknown> | undefined): boolean {
  if (!input) return false;
  if (hasSingleSubagentSpawnFields(input)) return true;
  const batch = input.Subagents ?? input.subagents;
  return (
    Array.isArray(batch) &&
    batch.some((item) => isRecord(item) && hasSingleSubagentSpawnFields(item))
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

type ParsedSpawnSpec = {
  role?: string;
  typeName?: string;
  model?: string;
  workspace?: string;
  workspacePaths?: string[];
  prompt?: string;
};

/**
 * 解析 `invoke_subagent` 的入参规格：同时兼容单实例对象、批量 `Subagents: [...]` 数组，
 * 以及单规格里带 `Count > 1` 时的多 Worker 自动展开（对齐 agy `buildSpecs` 的命名格式）。
 */
function extractSpawnSpecs(input: Record<string, unknown> | undefined): ParsedSpawnSpec[] {
  if (!input) return [{}];
  const rawBatch = input.Subagents ?? input.subagents;
  const rawList: Record<string, unknown>[] = Array.isArray(rawBatch)
    ? rawBatch.filter(isRecord)
    : [input];
  if (rawList.length === 0) return [{}];

  const expanded: ParsedSpawnSpec[] = [];
  for (const spec of rawList) {
    const baseRole = pickString(spec, ["Role", "role", "description", "nickname", "name"]);
    const typeName = pickString(spec, [
      "TypeName",
      "typeName",
      "type_name",
      "subagent_type",
      "agent_type",
    ]);
    const model = normalizeOptionalTag(pickString(spec, ["Model", "model"]));
    const workspace = normalizeOptionalTag(
      pickString(spec, ["Workspace", "workspace", "isolation"]),
    );
    const rawWorkspacePaths = pickStringArray(spec, [
      "WorkspaceUri",
      "workspaceUri",
      "workspace_uri",
      "workspace_uris",
      "workspaceUris",
    ])
      .map((uri) => normalizeFileUriToPath(uri))
      .filter((p): p is string => Boolean(p));
    const basePrompt = pickString(spec, [
      "Prompt",
      "prompt",
      "initial_prompt",
      "initialPrompt",
      "message",
      "task",
    ]);

    const rawCount = spec.Count ?? spec.count;
    const count =
      typeof rawCount === "number" && Number.isInteger(rawCount) && rawCount > 1
        ? Math.min(rawCount, 64)
        : 1;

    if (count === 1) {
      expanded.push({
        ...(baseRole ? { role: baseRole } : {}),
        ...(typeName ? { typeName } : {}),
        ...(model ? { model } : {}),
        ...(workspace ? { workspace } : {}),
        ...(rawWorkspacePaths.length > 0 ? { workspacePaths: rawWorkspacePaths } : {}),
        ...(basePrompt ? { prompt: basePrompt } : {}),
      });
    } else {
      const labelBase = baseRole ?? typeName ?? t("coding.subagent.defaultRole");
      for (let idx = 1; idx <= count; idx += 1) {
        expanded.push({
          role: `${labelBase} [${idx}/${count}]`,
          ...(typeName ? { typeName } : {}),
          ...(model ? { model } : {}),
          ...(workspace ? { workspace } : {}),
          ...(rawWorkspacePaths.length > 0 ? { workspacePaths: rawWorkspacePaths } : {}),
          ...(basePrompt ? { prompt: `[Worker ${idx} of ${count}]\n${basePrompt}` } : {}),
        });
      }
    }
  }

  return expanded.length > 0 ? expanded : [{}];
}

/** 从子智能体派发工具调用里提炼一个简短可读的角色名，供折叠摘要与侧栏使用。 */
export function subagentDisplayName(
  item: Pick<AgentToolCallItem, "name" | "title" | "rawInput">,
): string {
  const input = parseJsonRecord(item.rawInput);
  if (input) {
    const specs = extractSpawnSpecs(input);
    const first = specs[0];
    const firstName = first?.role ?? first?.typeName;
    if (firstName) {
      return specs.length > 1 ? `${firstName} (+${specs.length - 1})` : firstName;
    }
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

export type ParsedSubagentLaunchResult = {
  sessionId?: string;
  transcriptPath?: string;
  workspacePaths?: string[];
  role?: string;
  typeName?: string;
  prompt?: string;
};

function parseSingleLaunchResultRecord(
  record: Record<string, unknown>,
): ParsedSubagentLaunchResult | undefined {
  const sessionId = pickString(record, [
    "conversationId",
    "conversation_id",
    "interactionId",
    "interaction_id",
    "sessionId",
    "session_id",
    "subagentId",
    "subagent_id",
    "agentId",
    "agent_id",
    "id",
  ]);
  const rawTranscript = pickString(record, [
    "log_absolute_uri",
    "logAbsoluteUri",
    "log_uri",
    "logUri",
    "transcript",
    "transcript_path",
    "transcriptPath",
  ]);
  const transcriptPath = normalizeFileUriToPath(rawTranscript);
  const workspacePaths = pickStringArray(record, [
    "workspace_uris",
    "workspaceUris",
    "workspace_uri",
    "workspaceUri",
  ])
    .map((uri) => normalizeFileUriToPath(uri))
    .filter((p): p is string => Boolean(p));
  const role = pickString(record, ["role", "Role"]);
  const typeName = pickString(record, ["type_name", "typeName", "TypeName", "type"]);
  const prompt = pickString(record, ["initial_prompt", "initialPrompt"]);

  if (!sessionId && !transcriptPath && workspacePaths.length === 0) {
    return undefined;
  }
  return {
    ...(sessionId ? { sessionId } : {}),
    ...(transcriptPath ? { transcriptPath } : {}),
    ...(workspacePaths.length > 0 ? { workspacePaths } : {}),
    ...(role ? { role } : {}),
    ...(typeName ? { typeName } : {}),
    ...(prompt ? { prompt } : {}),
  };
}

/**
 * 从 `invoke_subagent` 等派发工具的 `content` / `rawOutput` 中提取所有子智能体启动元数据
 * （包括 `conversation_id`、`log_absolute_uri`、`workspace_uris`）。
 */
export function extractSubagentLaunchResults(
  content: readonly ToolCallContent[] | undefined,
  rawOutput: unknown,
): {
  texts: string[];
  results: ParsedSubagentLaunchResult[];
  outputRecord?: Record<string, unknown>;
  structuredAckParsed: boolean;
} {
  const texts: string[] = [];
  const sessionRefs: string[] = [];

  if (content) {
    for (const entry of content) {
      if (entry.type === "session" && entry.sessionId.trim()) {
        sessionRefs.push(entry.sessionId.trim());
      } else if (entry.type === "content" && entry.content.type === "text" && entry.content.text) {
        texts.push(entry.content.text);
      } else if (entry.type === "content" && entry.content.type === "resource") {
        if ("text" in entry.content.resource && entry.content.resource.text) {
          texts.push(entry.content.resource.text);
        }
      }
    }
  }

  let parsedJson: unknown = extractEmbeddedJson(rawOutput);
  if (parsedJson === undefined) {
    for (const text of texts) {
      parsedJson = extractEmbeddedJson(text);
      if (parsedJson !== undefined) break;
    }
  }

  const outputRecord = isRecord(parsedJson) ? parsedJson : undefined;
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

  const results: ParsedSubagentLaunchResult[] = [];
  let structuredAckParsed = false;

  if (Array.isArray(parsedJson)) {
    for (const entry of parsedJson) {
      if (!isRecord(entry)) continue;
      const single = parseSingleLaunchResultRecord(entry);
      if (single) {
        results.push(single);
        structuredAckParsed = true;
      }
    }
  } else if (outputRecord) {
    const nestedList = outputRecord.subagents ?? outputRecord.results;
    if (Array.isArray(nestedList)) {
      for (const entry of nestedList) {
        if (!isRecord(entry)) continue;
        const single = parseSingleLaunchResultRecord(entry);
        if (single) {
          results.push(single);
          structuredAckParsed = true;
        }
      }
    }
    if (results.length === 0) {
      const single = parseSingleLaunchResultRecord(outputRecord);
      if (single) {
        results.push(single);
        structuredAckParsed = Boolean(single.transcriptPath || single.workspacePaths?.length);
      }
    }
  }

  for (let i = 0; i < sessionRefs.length; i += 1) {
    const sid = sessionRefs[i];
    if (!sid) continue;
    if (results[i]) {
      results[i] = { ...results[i], sessionId: results[i]?.sessionId ?? sid };
    } else {
      results.push({ sessionId: sid });
    }
  }

  if (results.length === 0) {
    for (const text of texts) {
      const match = CONVERSATION_ID_TEXT_RE.exec(text);
      if (match?.[1]) {
        results.push({ sessionId: match[1].trim() });
        break;
      }
    }
  }

  return { texts, results, outputRecord, structuredAckParsed };
}

const LAUNCH_META_KEYS = new Set([
  "conversationid",
  "conversation_id",
  "interactionid",
  "interaction_id",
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
  "type_name",
  "type",
  "model",
  "workspace",
  "workspace_uris",
  "workspaceuris",
  "workspace_uri",
  "workspaceuri",
  "log_absolute_uri",
  "logabsoluteuri",
  "log_uri",
  "loguri",
  "initial_prompt",
  "initialprompt",
  "subagents",
  "results",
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
  structuredAckParsed: boolean,
  isBackgroundTool: boolean,
): boolean {
  if (!isBackgroundTool) return false;
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (structuredAckParsed && LAUNCH_ACK_PHRASE_RE.test(trimmed)) return true;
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
  return structuredAckParsed || (trimmed.length <= 1200 && LAUNCH_ACK_PHRASE_RE.test(trimmed));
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

type ParsedManagedSubagentEntry = {
  conversationId: string;
  role?: string;
  typeName?: string;
  transcriptPath?: string;
  status?: CodingSubagentStatus;
  stateDetail?: string;
  lastStepAtMs?: number;
};

function mapManagedSubagentState(rawState: string | undefined): CodingSubagentStatus | undefined {
  if (!rawState) return undefined;
  switch (rawState.trim().toLowerCase()) {
    case "running":
    case "in_progress":
    case "status_in_progress":
      return "running";
    case "waiting_for_input":
    case "requires_action":
    case "status_requires_action":
      return "waiting";
    case "canceling":
    case "cancelled":
    case "canceled":
    case "status_cancelled":
      return "cancelled";
    case "errored":
    case "failed":
    case "error":
    case "status_failed":
      return "failed";
    case "idle":
    case "waiting_for_message":
    case "waiting_for_dependents":
    case "completed":
    case "done":
    case "status_idle":
      return "completed";
    default:
      return undefined;
  }
}

/**
 * 解析 `manage_subagents(Action: "list")`（或 `list_agents`）返回的子智能体实时状态数组。
 */
function parseManageSubagentsListOutput(
  content: readonly ToolCallContent[],
  rawOutput: unknown,
): { parsed: boolean; entries: ParsedManagedSubagentEntry[] } {
  const texts: string[] = [];
  for (const entry of content) {
    if (entry.type === "content" && entry.content.type === "text" && entry.content.text) {
      texts.push(entry.content.text);
    } else if (
      entry.type === "content" &&
      entry.content.type === "resource" &&
      "text" in entry.content.resource &&
      entry.content.resource.text
    ) {
      texts.push(entry.content.resource.text);
    }
  }
  if (typeof rawOutput === "string" && rawOutput.trim()) {
    texts.push(rawOutput.trim());
  }

  let rawJson: unknown = extractEmbeddedJson(rawOutput);
  if (rawJson === undefined) {
    for (const text of texts) {
      rawJson = extractEmbeddedJson(text);
      if (rawJson !== undefined) break;
    }
  }

  const candidateList: unknown[] | undefined = Array.isArray(rawJson)
    ? rawJson
    : isRecord(rawJson) && Array.isArray(rawJson.subagents)
      ? rawJson.subagents
      : undefined;

  if (!candidateList) {
    const joined = texts.join("\n");
    const emptyAck = /\b(?:0 active subagent|no active subagents)\b/i.test(joined);
    return { parsed: emptyAck, entries: [] };
  }

  const entries: ParsedManagedSubagentEntry[] = [];
  for (const item of candidateList) {
    if (!isRecord(item)) continue;
    const conversationId = pickString(item, [
      "conversationId",
      "conversation_id",
      "interactionId",
      "interaction_id",
      "sessionId",
      "id",
    ]);
    if (!conversationId) continue;
    const role = pickString(item, ["role", "Role"]);
    const typeName = pickString(item, ["type", "typeName", "type_name", "TypeName"]);
    const transcriptPath = normalizeFileUriToPath(
      pickString(item, ["transcript", "log_absolute_uri", "logAbsoluteUri", "log_uri"]),
    );
    const status = mapManagedSubagentState(pickString(item, ["state", "status"]));
    const stateDetail = pickString(item, ["stateDetail", "state_detail"]);
    const lastStepAtMs = parseOptionalTimestampMs(
      pickString(item, ["lastStepTime", "last_step_time"]),
    );

    entries.push({
      conversationId,
      ...(role ? { role } : {}),
      ...(typeName ? { typeName } : {}),
      ...(transcriptPath ? { transcriptPath } : {}),
      ...(status ? { status } : {}),
      ...(stateDetail ? { stateDetail } : {}),
      ...(lastStepAtMs !== undefined ? { lastStepAtMs } : {}),
    });
  }

  return { parsed: true, entries };
}

function summarizeChildSession(
  childState: AgentSessionState | undefined,
  snapshot: AcpSubagentSnapshot | undefined,
): {
  activity?: CodingSubagentChildActivity;
  latestReply?: string;
  firstAtMs?: number;
  lastAtMs?: number;
} {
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
  let latestAgentMessage: string | undefined;
  let latestSentReport: string | undefined;
  let hasThought = false;
  let firstAtMs: number | undefined;
  let lastAtMs: number | undefined;

  for (const turn of childState.turns) {
    for (const item of turn.items) {
      if (item.type === "toolCall" || item.type === "thought" || item.type === "agentMessage") {
        const start = item.startedAtMs ?? item.completedAtMs;
        const end = item.completedAtMs ?? item.startedAtMs;
        if (start !== undefined && (firstAtMs === undefined || start < firstAtMs)) {
          firstAtMs = start;
        }
        if (end !== undefined && (lastAtMs === undefined || end > lastAtMs)) {
          lastAtMs = end;
        }
      }

      if (item.type === "toolCall") {
        // 若子智能体通过 send_message 向父 Agent 发送汇报，优先提取该消息正文作为子智能体返回结果。
        if (isSendMessageToolCall(item)) {
          const sendInput = parseJsonRecord(item.rawInput);
          const msg =
            sendInput && pickString(sendInput, ["Message", "message", "content", "text", "input"]);
          if (msg) latestSentReport = msg;
        }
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
        hasThought = true;
        if (!activeLabel && snapshot?.state === "running") {
          activeLabel = t("coding.subagent.thinking");
        }
      } else if (item.type === "agentMessage" && item.text.trim()) {
        latestAgentMessage = item.text.trim();
      }
    }
  }

  const latestReply = latestSentReport ?? latestAgentMessage;
  const stepCount = recentSteps.length > 0 ? recentSteps.length : hasThought ? 1 : 0;

  if (stepCount === 0 && !snapshot?.canCancel) {
    return {
      ...(latestReply ? { latestReply } : {}),
      ...(firstAtMs !== undefined ? { firstAtMs } : {}),
      ...(lastAtMs !== undefined ? { lastAtMs } : {}),
    };
  }

  return {
    activity: {
      stepCount,
      ...(activeLabel ? { activeLabel } : {}),
      recentSteps: recentSteps.slice(-8),
      ...(snapshot?.canCancel ? { canCancel: true } : {}),
    },
    ...(latestReply ? { latestReply } : {}),
    ...(firstAtMs !== undefined ? { firstAtMs } : {}),
    ...(lastAtMs !== undefined ? { lastAtMs } : {}),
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
  /** 父会话收到的 ACP `subagent_update` 快照映射。 */
  subagentSnapshots?: Readonly<Record<string, AcpSubagentSnapshot>>;
  /** 已缓存的子会话状态映射（按 childSessionId 索引）。 */
  childSessions?: Readonly<Record<string, AgentSessionState>>;
};

/**
 * 从单轮对话的时间线条目中提炼统一的子智能体列表，并关联同轮内的
 * `send_message` / `wait_agent` / `manage_subagents`（含 `list` / `kill`）与子会话实时步骤。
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

    // 1. 派发子智能体工具调用（兼容单实例与批量 Subagents / Count 展开）
    if (isSubagentSpawnToolCall(item)) {
      const input = parseJsonRecord(item.rawInput);
      const specs = extractSpawnSpecs(input);
      const background = isBackgroundSpawn(item, input);
      const { texts, results, outputRecord, structuredAckParsed } = extractSubagentLaunchResults(
        item.content,
        item.rawOutput,
      );
      const readableOutput = extractReadableOutputText(texts, outputRecord);
      const ackOnly = isLaunchAckOnly(
        readableOutput ?? "",
        outputRecord,
        structuredAckParsed,
        background,
      );

      const count = Math.max(specs.length, results.length, 1);
      for (let idx = 0; idx < count; idx += 1) {
        const spec = specs[idx] ?? specs[0] ?? {};
        const launchRes = results[idx] ?? (specs.length === 1 ? results[0] : undefined);
        const linkedSessionId = launchRes?.sessionId;
        const snapshot = linkedSessionId ? subagentSnapshots?.[linkedSessionId] : undefined;

        const role =
          spec.role ??
          launchRes?.role ??
          snapshot?.title ??
          spec.typeName ??
          launchRes?.typeName ??
          t("coding.subagent.defaultRole");
        const typeName = spec.typeName ?? launchRes?.typeName;
        const model = spec.model;
        const workspace = spec.workspace;
        const mergedWorkspacePaths =
          launchRes?.workspacePaths ??
          spec.workspacePaths ??
          (snapshot?.cwd ? [snapshot.cwd] : undefined);
        const transcriptPath = launchRes?.transcriptPath;
        const prompt = spec.prompt ?? launchRes?.prompt ?? snapshot?.description;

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

        const id =
          linkedSessionId ?? (count > 1 ? `${item.toolCallId}#${idx + 1}` : item.toolCallId);
        if (linkedSessionId) spawnedSessionIds.add(linkedSessionId);

        // 后台异步派发（ackOnly）的工具 completedAtMs 只是「启动回执时间」，不能当成子智能体真正结束时间。
        const directCompletedAtMs =
          !background || !ackOnly || status === "failed" ? item.completedAtMs : undefined;
        const keepLaunchNote =
          ackOnly && !structuredAckParsed && Boolean(readableOutput) && !linkedSessionId;

        const entry: CodingSubagent = {
          id,
          toolCallId: item.toolCallId,
          ...(linkedSessionId ? { sessionId: linkedSessionId } : {}),
          role,
          ...(typeName && typeName !== role ? { typeName } : {}),
          ...(model ? { model } : {}),
          ...(workspace ? { workspace } : {}),
          ...(mergedWorkspacePaths && mergedWorkspacePaths.length > 0
            ? { workspacePaths: mergedWorkspacePaths }
            : {}),
          ...(transcriptPath ? { transcriptPath } : {}),
          ...(prompt ? { prompt } : {}),
          ...(!ackOnly && readableOutput && status !== "failed" && count === 1
            ? { output: readableOutput }
            : {}),
          ...(keepLaunchNote && readableOutput ? { launchNote: readableOutput } : {}),
          ...(error ? { error } : {}),
          status,
          ...(background ? { background: true } : {}),
          ...(item.startedAtMs !== undefined ? { startedAtMs: item.startedAtMs } : {}),
          ...(status === "completed" || status === "failed" || status === "cancelled"
            ? directCompletedAtMs !== undefined
              ? { completedAtMs: directCompletedAtMs }
              : {}
            : {}),
          followUps: [],
        };

        subagents.push(entry);
      }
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
        const { texts, outputRecord } = extractSubagentLaunchResults(item.content, item.rawOutput);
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

    // 4. 管理子智能体：支持 `list`（同步实时状态/步骤说明/transcript）与 `kill` / `kill_all` / `close_agent`
    if (isManageSubagentsToolCall(item)) {
      const input = parseJsonRecord(item.rawInput);
      const rawName = item.name?.trim().toLowerCase() ?? "";
      const rawTitle = item.title?.trim().toLowerCase() ?? "";
      const action = input && pickString(input, ["Action", "action"])?.toLowerCase();
      const isClose = rawName === "close_agent" || rawTitle.includes("close_agent");
      const isList = action === "list" || rawName === "list_agents";

      if (isList && item.status === "completed") {
        const { parsed, entries } = parseManageSubagentsListOutput(item.content, item.rawOutput);
        for (const listed of entries) {
          const existing = findMatchingSubagent(subagents, listed.conversationId);
          if (existing) {
            if (!existing.sessionId) existing.sessionId = listed.conversationId;
            if (listed.transcriptPath && !existing.transcriptPath) {
              existing.transcriptPath = listed.transcriptPath;
            }
            if (listed.typeName && !existing.typeName && listed.typeName !== existing.role) {
              existing.typeName = listed.typeName;
            }
            if (listed.lastStepAtMs !== undefined) {
              existing.lastStepAtMs = listed.lastStepAtMs;
            }
            if (listed.status && existing.status !== "cancelled") {
              existing.status =
                !isRunning && listed.status === "running" ? "completed" : listed.status;
              if (listed.status === "failed" && listed.stateDetail) {
                existing.error = listed.stateDetail;
              } else if (listed.stateDetail) {
                existing.stateDetail = listed.stateDetail;
              }
              if (
                existing.status === "completed" ||
                existing.status === "failed" ||
                existing.status === "cancelled"
              ) {
                existing.completedAtMs ??= listed.lastStepAtMs ?? item.completedAtMs;
              } else {
                existing.completedAtMs = undefined;
              }
            } else if (listed.stateDetail) {
              existing.stateDetail = listed.stateDetail;
            }
          } else {
            const role = listed.role ?? listed.typeName ?? t("coding.subagent.defaultRole");
            const effectiveStatus =
              !isRunning && listed.status === "running"
                ? "completed"
                : (listed.status ?? (isRunning ? "running" : "completed"));
            spawnedSessionIds.add(listed.conversationId);
            subagents.push({
              id: listed.conversationId,
              sessionId: listed.conversationId,
              role,
              ...(listed.typeName && listed.typeName !== role ? { typeName: listed.typeName } : {}),
              ...(listed.transcriptPath ? { transcriptPath: listed.transcriptPath } : {}),
              ...(effectiveStatus === "failed" && listed.stateDetail
                ? { error: listed.stateDetail }
                : listed.stateDetail
                  ? { stateDetail: listed.stateDetail }
                  : {}),
              ...(listed.lastStepAtMs !== undefined ? { lastStepAtMs: listed.lastStepAtMs } : {}),
              status: effectiveStatus,
              ...(effectiveStatus === "completed" ||
              effectiveStatus === "failed" ||
              effectiveStatus === "cancelled"
                ? { completedAtMs: listed.lastStepAtMs ?? item.completedAtMs }
                : {}),
              followUps: [],
            });
          }
        }
        if (parsed && subagents.length > 0) {
          consumedItemIds.add(item.id);
        }
        continue;
      }

      if ((isClose || action === "kill" || action === "kill_all") && subagents.length > 0) {
        const targets =
          action === "kill_all"
            ? subagents.filter(
                (entry) =>
                  entry.status === "launching" ||
                  entry.status === "running" ||
                  entry.status === "waiting",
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

  // 5. 合并子会话实时活动（ACP 原生或主进程同步的本地 transcript）与最新汇报
  for (const entry of subagents) {
    if (!entry.sessionId) continue;
    const snapshot = subagentSnapshots?.[entry.sessionId];
    const childState = childSessions?.[entry.sessionId];
    const { activity, latestReply, firstAtMs, lastAtMs } = summarizeChildSession(
      childState,
      snapshot,
    );
    if (activity) entry.childActivity = activity;
    if (!entry.workspacePaths?.length && snapshot?.cwd) {
      entry.workspacePaths = [snapshot.cwd];
    }
    if (entry.startedAtMs === undefined && firstAtMs !== undefined) {
      entry.startedAtMs = firstAtMs;
    }
    if (!entry.output && latestReply && entry.status !== "failed") {
      entry.output = latestReply;
    }
    if (snapshot?.state && entry.status !== "cancelled") {
      const mapped = statusFromAcpSnapshot(snapshot);
      entry.status = mapped.status;
      if (mapped.error) entry.error = mapped.error;
      if (entry.status === "running" || entry.status === "waiting") {
        entry.completedAtMs = undefined;
      } else {
        entry.completedAtMs =
          lastAtMs ?? snapshot.updatedAtMs ?? entry.lastStepAtMs ?? entry.completedAtMs;
      }
    } else if (
      (entry.status === "completed" || entry.status === "failed") &&
      entry.completedAtMs === undefined
    ) {
      entry.completedAtMs = lastAtMs ?? snapshot?.updatedAtMs ?? entry.lastStepAtMs;
    }
  }

  // 6. 若当前轮次尚无工具派发但 ACP 直接推送了独立 `subagent_update`（且本轮正在跑），也兜底展示。
  if (isRunning && subagentSnapshots) {
    for (const snapshot of Object.values(subagentSnapshots)) {
      if (spawnedSessionIds.has(snapshot.sessionId)) continue;
      if (snapshot.state !== "running" && snapshot.state !== "requires_action") continue;
      const mapped = statusFromAcpSnapshot(snapshot);
      const { activity, latestReply, firstAtMs } = summarizeChildSession(
        childSessions?.[snapshot.sessionId],
        snapshot,
      );
      subagents.push({
        id: snapshot.sessionId,
        sessionId: snapshot.sessionId,
        role: snapshot.title || t("coding.subagent.defaultRole"),
        ...(snapshot.cwd ? { workspacePaths: [snapshot.cwd] } : {}),
        ...(snapshot.description ? { prompt: snapshot.description } : {}),
        ...(latestReply ? { output: latestReply } : {}),
        ...(mapped.error ? { error: mapped.error } : {}),
        status: mapped.status,
        startedAtMs: firstAtMs ?? snapshot.updatedAtMs,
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
