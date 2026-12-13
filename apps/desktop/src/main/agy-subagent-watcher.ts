/**
 * 监听 Antigravity CLI（`agy acp`）派出的后台子智能体本地 `transcript_full.jsonl` / `transcript.jsonl`，
 * 把子智能体的实时执行步骤、状态和最终汇报桥接成标准 ACP `subagent_update` 与子会话 `session/update` 事件。
 *
 * 为什么需要它：
 * `agy acp`（v1.5.x）目前没有实现 ACP 草案的 `subagent_update`，也不会在 ACP 管道里推送子智能体内部的常规工具步骤与汇报；
 * 但 `invoke_subagent` 返回值里直接给出了子智能体的 `conversation_id` 与 `log_absolute_uri`，
 * 且 `agy` 会把子智能体的每一步实时追加写到本地 `brain/<conversation_id>/.system_generated/logs/` 下。
 * 主进程按偏移量增量尾读该文件，就能零副作用地还原出子智能体的步骤列表、耗时与返回结果。
 */
import { type FileHandle, open } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  SessionNotification,
  ToolCallContent,
  ToolCallLocation,
  ToolKind,
} from "@sololab/agent-protocol";

const DEFAULT_POLL_INTERVAL_MS = 500;
/** 子智能体日志文件尚未落盘时，最多等待 30 秒。 */
const MAX_MISSING_FILE_WAIT_MS = 30_000;
/** 子智能体进入 idle/error 终态后，再观察一小段时间确认没有紧跟的步骤，随后自动停表。 */
const TERMINAL_SETTLE_MS = 2_500;
/** 运行中若超过 20 分钟完全无新字节写入，自动停止轮询兜底防泄漏。 */
const MAX_STALE_RUNNING_MS = 20 * 60_000;
/** 单次最多增量读取 512 KB，避免超大日志一次性阻塞主进程。 */
const MAX_CHUNK_BYTES = 512 * 1024;

const SPAWN_TOOL_NAME_RE = /^(?:default_api:)?invoke_subagent$/i;
const SEND_MESSAGE_TOOL_NAME_RE = /^(?:default_api:)?send_message$/i;
const MANAGE_SUBAGENTS_TOOL_NAME_RE = /^(?:default_api:)?manage_subagents$/i;

type TranscriptToolCall = {
  name: string;
  args: Record<string, unknown>;
};

type TranscriptStepRecord = {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  exit_code?: number;
  error?: string;
  error_code?: string;
  created_at?: string;
  content?: string;
  thinking?: string;
  tool_calls?: unknown[];
};

type PendingChildToolCall = {
  toolCallId: string;
  name: string;
};

type ChildWatchEntry = {
  parentSessionId: string;
  childSessionId: string;
  logsDir: string;
  cwd?: string;
  title?: string;
  resolvedFilePath?: string;
  byteOffset: number;
  lineIndex: number;
  pendingToolCalls: PendingChildToolCall[];
  state: "running" | "idle";
  stopReason?: "end_turn" | "error" | "cancelled";
  errorMessage?: string;
  lastTimestampIso?: string;
  announced: boolean;
  startedWatchingAtMs: number;
  lastProgressAtMs: number;
  terminalSinceMs?: number;
  polling: boolean;
  stopped: boolean;
};

export type AgySubagentWatcherOptions = {
  onNotification: (
    parentSessionId: string,
    childSessionId: string,
    notification: SessionNotification,
  ) => void;
  pollIntervalMs?: number;
  homeDir?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractEmbeddedJson(raw: unknown): unknown {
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
      // 继续扫描内嵌 JSON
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
          try {
            return JSON.parse(trimmed.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return undefined;
}

function decodeFileUri(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^file:\/\//i.test(trimmed)) return trimmed;
  try {
    return fileURLToPath(trimmed);
  } catch {
    try {
      const url = new URL(trimmed);
      return decodeURIComponent(url.pathname);
    } catch {
      return undefined;
    }
  }
}

function pickString(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return undefined;
}

function pickStringArray(record: Record<string, unknown>, keys: readonly string[]): string[] {
  for (const key of keys) {
    const val = record[key];
    if (Array.isArray(val)) {
      const list = val
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim());
      if (list.length > 0) return list;
    }
    if (typeof val === "string" && val.trim()) return [val.trim()];
  }
  return [];
}

/** 根据 `agy acp` 的启动参数推导默认的 `brain` 根目录（兼容 `--gemini-dir` 与 `--app-data-dir`）。 */
export function resolveAgyBrainBaseDir(
  presetArgs: readonly string[] | undefined,
  home = homedir(),
): string {
  let geminiDir = ".gemini";
  let appDataDir = "antigravity-cli";
  const args = presetArgs ?? [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if ((arg === "--gemini-dir" || arg === "--gemini_dir") && args[i + 1]) {
      geminiDir = args[i + 1] as string;
      i += 1;
    } else if (arg.startsWith("--gemini-dir=") || arg.startsWith("--gemini_dir=")) {
      geminiDir = arg.slice(arg.indexOf("=") + 1);
    } else if ((arg === "--app-data-dir" || arg === "--app_data_dir") && args[i + 1]) {
      appDataDir = args[i + 1] as string;
      i += 1;
    } else if (arg.startsWith("--app-data-dir=") || arg.startsWith("--app_data_dir=")) {
      appDataDir = arg.slice(arg.indexOf("=") + 1);
    }
  }

  const resolvedGemini = isAbsolute(geminiDir) ? geminiDir : resolve(home, geminiDir);
  const resolvedAppData = isAbsolute(appDataDir) ? appDataDir : join(resolvedGemini, appDataDir);
  return join(resolvedAppData, "brain");
}

function resolveTranscriptLogsDir(
  childSessionId: string,
  logUri: string | undefined,
  brainBaseDir: string,
): string {
  const decoded = decodeFileUri(logUri);
  if (decoded) {
    if (decoded.endsWith(".jsonl")) {
      return dirname(decoded);
    }
    return join(decoded, ".system_generated", "logs");
  }
  return join(brainBaseDir, childSessionId, ".system_generated", "logs");
}

/**
 * `transcript.jsonl`（紧凑版）里的 `args` 字段值会被序列化成带外层引号的 JSON 字符串，
 * 而 `transcript_full.jsonl` 里已经是原生值；这里统一兼容解包。
 */
function normalizeTranscriptArgs(rawArgs: unknown): Record<string, unknown> {
  if (!isRecord(rawArgs)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawArgs)) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (
        (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
        trimmed === "true" ||
        trimmed === "false" ||
        /^-?\d+(?:\.\d+)?$/.test(trimmed)
      ) {
        try {
          out[key] = JSON.parse(trimmed);
          continue;
        } catch {
          // 保留原字符串
        }
      }
    }
    out[key] = value;
  }
  return out;
}

function formatChildToolPresentation(
  rawToolName: string,
  args: Record<string, unknown>,
): {
  name: string;
  title: string;
  kind: ToolKind;
  locations?: ToolCallLocation[];
} {
  const cleanName = rawToolName.replace(/^default_api:/i, "").trim() || "tool";
  const lower = cleanName.toLowerCase();

  if (lower === "call_mcp_tool") {
    const server = pickString(args, ["ServerName", "serverName", "server"]);
    const tool = pickString(args, ["ToolName", "toolName", "tool"]);
    const combined = server && tool ? `${server}__${tool}` : (tool ?? cleanName);
    const title = server && tool ? `${server} / ${tool}` : combined;
    return { name: combined, title, kind: "other" };
  }

  if (
    lower === "read_file" ||
    lower === "view_file" ||
    lower === "view_file_outline" ||
    lower === "view_code_item"
  ) {
    const filePath = pickString(args, ["Path", "AbsolutePath", "File", "path"]);
    const label = filePath ? basename(filePath) || filePath : cleanName;
    return {
      name: cleanName,
      title: filePath ? `Read ${label}` : cleanName,
      kind: "read",
      ...(filePath ? { locations: [{ path: filePath }] } : {}),
    };
  }

  if (
    lower === "edit_file" ||
    lower === "write_file" ||
    lower === "write_to_file" ||
    lower === "replace_file_content" ||
    lower === "multi_replace_file_content"
  ) {
    const filePath = pickString(args, ["Path", "TargetFile", "path"]);
    const label = filePath ? basename(filePath) || filePath : cleanName;
    const verb = lower.startsWith("write") ? "Write" : "Edit";
    return {
      name: cleanName,
      title: filePath ? `${verb} ${label}` : cleanName,
      kind: "edit",
      ...(filePath ? { locations: [{ path: filePath }] } : {}),
    };
  }

  if (lower === "run_command") {
    const cmd = pickString(args, ["CommandLine", "command", "cmd"]);
    const summary = pickString(args, ["toolSummary", "summary"]);
    const display = cmd ? (cmd.length > 72 ? `${cmd.slice(0, 71)}…` : cmd) : (summary ?? cleanName);
    return { name: cleanName, title: display, kind: "execute" };
  }

  if (
    lower === "grep_search" ||
    lower === "find_by_name" ||
    lower === "list_dir" ||
    lower === "code_search"
  ) {
    const query = pickString(args, [
      "Query",
      "Pattern",
      "SearchPath",
      "DirectoryPath",
      "SearchDirectory",
    ]);
    return {
      name: cleanName,
      title: query ? `${cleanName}: ${query}` : cleanName,
      kind: "search",
    };
  }

  if (lower === "search_web" || lower === "read_url_content") {
    const target = pickString(args, ["query", "Query", "Url", "url"]);
    return {
      name: cleanName,
      title: target ? `${cleanName}: ${target}` : cleanName,
      kind: "fetch",
    };
  }

  return { name: cleanName, title: cleanName, kind: "other" };
}

type ExtractedSpawnTarget = {
  childSessionId: string;
  logUri?: string;
  cwd?: string;
  title?: string;
};

function extractSpawnTargetsFromUpdate(
  update: {
    content?: readonly ToolCallContent[] | null;
    rawInput?: unknown;
    rawOutput?: unknown;
  },
  fallbackRawInput?: unknown,
): ExtractedSpawnTarget[] {
  const texts: string[] = [];
  if (update.content) {
    for (const item of update.content) {
      if (item.type === "content" && item.content.type === "text" && item.content.text) {
        texts.push(item.content.text);
      }
    }
  }
  let parsedOutput: unknown = extractEmbeddedJson(update.rawOutput);
  if (parsedOutput === undefined) {
    for (const text of texts) {
      parsedOutput = extractEmbeddedJson(text);
      if (parsedOutput !== undefined) break;
    }
  }

  const parsedInput = extractEmbeddedJson(update.rawInput ?? fallbackRawInput);
  const inputSpecs: Record<string, unknown>[] = [];
  if (isRecord(parsedInput)) {
    const batch = parsedInput.Subagents ?? parsedInput.subagents;
    if (Array.isArray(batch)) {
      for (const entry of batch) {
        if (isRecord(entry)) inputSpecs.push(entry);
      }
    } else {
      inputSpecs.push(parsedInput);
    }
  }

  const rawResults: Record<string, unknown>[] = [];
  if (Array.isArray(parsedOutput)) {
    for (const item of parsedOutput) {
      if (isRecord(item)) rawResults.push(item);
    }
  } else if (isRecord(parsedOutput)) {
    const nested = parsedOutput.subagents ?? parsedOutput.results;
    if (Array.isArray(nested)) {
      for (const item of nested) {
        if (isRecord(item)) rawResults.push(item);
      }
    } else {
      rawResults.push(parsedOutput);
    }
  }

  const targets: ExtractedSpawnTarget[] = [];
  for (let i = 0; i < rawResults.length; i += 1) {
    const rec = rawResults[i] as Record<string, unknown>;
    const childSessionId = pickString(rec, [
      "conversation_id",
      "conversationId",
      "interaction_id",
      "interactionId",
      "session_id",
      "sessionId",
    ]);
    if (!childSessionId) continue;
    const logUri = pickString(rec, ["log_absolute_uri", "logAbsoluteUri", "log_uri", "transcript"]);
    const wsList = pickStringArray(rec, ["workspace_uris", "workspaceUris", "workspace_uri"]);
    const cwd = decodeFileUri(wsList[0]);
    const spec = inputSpecs[i] ?? inputSpecs[0];
    const title =
      (spec && pickString(spec, ["Role", "role", "TypeName", "typeName"])) ??
      pickString(rec, ["role", "type_name", "typeName"]);
    targets.push({
      childSessionId,
      ...(logUri ? { logUri } : {}),
      ...(cwd ? { cwd } : {}),
      ...(title ? { title } : {}),
    });
  }

  return targets;
}

export class AgySubagentWatcher {
  readonly #options: AgySubagentWatcherOptions;
  readonly #children = new Map<string, ChildWatchEntry>();
  readonly #toolNamesByCallId = new Map<string, { name?: string; rawInput?: unknown }>();
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(options: AgySubagentWatcherOptions) {
    this.#options = options;
  }

  /**
   * 观察父会话收到的 `agy acp` 通知：
   * - 捕获 `invoke_subagent` 返回的子智能体 `conversation_id` 并启动本地日志增量同步
   * - 捕获 `send_message` 唤醒已进入 idle 的子智能体继续同步
   * - 捕获 `manage_subagents(kill / kill_all)` 及时停止对应子智能体轮询
   */
  observeSessionUpdate(notification: SessionNotification, presetArgs?: readonly string[]): void {
    const { sessionId: parentSessionId, update } = notification;
    if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") {
      return;
    }

    const prev = this.#toolNamesByCallId.get(update.toolCallId);
    const name =
      typeof update.name === "string" && update.name.trim() ? update.name.trim() : prev?.name;
    const rawInput =
      update.rawInput !== undefined
        ? update.rawInput
        : (update as { args?: unknown }).args !== undefined
          ? (update as { args?: unknown }).args
          : prev?.rawInput;
    if (this.#toolNamesByCallId.size >= 1000 && !prev) {
      const oldest = this.#toolNamesByCallId.keys().next().value;
      if (oldest) this.#toolNamesByCallId.delete(oldest);
    }
    this.#toolNamesByCallId.set(update.toolCallId, {
      ...(name ? { name } : {}),
      ...(rawInput !== undefined ? { rawInput } : {}),
    });

    if (!name) return;

    if (SPAWN_TOOL_NAME_RE.test(name)) {
      const targets = extractSpawnTargetsFromUpdate(update, rawInput);
      if (targets.length === 0) return;
      const brainBaseDir = resolveAgyBrainBaseDir(presetArgs, this.#options.homeDir);
      for (const target of targets) {
        if (target.childSessionId === parentSessionId) continue;
        this.#watchChild(parentSessionId, target, brainBaseDir);
      }
      return;
    }

    if (SEND_MESSAGE_TOOL_NAME_RE.test(name)) {
      const parsed = extractEmbeddedJson(rawInput);
      if (isRecord(parsed)) {
        const recipient = pickString(parsed, ["Recipient", "recipient", "id"]);
        if (recipient) this.#wakeChild(recipient);
      }
      return;
    }

    if (MANAGE_SUBAGENTS_TOOL_NAME_RE.test(name) && update.status === "completed") {
      const parsed = extractEmbeddedJson(rawInput);
      if (!isRecord(parsed)) return;
      const action = pickString(parsed, ["Action", "action"])?.toLowerCase();
      if (action === "kill_all") {
        this.stopParentSession(parentSessionId);
      } else if (action === "kill") {
        const ids = pickStringArray(parsed, ["ConversationIds", "conversationIds", "ids"]);
        for (const id of ids) {
          this.#stopChild(id);
        }
      }
    }
  }

  stopParentSession(parentSessionId: string): void {
    for (const [childId, entry] of this.#children) {
      if (entry.parentSessionId === parentSessionId) {
        entry.stopped = true;
        this.#children.delete(childId);
      }
    }
    this.#maybeClearTimer();
  }

  stopAll(): void {
    for (const entry of this.#children.values()) {
      entry.stopped = true;
    }
    this.#children.clear();
    this.#toolNamesByCallId.clear();
    this.#maybeClearTimer();
  }

  #stopChild(childSessionId: string): void {
    const entry = this.#children.get(childSessionId);
    if (!entry) return;
    entry.stopped = true;
    this.#children.delete(childSessionId);
    this.#maybeClearTimer();
  }

  #wakeChild(childSessionId: string): void {
    const entry = this.#children.get(childSessionId);
    if (!entry || entry.stopped) return;
    const now = Date.now();
    entry.terminalSinceMs = undefined;
    entry.lastProgressAtMs = now;
    if (entry.state !== "running") {
      entry.state = "running";
      entry.stopReason = undefined;
      entry.errorMessage = undefined;
      this.#emitSubagentState(entry);
    }
    this.#ensureTimer();
    void this.#pollEntry(entry);
  }

  #watchChild(parentSessionId: string, target: ExtractedSpawnTarget, brainBaseDir: string): void {
    const existing = this.#children.get(target.childSessionId);
    if (existing) {
      existing.parentSessionId = parentSessionId;
      if (target.cwd && !existing.cwd) existing.cwd = target.cwd;
      if (target.title && !existing.title) existing.title = target.title;
      // 父会话触发 session/load 重置时间线后重放 invoke_subagent 时，若已读过本地日志则补发最新快照。
      if (existing.announced) {
        this.#emitSubagentState(existing);
      }
      if (existing.terminalSinceMs === undefined) {
        this.#ensureTimer();
        void this.#pollEntry(existing);
      }
      return;
    }

    const now = Date.now();
    const logsDir = resolveTranscriptLogsDir(target.childSessionId, target.logUri, brainBaseDir);
    const entry: ChildWatchEntry = {
      parentSessionId,
      childSessionId: target.childSessionId,
      logsDir,
      ...(target.cwd ? { cwd: target.cwd } : {}),
      ...(target.title ? { title: target.title } : {}),
      byteOffset: 0,
      lineIndex: 0,
      pendingToolCalls: [],
      state: "running",
      announced: false,
      startedWatchingAtMs: now,
      lastProgressAtMs: now,
      polling: false,
      stopped: false,
    };
    this.#children.set(target.childSessionId, entry);
    this.#ensureTimer();
    void this.#pollEntry(entry);
  }

  #ensureTimer(): void {
    if (this.#timer) return;
    const interval = this.#options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.#timer = setInterval(() => {
      for (const entry of this.#children.values()) {
        void this.#pollEntry(entry);
      }
    }, interval);
    this.#timer.unref?.();
  }

  #maybeClearTimer(): void {
    const hasActive = Array.from(this.#children.values()).some(
      (entry) => !entry.stopped && entry.terminalSinceMs === undefined,
    );
    if (!hasActive && this.#timer) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  async #resolveTranscriptFile(entry: ChildWatchEntry): Promise<FileHandle | undefined> {
    if (entry.resolvedFilePath) {
      try {
        return await open(entry.resolvedFilePath, "r");
      } catch {
        return undefined;
      }
    }
    // 优先读未截断的 transcript_full.jsonl，不存在时回退到 transcript.jsonl。
    for (const filename of ["transcript_full.jsonl", "transcript.jsonl"]) {
      const candidate = join(entry.logsDir, filename);
      try {
        const handle = await open(candidate, "r");
        entry.resolvedFilePath = candidate;
        return handle;
      } catch {
        // 尝试下一个候选文件
      }
    }
    return undefined;
  }

  async #pollEntry(entry: ChildWatchEntry): Promise<void> {
    if (entry.polling || entry.stopped) return;
    const now = Date.now();
    if (entry.terminalSinceMs !== undefined && now - entry.terminalSinceMs >= TERMINAL_SETTLE_MS) {
      this.#maybeClearTimer();
      return;
    }

    entry.polling = true;
    let handle: FileHandle | undefined;
    try {
      handle = await this.#resolveTranscriptFile(entry);
      if (!handle) {
        if (now - entry.startedWatchingAtMs >= MAX_MISSING_FILE_WAIT_MS) {
          // 历史会话文件已被清理或超时未创建：标记终态停表，不再空转。
          entry.terminalSinceMs = now;
          this.#maybeClearTimer();
        }
        return;
      }

      const fileStat = await handle.stat();
      if (fileStat.size > entry.byteOffset) {
        const toRead = Math.min(fileStat.size - entry.byteOffset, MAX_CHUNK_BYTES);
        const buffer = Buffer.allocUnsafe(toRead);
        const { bytesRead } = await handle.read(buffer, 0, toRead, entry.byteOffset);
        if (bytesRead > 0) {
          const slice = buffer.subarray(0, bytesRead);
          const lastNewline = slice.lastIndexOf(0x0a);
          if (lastNewline >= 0) {
            const completeChunk = slice.subarray(0, lastNewline + 1).toString("utf8");
            const willContinueChunk =
              fileStat.size > entry.byteOffset + lastNewline + 1 && toRead === MAX_CHUNK_BYTES;
            entry.byteOffset += lastNewline + 1;
            entry.lastProgressAtMs = Date.now();
            this.#consumeLines(entry, completeChunk, !willContinueChunk);
          }
        }
        // 若文件还有剩余未读分块，先一次性读完再统一发最终状态快照（如历史大日志加载）。
        if (!entry.stopped && fileStat.size > entry.byteOffset && toRead === MAX_CHUNK_BYTES) {
          await handle.close();
          handle = undefined;
          entry.polling = false;
          await this.#pollEntry(entry);
          return;
        }
      } else if (now - entry.lastProgressAtMs >= MAX_STALE_RUNNING_MS) {
        entry.terminalSinceMs = now;
        this.#maybeClearTimer();
      }
    } catch {
      // 忽略单次文件读取竞争
    } finally {
      if (handle) {
        await handle.close().catch(() => {});
      }
      entry.polling = false;
    }
  }

  #consumeLines(entry: ChildWatchEntry, chunk: string, flushState: boolean): void {
    const wasAnnounced = entry.announced;
    const prevState = entry.state;
    const prevStopReason = entry.stopReason;
    const prevError = entry.errorMessage;

    const rawLines = chunk.split("\n");
    for (const rawLine of rawLines) {
      if (entry.stopped) return;
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      let step: TranscriptStepRecord;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (!isRecord(parsed)) continue;
        step = parsed as TranscriptStepRecord;
      } catch {
        continue;
      }

      const stepIdx = typeof step.step_index === "number" ? step.step_index : entry.lineIndex;
      entry.lineIndex += 1;
      if (typeof step.created_at === "string" && step.created_at.trim()) {
        entry.lastTimestampIso = step.created_at.trim();
      }

      this.#applyTranscriptStep(entry, step, stepIdx);
    }

    if (
      flushState &&
      (!wasAnnounced ||
        entry.state !== prevState ||
        entry.stopReason !== prevStopReason ||
        entry.errorMessage !== prevError)
    ) {
      entry.announced = true;
      this.#emitSubagentState(entry);
    }
  }

  #applyTranscriptStep(entry: ChildWatchEntry, step: TranscriptStepRecord, stepIdx: number): void {
    const stepType = (step.type ?? "").toUpperCase();
    const stepStatus = (step.status ?? "").toUpperCase();
    const tsMeta = step.created_at
      ? { startedAt: step.created_at, completedAt: step.created_at }
      : undefined;

    if (stepType === "USER_INPUT") {
      entry.state = "running";
      entry.stopReason = undefined;
      entry.errorMessage = undefined;
      entry.terminalSinceMs = undefined;
      return;
    }

    if (stepType === "PLANNER_RESPONSE") {
      entry.terminalSinceMs = undefined;
      if (typeof step.thinking === "string" && step.thinking.trim()) {
        this.#emitChildUpdate(entry, {
          sessionId: entry.childSessionId,
          update: {
            sessionUpdate: "agent_thought_chunk",
            messageId: `agy-sub-thought-${stepIdx}`,
            content: { type: "text", text: step.thinking },
            ...(tsMeta ? { _meta: tsMeta } : {}),
          },
        });
      }

      const toolCalls: TranscriptToolCall[] = [];
      if (Array.isArray(step.tool_calls)) {
        for (const rawCall of step.tool_calls) {
          if (!isRecord(rawCall) || typeof rawCall.name !== "string" || !rawCall.name.trim()) {
            continue;
          }
          toolCalls.push({
            name: rawCall.name.trim(),
            args: normalizeTranscriptArgs(rawCall.args),
          });
        }
      }

      if (typeof step.content === "string" && step.content.trim()) {
        this.#emitChildUpdate(entry, {
          sessionId: entry.childSessionId,
          update: {
            sessionUpdate: "agent_message_chunk",
            messageId: `agy-sub-msg-${stepIdx}`,
            content: { type: "text", text: step.content },
            ...(tsMeta ? { _meta: tsMeta } : {}),
          },
        });
      }

      if (toolCalls.length > 0) {
        entry.state = "running";
        entry.stopReason = undefined;
        entry.errorMessage = undefined;
        for (let k = 0; k < toolCalls.length; k += 1) {
          const tc = toolCalls[k] as TranscriptToolCall;
          const toolCallId = `agy-sub-tc-${stepIdx}-${k}`;
          const presented = formatChildToolPresentation(tc.name, tc.args);
          entry.pendingToolCalls.push({ toolCallId, name: presented.name });
          this.#emitChildUpdate(entry, {
            sessionId: entry.childSessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId,
              name: presented.name,
              title: presented.title,
              kind: presented.kind,
              status: "in_progress",
              rawInput: tc.args,
              ...(presented.locations ? { locations: presented.locations } : {}),
              ...(step.created_at ? { _meta: { startedAt: step.created_at } } : {}),
            },
          });
        }
        return;
      }

      // 没有后续 tool_calls 的 PLANNER_RESPONSE 代表当前子智能体这一轮推理已经结束。
      if (typeof step.error === "string" && step.error.trim()) {
        entry.state = "idle";
        entry.stopReason = "error";
        entry.errorMessage = step.error.trim();
        entry.terminalSinceMs = Date.now();
      } else if (stepStatus === "ERROR" || stepStatus === "FAILED") {
        entry.state = "idle";
        entry.stopReason = "error";
        entry.terminalSinceMs = Date.now();
      } else if (stepStatus === "CANCELED" || stepStatus === "CANCELLED") {
        entry.state = "idle";
        entry.stopReason = "cancelled";
        entry.terminalSinceMs = Date.now();
      } else if (stepStatus === "DONE") {
        entry.state = "idle";
        entry.stopReason = "end_turn";
        entry.errorMessage = undefined;
        entry.terminalSinceMs = Date.now();
      }
      return;
    }

    // 工具结果步骤（GENERIC 等）：按 FIFO 配对最近发出的 pending toolCall。
    if (entry.pendingToolCalls.length > 0) {
      const pending = entry.pendingToolCalls.shift() as PendingChildToolCall;
      const isFailed =
        Boolean(step.error?.trim()) || stepStatus === "ERROR" || stepStatus === "FAILED";
      const text = step.error?.trim() || step.content || "";
      this.#emitChildUpdate(entry, {
        sessionId: entry.childSessionId,
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: pending.toolCallId,
          status: isFailed ? "failed" : "completed",
          ...(text
            ? {
                content: [{ type: "content", content: { type: "text", text } }],
              }
            : {}),
          ...(step.created_at ? { _meta: { completedAt: step.created_at } } : {}),
        },
      });
      return;
    }

    if (
      stepType === "ERROR" ||
      stepStatus === "ERROR" ||
      stepStatus === "FAILED" ||
      step.error?.trim()
    ) {
      entry.state = "idle";
      entry.stopReason = "error";
      entry.errorMessage = step.error?.trim() || step.content?.trim() || undefined;
      entry.terminalSinceMs = Date.now();
    } else if (stepStatus === "CANCELED" || stepStatus === "CANCELLED") {
      entry.state = "idle";
      entry.stopReason = "cancelled";
      entry.terminalSinceMs = Date.now();
    }
  }

  #emitSubagentState(entry: ChildWatchEntry): void {
    if (entry.stopped) return;
    const statePayload =
      entry.state === "idle"
        ? {
            state: "idle" as const,
            ...(entry.stopReason ? { stopReason: entry.stopReason } : {}),
            ...(entry.stopReason === "error" && entry.errorMessage
              ? { error: { message: entry.errorMessage } }
              : {}),
          }
        : { state: "running" as const };

    this.#options.onNotification(entry.parentSessionId, entry.childSessionId, {
      sessionId: entry.parentSessionId,
      update: {
        sessionUpdate: "subagent_update",
        sessionId: entry.childSessionId,
        ...(entry.title ? { title: entry.title } : {}),
        ...(entry.cwd ? { cwd: entry.cwd } : {}),
        state: statePayload,
        ...(entry.lastTimestampIso ? { _meta: { updatedAt: entry.lastTimestampIso } } : {}),
      },
    });
  }

  #emitChildUpdate(entry: ChildWatchEntry, notification: SessionNotification): void {
    if (entry.stopped) return;
    if (!entry.announced) {
      entry.announced = true;
      this.#emitSubagentState(entry);
    }
    this.#options.onNotification(entry.parentSessionId, entry.childSessionId, notification);
  }
}
