/**
 * Codex App-Server 与标准 ACP 协议之间的纯函数数据转换层。
 *
 * 负责所有无状态的协议映射与格式转换，便于单独做单元测试：
 * - ACP `mcpServers` → Codex 单会话 `config` 点分覆写（`"mcp_servers.<name>"`）；
 * - ACP `systemPrompt` + `additionalDirectories` → Codex `developerInstructions` & `writableRoots`；
 * - ACP `ContentBlock[]` → Codex `UserInput[]`；
 * - 四档权限模式 → Codex `approvalPolicy` / `sandbox` / `sandboxPolicy` / `collaborationMode`；
 * - Codex `ThreadItem`（实时流与历史重放）→ ACP `SessionUpdate`（消息、思考、工具调用、Diff、子代理、Plan、压缩）；
 * - 前端问卷回复文本 → Codex `ToolRequestUserInputResponse`。
 */
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import type {
  ContentBlock,
  PlanEntry,
  SessionUpdate,
  ToolCallContent,
  ToolCallLocation,
  ToolCallStatus,
  ToolKind,
} from "@sololab/agent-protocol";
import { mt } from "./i18n/index.ts";

export type CodexModeId = "default" | "accept-edits" | "auto" | "plan";

export type CodexAskForApproval = "untrusted" | "on-request" | "never";
export type CodexSandboxMode = "read-only" | "workspace-write" | "danger-full-access";

export type CodexSandboxPolicy =
  | { type: "dangerFullAccess" }
  | { type: "readOnly"; networkAccess: boolean }
  | {
      type: "workspaceWrite";
      writableRoots: string[];
      networkAccess: boolean;
      excludeTmpdirEnvVar: boolean;
      excludeSlashTmp: boolean;
    };

export type CodexCollaborationMode = {
  mode: "plan" | "default";
  settings: {
    model: string;
    reasoning_effort: string | null;
    developer_instructions: string | null;
  };
};

export type CodexModePolicies = {
  approvalPolicy: CodexAskForApproval;
  sandbox: CodexSandboxMode;
  sandboxPolicy: CodexSandboxPolicy;
  collaborationModeKind: "plan" | "default";
  autoApproveFileChanges: boolean;
};

export type CodexUserInputQuestion = {
  id: string;
  header?: string;
  question: string;
  isOther?: boolean;
  isSecret?: boolean;
  options?: Array<{ label: string; description?: string }> | null;
};

export type CodexReplayUpdate = {
  update: SessionUpdate;
  meta?: Record<string, unknown>;
};

export type CodexUserInput =
  | { type: "text"; text: string; text_elements: unknown[] }
  | { type: "image"; url: string }
  | { type: "localImage"; path: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeMcpServerName(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, "_");
  return cleaned || "mcp_server";
}

function toRecordMap(
  pairs: ReadonlyArray<{ name: string; value: string }> | undefined,
): Record<string, string> | undefined {
  if (!pairs || pairs.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const pair of pairs) {
    if (pair.name.trim()) {
      out[pair.name.trim()] = pair.value;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 归一化附加工作目录：去重并过滤掉非字符串或空项。 */
export function normalizeAdditionalDirectories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const dirs: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    dirs.push(trimmed);
  }
  return dirs;
}

/**
 * 将 ACP 会话传入的 `mcpServers` 转成 Codex `thread/start` / `thread/resume` 的
 * 点分 `config` 覆写（`"mcp_servers.<name>"`），不会覆盖用户在 `~/.codex/config.toml` 里原有的 MCP。
 */
export function convertAcpMcpServersToCodexConfig(mcpServers: unknown): {
  config: Record<string, unknown>;
  serialized: string;
} {
  if (!Array.isArray(mcpServers)) {
    return { config: {}, serialized: "{}" };
  }

  const config: Record<string, unknown> = {};
  const seen = new Set<string>();

  for (const raw of mcpServers as readonly unknown[]) {
    if (!isRecord(raw) || typeof raw.name !== "string" || !raw.name.trim()) continue;
    const serverType = typeof raw.type === "string" ? raw.type : undefined;
    if (serverType === "sse" || serverType === "acp") continue;

    const name = sanitizeMcpServerName(raw.name);
    const keyLower = name.toLowerCase();
    if (seen.has(keyLower)) continue;

    if (serverType === "http" || (typeof raw.url === "string" && raw.url.trim())) {
      const url = typeof raw.url === "string" ? raw.url.trim() : "";
      if (!url) continue;
      const httpHeaders = toRecordMap(
        Array.isArray(raw.headers)
          ? (raw.headers as Array<{ name: string; value: string }>)
          : undefined,
      );
      seen.add(keyLower);
      config[`mcp_servers.${name}`] = {
        url,
        ...(httpHeaders ? { http_headers: httpHeaders } : {}),
      };
      continue;
    }

    if (typeof raw.command === "string" && raw.command.trim()) {
      const args = Array.isArray(raw.args)
        ? raw.args.filter((item: unknown): item is string => typeof item === "string")
        : [];
      const env = toRecordMap(
        Array.isArray(raw.env) ? (raw.env as Array<{ name: string; value: string }>) : undefined,
      );
      seen.add(keyLower);
      config[`mcp_servers.${name}`] = {
        command: raw.command.trim(),
        ...(args.length > 0 ? { args } : {}),
        ...(env ? { env } : {}),
      };
    }
  }

  return {
    config,
    serialized: JSON.stringify(config),
  };
}

/** 构造传给 Codex 的 `developerInstructions`（合并记忆 / Skills 系统指令和附加目录说明）。 */
export function buildCodexDeveloperInstructions(
  systemPrompt: unknown,
  additionalDirectories: unknown,
): string | undefined {
  const sections: string[] = [];
  if (isRecord(systemPrompt) && Array.isArray(systemPrompt.content)) {
    for (const block of systemPrompt.content as ContentBlock[]) {
      if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
        const trimmed = block.text.trim();
        if (trimmed) sections.push(trimmed);
      }
    }
  }
  const dirs = normalizeAdditionalDirectories(additionalDirectories);
  if (dirs.length > 0) {
    sections.push(`附加工作目录（可按需读写）：\n${dirs.map((d) => `- ${d}`).join("\n")}`);
  }
  const merged = sections.join("\n\n").trim();
  return merged || undefined;
}

/** 把四档 SoloLab 权限模式翻译成 Codex 原生审批策略、沙箱策略和协作模式。 */
export function mapCodexModeToPolicies(
  modeId: CodexModeId,
  additionalDirectories: readonly string[] = [],
): CodexModePolicies {
  const writableRoots = [...additionalDirectories];
  switch (modeId) {
    case "auto":
      return {
        approvalPolicy: "never",
        sandbox: "danger-full-access",
        sandboxPolicy: { type: "dangerFullAccess" },
        collaborationModeKind: "default",
        autoApproveFileChanges: true,
      };
    case "accept-edits":
      return {
        approvalPolicy: "on-request",
        sandbox: "workspace-write",
        sandboxPolicy: {
          type: "workspaceWrite",
          writableRoots,
          networkAccess: false,
          excludeTmpdirEnvVar: false,
          excludeSlashTmp: false,
        },
        collaborationModeKind: "default",
        autoApproveFileChanges: true,
      };
    case "plan":
      return {
        approvalPolicy: "on-request",
        sandbox: "read-only",
        sandboxPolicy: { type: "readOnly", networkAccess: false },
        collaborationModeKind: "plan",
        autoApproveFileChanges: false,
      };
    default:
      return {
        approvalPolicy: "on-request",
        sandbox: "workspace-write",
        sandboxPolicy: {
          type: "workspaceWrite",
          writableRoots,
          networkAccess: false,
          excludeTmpdirEnvVar: false,
          excludeSlashTmp: false,
        },
        collaborationModeKind: "default",
        autoApproveFileChanges: false,
      };
  }
}

/** 构造 `turn/start` 或 `thread/settings/update` 使用的 `collaborationMode` 对象。 */
export function buildCodexCollaborationMode(
  kind: "plan" | "default",
  model: string,
  effort: string | null,
  developerInstructions?: string,
): CodexCollaborationMode {
  return {
    mode: kind,
    settings: {
      model,
      reasoning_effort: effort,
      // `plan` 模式下传 null 让 Codex 使用内置 Plan 协作指令，不覆盖其规划提示词。
      developer_instructions: kind === "plan" ? null : (developerInstructions ?? null),
    },
  };
}

/** 将 ACP `ContentBlock[]` 转换成 Codex `turn/start` 接受的 `UserInput[]` 及纯文本摘要。 */
export function convertPromptBlocksToCodex(prompt: unknown): {
  inputs: CodexUserInput[];
  plainText: string;
} {
  const inputs: CodexUserInput[] = [];
  const textParts: string[] = [];

  if (Array.isArray(prompt)) {
    for (const block of prompt) {
      if (!isRecord(block)) continue;
      if (block.type === "text" && typeof block.text === "string") {
        if (block.text) {
          inputs.push({ type: "text", text: block.text, text_elements: [] });
          textParts.push(block.text);
        }
      } else if (
        block.type === "image" &&
        typeof block.data === "string" &&
        typeof block.mimeType === "string" &&
        block.data.length > 0
      ) {
        inputs.push({
          type: "image",
          url: `data:${block.mimeType};base64,${block.data}`,
        });
      } else if (block.type === "resource" && isRecord(block.resource)) {
        const uri = typeof block.resource.uri === "string" ? block.resource.uri : "resource";
        if (typeof block.resource.text === "string") {
          const text = `[${uri}]\n${block.resource.text}`;
          inputs.push({ type: "text", text, text_elements: [] });
          textParts.push(text);
        }
      } else if (block.type === "resource_link" && typeof block.uri === "string") {
        const name = typeof block.name === "string" ? block.name : block.uri;
        const text = `[资源: ${name} (${block.uri})]`;
        inputs.push({ type: "text", text, text_elements: [] });
        textParts.push(text);
      }
    }
  }

  return {
    inputs,
    plainText: textParts.join("\n\n"),
  };
}

export function resolveCodexPath(rawPath: string, cwd: string, home = homedir()): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return cwd;
  const expanded = trimmed.startsWith("~/") ? join(home, trimmed.slice(2)) : trimmed;
  return isAbsolute(expanded) ? expanded : resolve(cwd, expanded);
}

function shortPreview(text: string, maxLen = 44): string {
  const firstLine = text.split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (!firstLine) return "";
  return firstLine.length > maxLen ? `${firstLine.slice(0, maxLen - 1).trimEnd()}…` : firstLine;
}

/** 根据 Codex 解析出的 `commandActions` 推导出更贴切的 ACP 工具类别、标题和跳转路径。 */
export function describeCodexCommand(
  command: string,
  commandActions: unknown,
  cwd: string,
): {
  kind: ToolKind;
  name: string;
  title: string;
  locations: ToolCallLocation[];
} {
  const actions = Array.isArray(commandActions)
    ? commandActions.filter((entry): entry is Record<string, unknown> => isRecord(entry))
    : [];
  const locations: ToolCallLocation[] = [];
  const seenPaths = new Set<string>();

  const pushPath = (rawPath: unknown) => {
    if (typeof rawPath !== "string" || !rawPath.trim()) return;
    const abs = resolveCodexPath(rawPath, cwd);
    if (seenPaths.has(abs)) return;
    seenPaths.add(abs);
    locations.push({ path: abs });
  };

  for (const action of actions) {
    if (action.type === "read" || action.type === "listFiles" || action.type === "search") {
      pushPath(action.path);
    }
  }

  if (actions.length > 0 && actions.every((a) => a.type === "read")) {
    const first = actions[0];
    const target =
      typeof first?.name === "string" && first.name.trim()
        ? first.name.trim()
        : typeof first?.path === "string" && first.path.trim()
          ? basename(first.path.trim())
          : "";
    return {
      kind: "read",
      name: "read",
      title: target ? mt("codex.tool.read", { target }) : mt("codex.tool.readDefault"),
      locations,
    };
  }

  if (actions.length > 0 && actions.every((a) => a.type === "search" || a.type === "listFiles")) {
    const first = actions[0];
    if (first?.type === "listFiles") {
      const target =
        typeof first.path === "string" && first.path.trim()
          ? basename(first.path.trim()) || first.path.trim()
          : "";
      return {
        kind: "search",
        name: "list_dir",
        title: target ? mt("codex.tool.list", { target }) : mt("codex.tool.listDefault"),
        locations,
      };
    }
    const query = typeof first?.query === "string" ? shortPreview(first.query, 36) : "";
    return {
      kind: "search",
      name: "search",
      title: query ? mt("codex.tool.search", { target: query }) : mt("codex.tool.searchDefault"),
      locations,
    };
  }

  const cmdPreview = shortPreview(command, 44);
  return {
    kind: "execute",
    name: "shell",
    title: cmdPreview ? mt("codex.tool.run", { target: cmdPreview }) : mt("codex.tool.runDefault"),
    locations,
  };
}

/** 构造 `fileChange` 的展示标题、路径列表和补丁文本内容。 */
export function describeCodexFileChanges(
  changes: unknown,
  cwd: string,
): {
  title: string;
  locations: ToolCallLocation[];
  content: ToolCallContent[];
} {
  const list = Array.isArray(changes)
    ? changes.filter((entry): entry is Record<string, unknown> => isRecord(entry))
    : [];
  const locations: ToolCallLocation[] = [];
  const content: ToolCallContent[] = [];
  const seenPaths = new Set<string>();

  for (const entry of list) {
    const rawPath = typeof entry.path === "string" ? entry.path.trim() : "";
    const absPath = rawPath ? resolveCodexPath(rawPath, cwd) : "";
    if (absPath && !seenPaths.has(absPath)) {
      seenPaths.add(absPath);
      locations.push({ path: absPath });
    }
    const diff = typeof entry.diff === "string" ? entry.diff : "";
    if (diff.trim()) {
      const header = rawPath ? `--- ${rawPath}\n` : "";
      const body = diff.startsWith("---") || diff.startsWith("diff ") ? diff : `${header}${diff}`;
      content.push({
        type: "content",
        content: { type: "text", text: body },
      });
    }
  }

  let title: string;
  if (locations.length === 1 && locations[0]) {
    const target = basename(locations[0].path) || locations[0].path;
    title = mt("codex.tool.edit", { target });
  } else if (locations.length > 1) {
    title = mt("codex.tool.editMulti", { count: locations.length });
  } else {
    title = mt("codex.tool.editDefault");
  }

  return { title, locations, content };
}

/** 将 Codex `CollabAgentTool` 映射为前端 `subagent.ts` 原生识别的工具名。 */
export function mapCodexCollabToolName(rawTool: unknown): string {
  switch (rawTool) {
    case "spawnAgent":
      return "spawn_agent";
    case "sendInput":
    case "sendMessage":
    case "followupTask":
      return "send_input";
    case "wait":
      return "wait_agent";
    case "closeAgent":
    case "interruptAgent":
      return "close_agent";
    case "resumeAgent":
      return "resume_agent";
    case "listAgents":
      return "list_agents";
    default:
      return typeof rawTool === "string" && rawTool ? rawTool : "collab_agent";
  }
}

function mapToolStatus(rawStatus: unknown, failedFallback = false): ToolCallStatus {
  if (failedFallback) return "failed";
  switch (rawStatus) {
    case "inProgress":
    case "in_progress":
      return "in_progress";
    case "failed":
    case "declined":
      return "failed";
    case "pending":
      return "pending";
    default:
      return "completed";
  }
}

function extractMcpToolContent(result: unknown, error: unknown): ToolCallContent[] {
  const contents: ToolCallContent[] = [];
  if (isRecord(result) && Array.isArray(result.content)) {
    for (const block of result.content) {
      if (!isRecord(block)) continue;
      if (block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
        contents.push({ type: "content", content: { type: "text", text: block.text } });
      } else if (
        block.type === "image" &&
        typeof block.data === "string" &&
        typeof block.mimeType === "string" &&
        block.data.length > 0
      ) {
        contents.push({
          type: "content",
          content: { type: "image", data: block.data, mimeType: block.mimeType },
        });
      }
    }
  }
  if (contents.length === 0 && isRecord(result) && result.structuredContent != null) {
    contents.push({
      type: "content",
      content: { type: "text", text: JSON.stringify(result.structuredContent, null, 2) },
    });
  }
  if (isRecord(error) && typeof error.message === "string" && error.message.trim()) {
    contents.push({
      type: "content",
      content: { type: "text", text: error.message.trim() },
    });
  }
  return contents;
}

function extractItemTimeMeta(item: Record<string, unknown>): Record<string, unknown> | undefined {
  const meta: Record<string, unknown> = {};
  if (typeof item.startedAtMs === "number" && Number.isFinite(item.startedAtMs)) {
    meta.startedAtMs = item.startedAtMs;
  }
  if (typeof item.completedAtMs === "number" && Number.isFinite(item.completedAtMs)) {
    meta.completedAtMs = item.completedAtMs;
  }
  return Object.keys(meta).length > 0 ? meta : undefined;
}

function buildToolSessionUpdate(
  phase: "start" | "complete" | "replay",
  payload: {
    toolCallId: string;
    title: string;
    name?: string;
    kind: ToolKind;
    status: ToolCallStatus;
    locations?: ToolCallLocation[];
    content?: ToolCallContent[];
    rawInput?: unknown;
    rawOutput?: unknown;
    _meta?: Record<string, unknown>;
  },
): SessionUpdate {
  if (phase === "complete") {
    return {
      sessionUpdate: "tool_call_update",
      ...payload,
    };
  }
  return {
    sessionUpdate: "tool_call",
    ...payload,
  };
}

/**
 * 将单条 Codex `ThreadItem` 转成对应的 ACP `tool_call` 或 `tool_call_update`（不含纯文本消息与思考）。
 * - `phase === "start"` 用于 `item/started`（输出 `tool_call` + `in_progress`）；
 * - `phase === "complete"` 用于 `item/completed`（输出 `tool_call_update` + 终态结果）；
 * - `phase === "replay"` 用于历史重放（直接输出已完结的 `tool_call`）。
 */
export function mapCodexItemToToolUpdate(
  item: Record<string, unknown>,
  cwd: string,
  phase: "start" | "complete" | "replay",
): CodexReplayUpdate | null {
  const type = typeof item.type === "string" ? item.type : "";
  const id = typeof item.id === "string" ? item.id : "";
  if (!id || !type) return null;

  const isDonePhase = phase !== "start";
  const timeMeta = extractItemTimeMeta(item);

  if (type === "commandExecution") {
    const command = typeof item.command === "string" ? item.command : "";
    const itemCwd = typeof item.cwd === "string" && item.cwd.trim() ? item.cwd.trim() : cwd;
    const desc = describeCodexCommand(command, item.commandActions, itemCwd);
    const exitCode = typeof item.exitCode === "number" ? item.exitCode : null;
    const failed =
      item.status === "failed" ||
      item.status === "declined" ||
      (isDonePhase && exitCode !== null && exitCode !== 0);
    const status: ToolCallStatus =
      phase === "start" ? "in_progress" : mapToolStatus(item.status, failed);
    const output = typeof item.aggregatedOutput === "string" ? item.aggregatedOutput : "";
    const content: ToolCallContent[] =
      isDonePhase && output ? [{ type: "content", content: { type: "text", text: output } }] : [];
    return {
      update: buildToolSessionUpdate(phase, {
        toolCallId: id,
        name: desc.name,
        title: desc.title,
        kind: desc.kind,
        status,
        locations: desc.locations,
        rawInput: { command, cwd: itemCwd },
        ...(content.length > 0 ? { content } : {}),
        ...(isDonePhase
          ? {
              rawOutput: {
                exitCode,
                durationMs: typeof item.durationMs === "number" ? item.durationMs : null,
                ...(output ? { output } : {}),
              },
            }
          : {}),
      }),
      meta: timeMeta,
    };
  }

  if (type === "fileChange") {
    const desc = describeCodexFileChanges(item.changes, cwd);
    const status: ToolCallStatus =
      phase === "start" ? "in_progress" : mapToolStatus(item.status, false);
    return {
      update: buildToolSessionUpdate(phase, {
        toolCallId: id,
        name: "apply_patch",
        title: desc.title,
        kind: "edit",
        status,
        locations: desc.locations,
        ...(desc.content.length > 0 ? { content: desc.content } : {}),
        ...(isDonePhase ? { rawOutput: { status: item.status } } : {}),
      }),
      meta: timeMeta,
    };
  }

  if (type === "mcpToolCall") {
    const server = typeof item.server === "string" ? item.server.trim() : "mcp";
    const tool = typeof item.tool === "string" ? item.tool.trim() : "tool";
    const fullName = `mcp__${server}__${tool}`;
    const hasError = item.error != null || item.status === "failed";
    const status: ToolCallStatus =
      phase === "start" ? "in_progress" : mapToolStatus(item.status, hasError);
    const content = isDonePhase ? extractMcpToolContent(item.result, item.error) : [];
    return {
      update: buildToolSessionUpdate(phase, {
        toolCallId: id,
        name: fullName,
        title: `${server}/${tool}`,
        kind: "other",
        status,
        rawInput: item.arguments,
        ...(content.length > 0 ? { content } : {}),
        ...(isDonePhase && (item.result != null || item.error != null)
          ? { rawOutput: item.error ?? item.result }
          : {}),
        _meta: {
          serverName: server,
          toolName: tool,
          isMcp: true,
        },
      }),
      meta: timeMeta,
    };
  }

  if (type === "collabAgentToolCall") {
    const name = mapCodexCollabToolName(item.tool);
    const receiverIds = Array.isArray(item.receiverThreadIds)
      ? item.receiverThreadIds.filter((entry): entry is string => typeof entry === "string")
      : [];
    const prompt = typeof item.prompt === "string" ? item.prompt : undefined;
    const model = typeof item.model === "string" ? item.model : undefined;
    const states = isRecord(item.agentsStates) ? item.agentsStates : undefined;
    const status: ToolCallStatus =
      phase === "start" ? "in_progress" : mapToolStatus(item.status, item.status === "failed");
    const firstReceiver = receiverIds[0];
    const content: ToolCallContent[] = firstReceiver
      ? [{ type: "session", sessionId: firstReceiver }]
      : [];
    return {
      update: buildToolSessionUpdate(phase, {
        toolCallId: id,
        name,
        title: name,
        kind: "other",
        status,
        rawInput: {
          ...(prompt ? { prompt } : {}),
          ...(model ? { model } : {}),
          ...(receiverIds.length > 0 ? { receiverThreadIds: receiverIds } : {}),
        },
        ...(content.length > 0 ? { content } : {}),
        ...(isDonePhase
          ? {
              rawOutput: {
                ...(firstReceiver ? { conversationId: firstReceiver } : {}),
                ...(receiverIds.length > 0 ? { receiverThreadIds: receiverIds } : {}),
                ...(states ? { agentsStates: states } : {}),
              },
            }
          : {}),
      }),
      meta: timeMeta,
    };
  }

  if (type === "webSearch") {
    const query = typeof item.query === "string" ? item.query.trim() : "";
    return {
      update: buildToolSessionUpdate(phase, {
        toolCallId: id,
        name: "web_search",
        title: query
          ? mt("codex.tool.webSearch", { target: shortPreview(query, 36) })
          : mt("codex.tool.webSearchDefault"),
        kind: "fetch",
        status: phase === "start" ? "in_progress" : "completed",
        rawInput: { query, ...(item.action ? { action: item.action } : {}) },
      }),
      meta: timeMeta,
    };
  }

  if (type === "imageView") {
    const rawPath = typeof item.path === "string" ? item.path.trim() : "";
    const absPath = rawPath ? resolveCodexPath(rawPath, cwd) : "";
    const target = absPath ? basename(absPath) || absPath : "";
    return {
      update: buildToolSessionUpdate(phase, {
        toolCallId: id,
        name: "view_image",
        title: target ? mt("codex.tool.imageView", { target }) : mt("codex.tool.imageViewDefault"),
        kind: "read",
        status: phase === "start" ? "in_progress" : "completed",
        locations: absPath ? [{ path: absPath }] : [],
        rawInput: absPath ? { path: absPath } : undefined,
      }),
      meta: timeMeta,
    };
  }

  if (type === "contextCompaction" && isDonePhase) {
    return {
      update: {
        sessionUpdate: "compaction_update",
        compactionId: id,
        status: "completed",
      },
      meta: timeMeta,
    };
  }

  return null;
}

/** 将 `turn/plan/updated` 里的步骤数组映射成 ACP `PlanEntry[]`。 */
export function mapCodexPlanSteps(rawSteps: unknown): PlanEntry[] {
  if (!Array.isArray(rawSteps)) return [];
  const entries: PlanEntry[] = [];
  for (const item of rawSteps) {
    if (!isRecord(item) || typeof item.step !== "string" || !item.step.trim()) continue;
    const status =
      item.status === "completed"
        ? "completed"
        : item.status === "inProgress" || item.status === "in_progress"
          ? "in_progress"
          : "pending";
    entries.push({
      content: item.step.trim(),
      priority: "medium",
      status,
    });
  }
  return entries;
}

function userInputItemToAcpBlocks(rawContent: unknown): ContentBlock[] {
  if (!Array.isArray(rawContent)) return [];
  const blocks: ContentBlock[] = [];
  for (const entry of rawContent) {
    if (!isRecord(entry)) continue;
    if (entry.type === "text" && typeof entry.text === "string" && entry.text) {
      blocks.push({ type: "text", text: entry.text });
    } else if (entry.type === "image" && typeof entry.url === "string") {
      const match = /^data:([^;]+);base64,(.+)$/s.exec(entry.url);
      if (match?.[1] && match[2]) {
        blocks.push({ type: "image", mimeType: match[1], data: match[2] });
      }
    } else if (entry.type === "localImage" && typeof entry.path === "string" && entry.path.trim()) {
      blocks.push({
        type: "resource_link",
        uri: `file://${entry.path.trim()}`,
        name: basename(entry.path.trim()),
      });
    }
  }
  return blocks;
}

/** 将 `thread/resume` 或 `thread/read` 返回的历史 `turns[]` 转为按时间顺序排列的 ACP 重放事件。 */
export function replayCodexTurns(rawTurns: unknown, cwd: string): CodexReplayUpdate[] {
  if (!Array.isArray(rawTurns)) return [];
  const updates: CodexReplayUpdate[] = [];

  for (const rawTurn of rawTurns) {
    if (!isRecord(rawTurn) || !Array.isArray(rawTurn.items)) continue;
    const turnStartedAtMs =
      typeof rawTurn.startedAt === "number" && Number.isFinite(rawTurn.startedAt)
        ? rawTurn.startedAt * 1000
        : undefined;

    for (const rawItem of rawTurn.items) {
      if (!isRecord(rawItem) || typeof rawItem.type !== "string") continue;
      const itemMeta =
        extractItemTimeMeta(rawItem) ??
        (turnStartedAtMs !== undefined ? { startedAtMs: turnStartedAtMs } : undefined);

      if (rawItem.type === "userMessage") {
        const blocks = userInputItemToAcpBlocks(rawItem.content);
        for (const block of blocks) {
          updates.push({
            update: {
              sessionUpdate: "user_message_chunk",
              content: block,
            },
            meta: itemMeta,
          });
        }
        continue;
      }

      if (rawItem.type === "reasoning") {
        const summaryParts = Array.isArray(rawItem.summary)
          ? rawItem.summary.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          : [];
        const contentParts = Array.isArray(rawItem.content)
          ? rawItem.content.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          : [];
        const text = (summaryParts.length > 0 ? summaryParts : contentParts).join("\n\n").trim();
        if (text) {
          updates.push({
            update: {
              sessionUpdate: "agent_thought_chunk",
              messageId: typeof rawItem.id === "string" ? rawItem.id : undefined,
              content: { type: "text", text },
            },
            meta: itemMeta,
          });
        }
        continue;
      }

      if (rawItem.type === "agentMessage") {
        const text = typeof rawItem.text === "string" ? rawItem.text : "";
        if (text) {
          updates.push({
            update: {
              sessionUpdate: "agent_message_chunk",
              messageId: typeof rawItem.id === "string" ? rawItem.id : undefined,
              content: { type: "text", text },
            },
            meta: itemMeta,
          });
        }
        if (Array.isArray(rawItem.questions) && rawItem.questions.length > 0) {
          updates.push({
            update: {
              sessionUpdate: "tool_call",
              toolCallId:
                typeof rawItem.id === "string" ? `${rawItem.id}-questions` : `q-${updates.length}`,
              name: "request_user_input",
              title: mt("codex.tool.userInput"),
              kind: "other",
              status: "completed",
              rawInput: { questions: rawItem.questions },
            },
            meta: itemMeta,
          });
        }
        continue;
      }

      if (rawItem.type === "plan") {
        const text = typeof rawItem.text === "string" ? rawItem.text.trim() : "";
        if (text) {
          updates.push({
            update: {
              sessionUpdate: "agent_message_chunk",
              messageId: typeof rawItem.id === "string" ? rawItem.id : undefined,
              content: { type: "text", text },
            },
            meta: itemMeta,
          });
        }
        continue;
      }

      // 历史重放里的工具调用直接作为已完结的 `tool_call` 发给前端，避免无前置项被忽略。
      const mapped = mapCodexItemToToolUpdate(rawItem, cwd, "replay");
      if (mapped) {
        updates.push({
          update: mapped.update,
          meta: mapped.meta ?? itemMeta,
        });
      }
    }
  }

  return updates;
}

/**
 * 解析前端 `<CodingQuestionnaire />` 提交的回复文本（或用户直接在输入框手打的回复），
 * 映射回 Codex `item/tool/requestUserInput` 所需的 `{ answers: { [id]: { answers: string[] } } }`。
 */
export function parseCodexUserInputAnswers(
  rawText: string,
  questions: readonly CodexUserInputQuestion[],
): Record<string, { answers: string[] }> {
  const answers: Record<string, { answers: string[] }> = {};
  if (questions.length === 0) return answers;

  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return answers;

  const headings = questions.map((q) => ({
    q,
    candidates: q.header?.trim()
      ? [
          `${q.header.trim()}：${q.question.trim()}`,
          `${q.header.trim()}: ${q.question.trim()}`,
          q.question.trim(),
        ]
      : [q.question.trim()],
  }));

  const matches: Array<{ q: CodexUserInputQuestion; start: number; bodyStart: number }> = [];
  let cursor = 0;
  let allMatched = true;

  for (const entry of headings) {
    let foundIndex = -1;
    let matchedHeading = "";
    for (const candidate of entry.candidates) {
      if (!candidate) continue;
      const idx = normalized.indexOf(candidate, cursor);
      if (idx !== -1 && (foundIndex === -1 || idx < foundIndex)) {
        foundIndex = idx;
        matchedHeading = candidate;
      }
    }
    if (foundIndex === -1) {
      allMatched = false;
      break;
    }
    const afterHeading = foundIndex + matchedHeading.length;
    if (normalized[afterHeading] !== "\n") {
      allMatched = false;
      break;
    }
    matches.push({ q: entry.q, start: foundIndex, bodyStart: afterHeading + 1 });
    cursor = afterHeading + 1;
  }

  if (allMatched && matches.length === questions.length) {
    for (let i = 0; i < matches.length; i += 1) {
      const current = matches[i];
      if (!current) continue;
      const next = matches[i + 1];
      const rawBody = normalized.slice(current.bodyStart, next ? next.start : undefined).trim();
      if (!rawBody) {
        answers[current.q.id] = { answers: [] };
        continue;
      }
      // 前端多选使用 `、` 拼接；只有当拆分后各项与选项匹配时才拆成数组，避免误拆用户手写句里的顿号。
      const optionLabels = new Set(
        (current.q.options ?? []).map((opt) => opt.label.trim()).filter(Boolean),
      );
      const splitParts = rawBody
        .split("、")
        .map((part) => part.trim())
        .filter(Boolean);
      const shouldSplit =
        splitParts.length > 1 &&
        optionLabels.size > 0 &&
        splitParts.some((part) => optionLabels.has(part));
      answers[current.q.id] = { answers: shouldSplit ? splitParts : [rawBody] };
    }
    return answers;
  }

  // 用户没有通过表单而是直接手打回复时，把整段文本兜底填给第一道（或每道）问题，保证不会卡死。
  if (questions.length === 1 && questions[0]) {
    answers[questions[0].id] = { answers: [normalized] };
  } else {
    for (const q of questions) {
      answers[q.id] = { answers: [normalized] };
    }
  }
  return answers;
}
