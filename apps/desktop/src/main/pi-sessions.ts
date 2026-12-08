/**
 * Pi Coding Agent 原生会话列表读取、树形历史重放与工具调用映射。
 *
 * 复用用户本机 `~/.pi/agent/sessions/` 下的 JSONL 会话文件：
 * 1. 让终端里直接用 `pi` 开过的历史会话也能原样出现在 SoloLab 侧栏；
 * 2. 将 Pi 的树形 entries（`id`/`parentId` + `leafId`）还原为标准 ACP `session/update` 重放流；
 * 3. 统一把 Pi 内建工具（read/edit/write/bash/grep/find/ls）与 MCP 工具映射为 ACP 的标题、定位与 diff。
 */
import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import type {
  ContentBlock,
  SessionUpdate,
  ToolCallContent,
  ToolCallLocation,
  ToolKind,
} from "@sololab/agent-protocol";
import { stripInjectedMemoryText } from "../shared/memory.ts";
import { stripInjectedSkillsText } from "../shared/skills.ts";
import { mt } from "./i18n/index.ts";

export type PiSessionSummary = {
  sessionId: string;
  sessionFile: string;
  cwd: string;
  title: string | null;
  updatedAt: string;
};

export type ReplayedSessionUpdate = {
  update: SessionUpdate;
  meta?: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCwd(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "/") return "/";
  return trimmed.replace(/\/+$/, "");
}

/** 解析 Pi 会话存储根目录，遵循 Pi 官方环境变量优先级。 */
export function resolvePiSessionsDir(
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string {
  const customSessionDir = env.PI_CODING_AGENT_SESSION_DIR?.trim();
  if (customSessionDir) return resolve(customSessionDir);
  const customAgentDir = env.PI_CODING_AGENT_DIR?.trim();
  if (customAgentDir) return join(resolve(customAgentDir), "sessions");
  return join(home, ".pi", "agent", "sessions");
}

function cleanUserTextForTitle(raw: string): string {
  const stripped = stripInjectedSkillsText(stripInjectedMemoryText(raw));
  const singleLine = stripped.replace(/\s+/g, " ").trim();
  if (!singleLine) return "";
  return singleLine.length > 80 ? `${singleLine.slice(0, 79).trimEnd()}…` : singleLine;
}

function extractUserMessageText(content: unknown): string {
  if (typeof content === "string") return cleanUserTextForTitle(content);
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const item of content) {
    if (isRecord(item) && item.type === "text" && typeof item.text === "string") {
      parts.push(item.text);
    }
  }
  return cleanUserTextForTitle(parts.join("\n"));
}

async function collectJsonlFiles(dir: string, depth = 0): Promise<string[]> {
  if (depth > 3) return [];
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsonlFiles(fullPath, depth + 1)));
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      files.push(fullPath);
    }
  }
  return files;
}

async function parseSessionSummary(filePath: string): Promise<PiSessionSummary | undefined> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch {
    return undefined;
  }

  let sessionId = "";
  let cwd = "";
  let headerTimestamp = "";
  let explicitTitle: string | undefined;
  let fallbackTitle: string | undefined;
  let latestTimestamp = "";

  for (const line of raw.split("\n")) {
    const trimmed = line.endsWith("\r") ? line.slice(0, -1).trim() : line.trim();
    if (!trimmed) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!isRecord(entry)) continue;

    if (typeof entry.timestamp === "string" && entry.timestamp.trim()) {
      latestTimestamp = entry.timestamp.trim();
    }

    if (entry.type === "session" && !sessionId) {
      if (typeof entry.id === "string" && entry.id.trim()) sessionId = entry.id.trim();
      if (typeof entry.cwd === "string" && entry.cwd.trim()) cwd = entry.cwd.trim();
      if (typeof entry.timestamp === "string" && entry.timestamp.trim()) {
        headerTimestamp = entry.timestamp.trim();
      }
      continue;
    }

    if (entry.type === "session_info") {
      explicitTitle =
        typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : undefined;
      continue;
    }

    if (
      !fallbackTitle &&
      entry.type === "message" &&
      isRecord(entry.message) &&
      entry.message.role === "user"
    ) {
      const candidate = extractUserMessageText(entry.message.content);
      if (candidate) fallbackTitle = candidate;
    }
  }

  if (!sessionId || !cwd) return undefined;

  let updatedAt = latestTimestamp || headerTimestamp;
  if (!updatedAt) {
    try {
      const info = await stat(filePath);
      updatedAt = info.mtime.toISOString();
    } catch {
      updatedAt = new Date(0).toISOString();
    }
  }

  return {
    sessionId,
    sessionFile: filePath,
    cwd,
    title: explicitTitle ?? fallbackTitle ?? null,
    updatedAt,
  };
}

/** 扫描并列出本机 Pi 原生会话（支持按 cwd 过滤，按更新时间倒序）。 */
export async function listPiSessions(options?: {
  sessionsDir?: string;
  cwd?: string;
}): Promise<PiSessionSummary[]> {
  const sessionsDir = options?.sessionsDir ?? resolvePiSessionsDir();
  const files = await collectJsonlFiles(sessionsDir);
  if (files.length === 0) return [];

  const parsed = await Promise.all(files.map((file) => parseSessionSummary(file)));
  const targetCwd = options?.cwd?.trim() ? normalizeCwd(options.cwd) : "";

  const summaries: PiSessionSummary[] = [];
  for (const item of parsed) {
    if (!item) continue;
    if (targetCwd && normalizeCwd(item.cwd) !== targetCwd) continue;
    summaries.push(item);
  }

  summaries.sort((a, b) => {
    const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (Number.isFinite(diff) && diff !== 0) return diff;
    return a.sessionId.localeCompare(b.sessionId);
  });

  return summaries;
}

/** 根据 sessionId 查找对应的 `.jsonl` 会话文件。 */
export async function findPiSessionFile(
  sessionId: string,
  sessionsDir = resolvePiSessionsDir(),
): Promise<PiSessionSummary | undefined> {
  const targetId = sessionId.trim();
  if (!targetId) return undefined;

  const files = await collectJsonlFiles(sessionsDir);
  const directMatches = files.filter(
    (file) => file.endsWith(`_${targetId}.jsonl`) || file.endsWith(`/${targetId}.jsonl`),
  );
  for (const file of directMatches) {
    const summary = await parseSessionSummary(file);
    if (summary && summary.sessionId === targetId) return summary;
  }

  for (const file of files) {
    if (directMatches.includes(file)) continue;
    const summary = await parseSessionSummary(file);
    if (summary && summary.sessionId === targetId) return summary;
  }
  return undefined;
}

export function resolvePiToolPath(rawPath: string, cwd: string, home = homedir()): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return cwd;
  const expanded = trimmed.startsWith("~/") ? join(home, trimmed.slice(2)) : trimmed;
  return isAbsolute(expanded) ? expanded : resolve(cwd, expanded);
}

/** 把 Pi 工具名归类成 ACP 标准 ToolKind，方便前端匹配图标和审批文案。 */
export function mapPiToolKind(toolName: string): ToolKind {
  switch (toolName.trim().toLowerCase()) {
    case "read":
      return "read";
    case "grep":
    case "find":
    case "ls":
    case "tool_search":
    case "list_mcp_resources":
    case "list_mcp_resource_templates":
    case "read_mcp_resource":
      return "search";
    case "edit":
    case "write":
      return "edit";
    case "bash":
    case "powershell":
      return "execute";
    default:
      return "other";
  }
}

function shortCommandPreview(command: string): string {
  const firstLine = command.split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (!firstLine) return "";
  return firstLine.length > 36 ? `${firstLine.slice(0, 35).trimEnd()}…` : firstLine;
}

/** 为 Pi 工具生成易读的一行标题；MCP 工具保留原名交给前端 toolLabel() 转换。 */
export function formatPiToolTitle(toolName: string, input: unknown): string {
  const record = isRecord(input) ? input : undefined;
  const rawPath = typeof record?.path === "string" ? record.path.trim() : "";
  const fileLabel = rawPath ? basename(rawPath) || rawPath : "";

  switch (toolName.trim()) {
    case "read":
      return fileLabel ? mt("pi.tool.read", { target: fileLabel }) : mt("pi.tool.readDefault");
    case "edit":
      return fileLabel ? mt("pi.tool.edit", { target: fileLabel }) : mt("pi.tool.editDefault");
    case "write":
      return fileLabel ? mt("pi.tool.write", { target: fileLabel }) : mt("pi.tool.writeDefault");
    case "bash":
    case "powershell": {
      const cmd = typeof record?.command === "string" ? shortCommandPreview(record.command) : "";
      return cmd ? mt("pi.tool.run", { target: cmd }) : mt("pi.tool.runDefault");
    }
    case "grep": {
      const pattern = typeof record?.pattern === "string" ? record.pattern.trim() : "";
      return pattern ? mt("pi.tool.search", { target: pattern }) : mt("pi.tool.searchDefault");
    }
    case "find": {
      const pattern = typeof record?.pattern === "string" ? record.pattern.trim() : "";
      return pattern ? mt("pi.tool.find", { target: pattern }) : mt("pi.tool.findDefault");
    }
    case "ls":
      return fileLabel ? mt("pi.tool.list", { target: fileLabel }) : mt("pi.tool.listDefault");
    default:
      return toolName;
  }
}

/** 从 Pi 工具入参与结果中提取文件位置与行号，供前端跳转到代码位置。 */
export function extractPiToolLocations(
  toolName: string,
  input: unknown,
  cwd: string,
  firstChangedLine?: number,
): ToolCallLocation[] {
  if (!isRecord(input) || typeof input.path !== "string" || !input.path.trim()) {
    return [];
  }
  const absPath = resolvePiToolPath(input.path, cwd);
  let line: number | undefined;
  if (
    typeof firstChangedLine === "number" &&
    Number.isFinite(firstChangedLine) &&
    firstChangedLine > 0
  ) {
    line = Math.floor(firstChangedLine);
  } else if (
    toolName === "read" &&
    typeof input.offset === "number" &&
    Number.isFinite(input.offset) &&
    input.offset > 0
  ) {
    line = Math.floor(input.offset);
  }
  return [{ path: absPath, ...(line !== undefined ? { line } : {}) }];
}

function toAcpContentBlock(raw: unknown): ContentBlock | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.type === "text" && typeof raw.text === "string" && raw.text.length > 0) {
    return { type: "text", text: raw.text };
  }
  if (
    raw.type === "image" &&
    typeof raw.data === "string" &&
    typeof raw.mimeType === "string" &&
    raw.data.length > 0
  ) {
    return { type: "image", data: raw.data, mimeType: raw.mimeType };
  }
  return undefined;
}

/** 构造工具结束后的展示内容：edit/write 自动附带结构化 diff，其他工具保留文本与图片输出。 */
export function buildPiToolResultContent(
  toolName: string,
  input: unknown,
  result: unknown,
  cwd: string,
  isError = false,
): ToolCallContent[] {
  const contents: ToolCallContent[] = [];
  const inputRecord = isRecord(input) ? input : undefined;
  const rawPath = typeof inputRecord?.path === "string" ? inputRecord.path.trim() : "";
  const absPath = rawPath ? resolvePiToolPath(rawPath, cwd) : "";

  let hasDiff = false;
  if (toolName === "edit" && absPath && inputRecord) {
    const rawEdits = Array.isArray(inputRecord.edits)
      ? inputRecord.edits
      : typeof inputRecord.oldText === "string" || typeof inputRecord.newText === "string"
        ? [inputRecord]
        : [];
    for (const entry of rawEdits) {
      if (!isRecord(entry) || typeof entry.newText !== "string") continue;
      contents.push({
        type: "diff",
        path: absPath,
        oldText: typeof entry.oldText === "string" ? entry.oldText : null,
        newText: entry.newText,
      });
      hasDiff = true;
    }
  } else if (
    toolName === "write" &&
    absPath &&
    inputRecord &&
    typeof inputRecord.content === "string"
  ) {
    contents.push({
      type: "diff",
      path: absPath,
      oldText: null,
      newText: inputRecord.content,
    });
    hasDiff = true;
  }

  const resultRecord = isRecord(result) ? result : undefined;
  const rawContentList = Array.isArray(resultRecord?.content)
    ? resultRecord.content
    : Array.isArray(result)
      ? result
      : undefined;

  if (rawContentList) {
    for (const item of rawContentList) {
      const block = toAcpContentBlock(item);
      if (!block) continue;
      if (hasDiff && !isError && block.type === "text") {
        continue;
      }
      contents.push({ type: "content", content: block });
    }
  } else if (typeof result === "string" && result.trim() && (!hasDiff || isError)) {
    contents.push({ type: "content", content: { type: "text", text: result } });
  }

  return contents;
}

function selectActiveBranchEntries(
  entries: readonly unknown[],
  leafId: string | null,
): Record<string, unknown>[] {
  const records = entries.filter((item): item is Record<string, unknown> => isRecord(item));
  if (records.length === 0) return [];
  if (leafId === null) return [];

  const byId = new Map<string, Record<string, unknown>>();
  for (const entry of records) {
    if (typeof entry.id === "string" && entry.id) {
      byId.set(entry.id, entry);
    }
  }

  if (!leafId || !byId.has(leafId)) {
    return records;
  }

  const branch: Record<string, unknown>[] = [];
  const visited = new Set<string>();
  let currentId: string | null = leafId;
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const entry = byId.get(currentId);
    if (!entry) break;
    branch.push(entry);
    currentId = typeof entry.parentId === "string" ? entry.parentId : null;
  }
  return branch.reverse();
}

function buildMessageMeta(
  entryTimestamp: unknown,
  messageTimestamp: unknown,
  durationMs?: unknown,
): Record<string, unknown> | undefined {
  const rawTs =
    typeof messageTimestamp === "number" && Number.isFinite(messageTimestamp)
      ? messageTimestamp
      : typeof entryTimestamp === "string" && entryTimestamp.trim()
        ? entryTimestamp.trim()
        : undefined;
  if (rawTs === undefined) return undefined;
  if (
    typeof rawTs === "number" &&
    typeof durationMs === "number" &&
    Number.isFinite(durationMs) &&
    durationMs >= 0
  ) {
    return {
      startedAt: rawTs,
      completedAt: rawTs + Math.round(durationMs),
    };
  }
  return { timestamp: rawTs };
}

/** 将 Pi `get_entries` 返回的树形记录转换为标准 ACP `session/update` 重放列表。 */
export function replayPiSessionEntries(
  entries: readonly unknown[],
  leafId: string | null,
  cwd: string,
): ReplayedSessionUpdate[] {
  const activeEntries = selectActiveBranchEntries(entries, leafId);
  const updates: ReplayedSessionUpdate[] = [];
  const toolCalls = new Map<string, { name: string; input: unknown }>();
  let syntheticBashSeq = 1;

  for (const entry of activeEntries) {
    if (entry.type === "compaction") {
      const meta = buildMessageMeta(entry.timestamp, undefined);
      const compactionId =
        typeof entry.id === "string" && entry.id ? entry.id : `pi-compact-${updates.length + 1}`;
      updates.push({
        update: {
          sessionUpdate: "compaction_update",
          compactionId,
          status: "completed",
        },
        ...(meta ? { meta } : {}),
      });
      continue;
    }

    if (entry.type !== "message" || !isRecord(entry.message)) {
      continue;
    }

    const msg = entry.message;
    const role = typeof msg.role === "string" ? msg.role : "";
    const meta = buildMessageMeta(entry.timestamp, msg.timestamp, msg.durationMs);

    if (role === "user") {
      if (typeof msg.content === "string") {
        updates.push({
          update: {
            sessionUpdate: "user_message_chunk",
            content: { type: "text", text: msg.content },
          },
          ...(meta ? { meta } : {}),
        });
      } else if (Array.isArray(msg.content)) {
        for (const item of msg.content) {
          const block = toAcpContentBlock(item);
          if (!block) continue;
          updates.push({
            update: {
              sessionUpdate: "user_message_chunk",
              content: block,
            },
            ...(meta ? { meta } : {}),
          });
        }
      }
      continue;
    }

    if (role === "assistant") {
      const messageId = typeof entry.id === "string" && entry.id ? entry.id : undefined;
      const blocks = Array.isArray(msg.content) ? msg.content : [];
      for (const block of blocks) {
        if (!isRecord(block)) continue;
        if (block.type === "thinking" && typeof block.thinking === "string" && block.thinking) {
          updates.push({
            update: {
              sessionUpdate: "agent_thought_chunk",
              content: { type: "text", text: block.thinking },
              ...(messageId ? { messageId } : {}),
            },
            ...(meta ? { meta } : {}),
          });
        } else if (block.type === "text" && typeof block.text === "string" && block.text) {
          updates.push({
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: block.text },
              ...(messageId ? { messageId } : {}),
            },
            ...(meta ? { meta } : {}),
          });
        } else if (
          block.type === "toolCall" &&
          typeof block.id === "string" &&
          typeof block.name === "string"
        ) {
          toolCalls.set(block.id, { name: block.name, input: block.arguments });
          updates.push({
            update: {
              sessionUpdate: "tool_call",
              toolCallId: block.id,
              name: block.name,
              title: formatPiToolTitle(block.name, block.arguments),
              kind: mapPiToolKind(block.name),
              status: "in_progress",
              locations: extractPiToolLocations(block.name, block.arguments, cwd),
              rawInput: block.arguments,
            },
            ...(meta ? { meta } : {}),
          });
        }
      }
      continue;
    }

    if (role === "toolResult" && typeof msg.toolCallId === "string" && msg.toolCallId) {
      const recorded = toolCalls.get(msg.toolCallId);
      const toolName =
        recorded?.name ??
        (typeof msg.toolName === "string" && msg.toolName ? msg.toolName : "tool");
      const input = recorded?.input;
      const isError = msg.isError === true;
      const firstChangedLine =
        isRecord(msg.details) && typeof msg.details.firstChangedLine === "number"
          ? msg.details.firstChangedLine
          : undefined;
      updates.push({
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: msg.toolCallId,
          name: toolName,
          title: formatPiToolTitle(toolName, input),
          kind: mapPiToolKind(toolName),
          status: isError ? "failed" : "completed",
          content: buildPiToolResultContent(toolName, input, msg, cwd, isError),
          locations: extractPiToolLocations(toolName, input, cwd, firstChangedLine),
          rawOutput: msg.details !== undefined ? msg.details : msg.content,
        },
        ...(meta ? { meta } : {}),
      });
      continue;
    }

    if (role === "bashExecution") {
      const command = typeof msg.command === "string" ? msg.command : "";
      const output = typeof msg.output === "string" ? msg.output : "";
      const exitCode = typeof msg.exitCode === "number" ? msg.exitCode : undefined;
      const failed = msg.cancelled === true || (exitCode !== undefined && exitCode !== 0);
      const entryId =
        typeof entry.id === "string" && entry.id ? entry.id : String(syntheticBashSeq++);
      const toolCallId = `bash-${entryId}`;
      updates.push({
        update: {
          sessionUpdate: "tool_call",
          toolCallId,
          name: "bash",
          title: formatPiToolTitle("bash", { command }),
          kind: "execute",
          status: "in_progress",
          rawInput: { command },
        },
        ...(meta ? { meta } : {}),
      });
      updates.push({
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId,
          name: "bash",
          title: formatPiToolTitle("bash", { command }),
          kind: "execute",
          status: failed ? "failed" : "completed",
          content: output ? [{ type: "content", content: { type: "text", text: output } }] : [],
          rawOutput: { exitCode, cancelled: msg.cancelled === true },
        },
        ...(meta ? { meta } : {}),
      });
    }
  }

  return updates;
}
