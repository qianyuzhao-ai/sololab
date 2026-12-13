/**
 * ACP Agent 中心：全应用统一管理多个已启用的 ACP Agent 连接与会话路由。
 *
 * 界面经 IPC 使用它，以后的 personal agent 也可以直接在主进程里调。
 * 中心负责：
 * - 按 `AgentConfigStore` 的 `enabledPresetIds` 为每个已启用 Agent 维护独立子进程与 ACP 握手；
 * - 汇总所有已启用 Agent 的会话列表（打上 `presetId` 来源标记），并按会话归属精准路由
 *   new/load/fork/close/prompt/cancel/setConfigOption/setMode，且在 new/load/fork 时自动挂载本机 `sololab_notes` HTTP MCP；
 * - 暂存尚未答复的 `session/request_permission` 请求，界面刷新或重新订阅时自动补发；
 * - 记录每个新建/分叉会话的发起方（`ThreadOrigins`）；
 * - 单个 Agent 进程意外退出时独立退避重启（最多连续 5 次，稳定运行 60 秒后计数清零），不影响其他 Agent；
 * - 检测到 ACP `auth_required`（-32000）错误时推送带 `presetId` 的 `authRequired` 事件，引导用户用官方 CLI 登录。
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, isAbsolute, resolve } from "node:path";
import {
  AcpClient,
  type AgentConnectionState,
  type AgentEvent,
  AgentRpcError,
  type AvailableCommand,
  type CloseSessionResponse,
  type ContentBlock,
  type ForkSessionResponse,
  type Implementation,
  type InitializeResponse,
  isAuthRequiredError,
  type LineTransport,
  type LoadSessionResponse,
  type McpServer,
  type PendingPermission,
  type PromptResponse,
  type RequestPermissionOutcome,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionConfigSelectGroup,
  type SessionConfigSelectOption,
  type SessionModeState,
  type SetSessionConfigOptionRequest,
  type SetSessionConfigOptionResponse,
  type SetSessionModeResponse,
} from "@sololab/agent-protocol";
import type {
  AgentArchiveSessionParams,
  AgentCancelParams,
  AgentCloseSessionParams,
  AgentConfigInput,
  AgentConfigSnapshot,
  AgentConnectResult,
  AgentDeleteSessionParams,
  AgentDeleteSessionResult,
  AgentForkSessionParams,
  AgentInstanceStatus,
  AgentListSessionsParams,
  AgentListSessionsResult,
  AgentLoadSessionParams,
  AgentMcpStatus,
  AgentNewSessionParams,
  AgentNewSessionResult,
  AgentPreset,
  AgentPresetId,
  AgentProbeResult,
  AgentPromptInput,
  AgentPromptParams,
  AgentPurgeDeletedFailure,
  AgentPurgeDeletedSessionsResult,
  AgentSessionInfo,
  AgentSessionMeta,
  AgentSetConfigOptionParams,
  AgentSetModeParams,
  AgentStatus,
  AgentUnarchiveSessionParams,
  AgentUpdateSessionMetaParams,
  ArchivedAgentSession,
  DeletedAgentSession,
} from "../shared/agent.ts";
import { wrapInjectedMemoryBlock } from "../shared/memory.ts";
import { wrapInjectedSkillsBlock } from "../shared/skills.ts";
import { AgentBridge, type AgentLaunch, type AgentProcessBridge } from "./agent-bridge.ts";
import type { AgentConfigStore } from "./agent-config.ts";
import { type AgentSessionsStateStore, sessionStateKey } from "./agent-sessions-state.ts";
import { AgySubagentWatcher } from "./agy-subagent-watcher.ts";
import { BROWSER_MCP_NAME } from "./browser-mcp.ts";
import { CANVAS_MCP_NAME } from "./canvas-mcp.ts";
import { CodexAcpBridge, cloneCodexModes } from "./codex-acp-bridge.ts";
import { mt } from "./i18n/index.ts";
import { MEMORY_MCP_NAME } from "./memory-mcp.ts";
import { NOTES_MCP_NAME } from "./notes-mcp.ts";
import { clonePiModes, PiAcpBridge } from "./pi-acp-bridge.ts";
import type { SessionPastedImagesStore } from "./session-pasted-images.ts";
import type { ThreadOrigin, ThreadOrigins } from "./thread-origins.ts";
import type { UsageTracker } from "./usage-tracker.ts";

/** 意外退出后的重启退避间隔。用完后停止自动重启，等待用户手动重连。 */
const RESTART_DELAYS_MS = [500, 1000, 2000, 4000, 8000];
/** 稳定运行满 60 秒后退出不算连续崩溃，重启次数归零。 */
const STABLE_MS = 60_000;
/** 单张本地图片附件最大 5 MB，避免 base64 编码后超过 stdio 8 MB 单行消息限制。 */
const MAX_LOCAL_IMAGE_BYTES = 5 * 1024 * 1024;
/** 多 Agent 汇总拉取会话时，单个 Agent 最多翻页数，防止坏游标死循环。 */
const MAX_LIST_PAGES_PER_AGENT = 20;
/** 调用官方 CLI 子命令物理删除会话的超时时间。 */
const CLI_DELETE_TIMEOUT_MS = 30_000;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
};

type PendingPermissionEntry = {
  presetId: AgentPresetId;
  permission: PendingPermission;
  resolve: (response: RequestPermissionResponse) => void;
  cleanup: () => void;
};

type AgentSlot = {
  presetId: AgentPresetId;
  bridge: AgentProcessBridge;
  transport: {
    messages: Set<(line: string) => void>;
    closes: Set<(reason: string) => void>;
  };
  client: AcpClient | undefined;
  initialized: InitializeResponse | undefined;
  preset: AgentPreset | undefined;
  modelContextSizes: Map<string, number>;
  connecting: Promise<InitializeResponse> | undefined;
  state: AgentConnectionState;
  lastReason: string | undefined;
  startedAt: number;
  restartAttempts: number;
  restartTimer: NodeJS.Timeout | undefined;
  stopping: boolean;
};

export type AgentCenterOptions = {
  config: AgentConfigStore;
  clientInfo: Implementation;
  origins: ThreadOrigins;
  /** 可选：本地会话归档与永久隐藏状态存储。 */
  sessionStates?: AgentSessionsStateStore;
  /** 可选：聊天粘贴图片按会话关联索引，删除会话时自动回收无引用图片。 */
  pastedImages?: SessionPastedImagesStore;
  /** 测试用：覆盖 agy / grok 官方 CLI 删除子命令调用。 */
  cliDeleteOverride?: (params: {
    presetId: "agy" | "grok";
    sessionId: string;
  }) => Promise<{ deleted: boolean; reason?: string }>;
  /** 可选：读取当前本机 sololab_notes HTTP MCP 地址。 */
  getNotesMcpUrl?: () => Promise<string | undefined>;
  /** 可选：读取当前本机 sololab_memory HTTP MCP 地址。 */
  getMemoryMcpUrl?: () => Promise<string | undefined>;
  /** 可选：读取当前本机 sololab_canvas HTTP MCP 地址。 */
  getCanvasMcpUrl?: () => Promise<string | undefined>;
  /** 可选：读取当前本机 sololab_browser HTTP MCP 地址。 */
  getBrowserMcpUrl?: () => Promise<string | undefined>;
  /** 可选：读取用户配置的外部 MCP（stdio / http / sse），随会话下发给 ACP Agent。 */
  getExternalMcpServers?: () => Promise<McpServer[]>;
  /** 可选：读取外部 MCP 状态摘要，用于前端连接器与 @ 菜单展示。 */
  getExternalMcpStatuses?: () => Promise<AgentMcpStatus[]>;
  /** 可选：读取已启用 CLI 原生 MCP 状态摘要，用于前端连接器与 @ 菜单展示。 */
  getCliMcpStatuses?: () => Promise<AgentMcpStatus[]>;
  /** 可选：查询指定 Agent 在其 CLI 原生配置中已启用的 MCP 名称集合（小写），建会话时跳过同名重复注入。 */
  getCliMcpNamesForPreset?: (presetId: AgentPresetId, cwd?: string) => Promise<ReadonlySet<string>>;
  /** 可选：读取需要自动带入新会话的常驻记忆提示文本。 */
  getMemoryPrompt?: () => string;
  /** 可选：读取需要自动带入新会话的全局 `~/.agents/skills/` 渐进式 Skill 索引文本。 */
  getSkillsPrompt?: () => Promise<string> | string;
  /** 可选：「无项目新聊天」省略 cwd 时的回退工作目录，默认 os.homedir()。 */
  defaultCwd?: string;
  /** 可选：ACP 会话用量与活跃任务跟踪器。 */
  usageTracker?: UsageTracker;
  /** 测试用：自定义子进程启动命令，跳过本机 CLI 路径解析。 */
  launchOverride?: (presetId?: AgentPresetId) => Promise<AgentLaunch & { preset?: AgentPreset }>;
  /** 可选：Pi 桥接扩展的写盘目录。 */
  piExtensionDir?: string;
  /** 测试用：覆盖 Pi 会话目录。 */
  piSessionsDir?: string;
  /** 可选：Codex 服务端推送实时配额变更通知时的回调。 */
  onCodexRateLimitsUpdated?: (payload: unknown) => void;
  /** 可选：从 Antigravity 会话 `_meta.antigravity.tier` 自动识别出套餐标签时的回调。 */
  onAgyPlanLabelDetected?: (planLabel: string) => void;
  /** 测试用：覆盖自动重启退避序列与稳定时长。 */
  restartDelaysMs?: number[];
  stableMs?: number;
};

const GROK_DEFAULT_CONTEXT_TOKENS = 256_000;
const COST_USD_TICKS_PER_USD = 1e10;

/**
 * Grok Build CLI 在 session/new 中暂不返回标准 modes，但服务端支持 session/set_mode
 * （default / plan / ask）以及 `/always-approve on|off`。在这里补齐统一的模式列表。
 */
export const GROK_DEFAULT_MODES: SessionModeState = {
  currentModeId: "default",
  availableModes: [
    {
      id: "default",
      name: "default",
      get description() {
        return mt("agent.mode.default");
      },
    },
    {
      id: "auto",
      name: "always-approve",
      get description() {
        return mt("agent.mode.alwaysApprove");
      },
    },
    {
      id: "plan",
      name: "plan",
      get description() {
        return mt("agent.mode.plan");
      },
    },
    {
      id: "ask",
      name: "ask",
      get description() {
        return mt("agent.mode.ask");
      },
    },
  ],
};

function cloneGrokModes(currentModeId = "default"): SessionModeState {
  return {
    currentModeId,
    availableModes: GROK_DEFAULT_MODES.availableModes.map((mode) => ({ ...mode })),
  };
}

function extractModelContextSizesFromRaw(rawModels: unknown, target: Map<string, number>): void {
  if (!Array.isArray(rawModels)) return;
  for (const item of rawModels) {
    if (!isRecord(item)) continue;
    const modelId = typeof item.modelId === "string" ? item.modelId.trim() : "";
    const meta = isRecord(item._meta) ? item._meta : undefined;
    const total = meta?.totalContextTokens;
    if (modelId && typeof total === "number" && Number.isFinite(total) && total > 0) {
      target.set(modelId, Math.round(total));
    }
  }
}

function extractCurrentModelValue(
  configOptions?: SessionConfigOption[] | null,
  models?: unknown,
): string | undefined {
  if (configOptions?.length) {
    const modelOption =
      configOptions.find((option) => option.category === "model") ??
      configOptions.find((option) => option.id === "model");
    if (
      modelOption &&
      modelOption.type !== "boolean" &&
      typeof modelOption.currentValue === "string" &&
      modelOption.currentValue.trim()
    ) {
      return modelOption.currentValue.trim();
    }
  }
  if (
    isRecord(models) &&
    typeof models.currentModelId === "string" &&
    models.currentModelId.trim()
  ) {
    return models.currentModelId.trim();
  }
  return undefined;
}

function extractResponseModels(response: unknown): unknown {
  return isRecord(response) ? response.models : undefined;
}

function hasModeOption(
  configOptions?: SessionConfigOption[] | null,
  modes?: SessionModeState | null,
): boolean {
  if (modes?.availableModes?.length) return true;
  return Boolean(
    configOptions?.some(
      (option) => option.type === "select" && (option.category === "mode" || option.id === "mode"),
    ),
  );
}

/** 为不返回初始 modes 的预设（例如 Grok）提供握手阶段模式预览。 */
export function extractInitialModes(
  presetId: AgentPresetId,
  initialized: InitializeResponse | undefined,
): SessionModeState | undefined {
  if (!initialized) return undefined;
  if (presetId === "grok") return cloneGrokModes("default");
  if (presetId === "codex") return cloneCodexModes("default");
  if (presetId === "pi") return clonePiModes("default");
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 从 Antigravity CLI（`agy acp`）的 `_meta.antigravity.tier` 提取简洁的套餐标签
 * （例如 `Google AI Ultra` → `Ultra`、`g1-pro-tier` → `Pro`）。
 */
export function extractAgyPlanLabelFromMeta(meta: unknown): string | undefined {
  if (!isRecord(meta)) return undefined;
  const agy = meta.antigravity;
  if (!isRecord(agy)) return undefined;
  const tier = agy.tier;
  if (!isRecord(tier)) return undefined;

  const rawName = typeof tier.name === "string" ? tier.name.trim() : "";
  const rawId = typeof tier.id === "string" ? tier.id.trim() : "";
  const combined = `${rawName} ${rawId}`.toLowerCase();

  if (/\bultra\b|ultra[-_]tier/.test(combined)) return "Ultra";
  if (/\bpro\b|pro[-_]tier/.test(combined)) return "Pro";
  if (/\bfree\b|free[-_]tier/.test(combined)) return "Free";

  if (rawName) {
    const shortened = rawName.replace(/^google\s+(?:one\s+)?ai\s+/i, "").trim();
    return shortened || rawName;
  }
  return undefined;
}

const MEMORY_MCP_TOOL_NAME_RE = /^(?:mcp__?)?sololab_memory(?:__|[_:/.])(remember|recall|forget)$/i;

const AUTO_APPROVAL_MODE_KEYS = new Set([
  "auto",
  "autoapprove",
  "alwaysapprove",
  "bypasspermissions",
  "dontask",
  "fullaccess",
  "fullauto",
  "yolo",
]);

function normalizeModeKey(value?: string | null): string {
  return typeof value === "string"
    ? value
        .trim()
        .toLowerCase()
        .replace(/[\s_'-]+/g, "")
    : "";
}

/** 识别当前会话模式是否属于完全自动（Auto）审批模式。 */
export function isAutoApprovalMode(modeId?: string | null, modeName?: string | null): boolean {
  const idKey = normalizeModeKey(modeId);
  if (idKey && AUTO_APPROVAL_MODE_KEYS.has(idKey)) return true;
  const nameKey = normalizeModeKey(modeName);
  return Boolean(nameKey && AUTO_APPROVAL_MODE_KEYS.has(nameKey));
}

const BUILTIN_SOLOLAB_MCP_SERVERS = [
  NOTES_MCP_NAME,
  MEMORY_MCP_NAME,
  CANVAS_MCP_NAME,
  BROWSER_MCP_NAME,
] as const;

const BUILTIN_SOLOLAB_MCP_TOOL_NAMES = new Set([
  "notes_list",
  "notes_search",
  "notes_read",
  "notes_create",
  "notes_append",
  "notes_replace_block",
  "notes_delete_block",
  "notes_edit_blocks",
  "notes_rename",
  "notes_move",
  "canvas_list",
  "canvas_read",
  "canvas_create",
  "canvas_set_elements",
  "canvas_add_elements",
  "canvas_update_elements",
  "canvas_delete_elements",
  "canvas_rename",
  "browser_list_tabs",
  "browser_open",
  "browser_select_tab",
  "browser_close_tab",
  "browser_navigate",
  "browser_snapshot",
  "browser_screenshot",
  "browser_click",
  "browser_hover",
  "browser_resize",
  "browser_type",
  "browser_press_key",
  "browser_scroll",
  "browser_wait",
  "browser_console",
  "browser_network",
  "browser_evaluate",
]);

const MCP_DOUBLE_UNDERSCORE_RE = /^mcp__[^_\s]\S*__.+/i;
const MCP_SINGLE_UNDERSCORE_RE = /^mcp_[a-z0-9][a-z0-9._-]*_.+/i;
const MCP_PREFIX_SEP_RE = /^mcp[:/.]\S+/i;
const MCP_WRAPPER_TOOL_RE = /^(?:call_mcp_tool|use_mcp_tool|access_mcp_resource|mcp_call_tool)$/i;
const MCP_RESOURCE_TOOL_RE = /^(?:list_resources|read_resource)$/i;
const MCP_READABLE_TITLE_RE = /^mcp(?:\s+(?:tool|server|resource))?\s*[:：/]\s*\S+/i;
const MCP_TITLE_SUFFIX_RE = /(?:\(mcp\)|\[mcp\])$/i;

export type McpToolCallLike = {
  name?: string | null;
  title?: string | null;
  kind?: string | null;
  rawInput?: unknown;
  _meta?: unknown;
};

export type McpToolMatchContext = {
  knownToolName?: string;
  knownTitles?: readonly string[];
  knownRawInput?: unknown;
  knownMeta?: Record<string, unknown>;
  requestMeta?: unknown;
  knownServerNames?: ReadonlySet<string>;
};

type ToolCallSnapshot = {
  name?: string;
  titles: string[];
  rawInput?: unknown;
  meta?: Record<string, unknown>;
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasNonEmptyString(record: Record<string, unknown>, keys: readonly string[]): boolean {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return true;
  }
  return false;
}

function matchesMcpToolName(
  rawName: string,
  knownServers: ReadonlySet<string>,
  effectiveRawInput: unknown,
): boolean {
  const name = rawName.trim();
  if (!name) return false;
  if (
    MCP_DOUBLE_UNDERSCORE_RE.test(name) ||
    MCP_SINGLE_UNDERSCORE_RE.test(name) ||
    MCP_PREFIX_SEP_RE.test(name)
  ) {
    return true;
  }
  if (MCP_WRAPPER_TOOL_RE.test(name)) return true;
  if (
    MCP_RESOURCE_TOOL_RE.test(name) &&
    isRecord(effectiveRawInput) &&
    hasNonEmptyString(effectiveRawInput, ["ServerName", "serverName", "server_name"])
  ) {
    return true;
  }
  const lower = name.toLowerCase();
  if (BUILTIN_SOLOLAB_MCP_TOOL_NAMES.has(lower)) return true;
  const stripped = lower.replace(/^mcp__?/, "");
  for (const server of knownServers) {
    if (!stripped.startsWith(server)) continue;
    const rest = stripped.slice(server.length);
    if (/^(?:__|[_:/.])\S+/.test(rest)) return true;
  }
  return false;
}

/** 识别任意 MCP 工具调用（内置 / 外部 / 全局 CLI），用于 Auto 模式下免弹窗自动放行。 */
export function isMcpToolCall(toolCall: McpToolCallLike, context?: McpToolMatchContext): boolean {
  const knownServers = new Set<string>(BUILTIN_SOLOLAB_MCP_SERVERS);
  if (context?.knownServerNames) {
    for (const server of context.knownServerNames) {
      const normalized = server.trim().toLowerCase();
      if (normalized) knownServers.add(normalized);
    }
  }
  const effectiveRawInput =
    toolCall.rawInput !== undefined ? toolCall.rawInput : context?.knownRawInput;

  const metaToolNames: string[] = [];
  for (const meta of [toolCall._meta, context?.knownMeta, context?.requestMeta]) {
    if (!isRecord(meta)) continue;
    if (
      hasNonEmptyString(meta, ["serverName", "mcpServer", "mcp_server", "mcpServerName", "server"])
    ) {
      return true;
    }
    if (meta.isMcp === true || meta.source === "mcp" || meta.type === "mcp" || isRecord(meta.mcp)) {
      return true;
    }
    if (isRecord(meta.claudeCode) && typeof meta.claudeCode.toolName === "string") {
      const nested = meta.claudeCode.toolName.trim();
      if (nested) {
        if (matchesMcpToolName(nested, knownServers, effectiveRawInput)) return true;
        metaToolNames.push(nested);
      }
    }
    if (isRecord(meta["x.ai/tool"]) && typeof meta["x.ai/tool"].name === "string") {
      const nested = meta["x.ai/tool"].name.trim();
      if (nested) {
        if (matchesMcpToolName(nested, knownServers, effectiveRawInput)) return true;
        metaToolNames.push(nested);
      }
    }
    for (const key of ["toolName", "tool"] as const) {
      if (typeof meta[key] === "string" && meta[key].trim()) {
        metaToolNames.push(meta[key].trim());
      }
    }
  }

  const explicitNames = [toolCall.name, context?.knownToolName, ...metaToolNames]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());
  if (explicitNames.length > 0) {
    return explicitNames.some((name) => matchesMcpToolName(name, knownServers, effectiveRawInput));
  }

  const titles = [toolCall.title, ...(context?.knownTitles ?? [])]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());
  for (const rawTitle of titles) {
    if (!/\s/.test(rawTitle) && matchesMcpToolName(rawTitle, knownServers, effectiveRawInput)) {
      return true;
    }
    if (toolCall.kind !== "execute") {
      if (MCP_READABLE_TITLE_RE.test(rawTitle) || MCP_TITLE_SUFFIX_RE.test(rawTitle)) {
        return true;
      }
      for (const server of knownServers) {
        const pattern = new RegExp(
          `^(?:(?:call|use|run|invoke|tool|调用)\\s+(?:mcp\\s+(?:tool\\s+)?)?)?${escapeRegExp(server)}(?:__|[_:/.]|\\s*[:/]\\s*)\\S+`,
          "i",
        );
        if (pattern.test(rawTitle)) return true;
      }
    }
  }
  return false;
}

function flattenConfigSelectOptions(
  options: Array<SessionConfigSelectOption | SessionConfigSelectGroup>,
): SessionConfigSelectOption[] {
  return options.flatMap((entry) => ("options" in entry ? entry.options : [entry]));
}

function extractSessionMode(
  configOptions?: SessionConfigOption[] | null,
  modes?: SessionModeState | null,
): { id: string; name?: string; configId?: string } | undefined {
  if (configOptions?.length) {
    const modeOption = configOptions.find(
      (option) => option.type === "select" && (option.category === "mode" || option.id === "mode"),
    );
    if (modeOption && modeOption.type === "select") {
      const id = typeof modeOption.currentValue === "string" ? modeOption.currentValue.trim() : "";
      if (id) {
        const selected = flattenConfigSelectOptions(modeOption.options).find(
          (entry) => entry.value === id,
        );
        return {
          id,
          ...(selected?.name?.trim() ? { name: selected.name.trim() } : {}),
          configId: modeOption.id,
        };
      }
    }
  }
  const modeId = typeof modes?.currentModeId === "string" ? modes.currentModeId.trim() : "";
  if (modeId) {
    const matched = modes?.availableModes?.find((entry) => entry.id === modeId);
    return {
      id: modeId,
      ...(matched?.name?.trim() ? { name: matched.name.trim() } : {}),
    };
  }
  return undefined;
}

/** 识别 sololab_memory MCP 工具调用，用于免弹窗自动放行。 */
export function isMemoryMcpToolCall(
  toolCall: { name?: string | null; title?: string | null; _meta?: unknown },
  knownToolName?: string,
): boolean {
  for (const candidate of [toolCall.name, knownToolName, toolCall.title]) {
    if (typeof candidate === "string" && MEMORY_MCP_TOOL_NAME_RE.test(candidate.trim())) {
      return true;
    }
  }
  if (isRecord(toolCall._meta)) {
    const server =
      typeof toolCall._meta.serverName === "string"
        ? toolCall._meta.serverName
        : typeof toolCall._meta.mcpServer === "string"
          ? toolCall._meta.mcpServer
          : typeof toolCall._meta.server === "string"
            ? toolCall._meta.server
            : "";
    const tool =
      typeof toolCall._meta.toolName === "string"
        ? toolCall._meta.toolName
        : typeof toolCall._meta.tool === "string"
          ? toolCall._meta.tool
          : "";
    if (server.trim() === MEMORY_MCP_NAME && /^(remember|recall|forget)$/i.test(tool.trim())) {
      return true;
    }
  }
  return false;
}

function extractThoughtOptionFromModelMeta(
  rawMeta: Record<string, unknown> | undefined,
): Extract<SessionConfigOption, { type: "select" }> | null {
  if (!rawMeta || rawMeta.supportsReasoningEffort === false) return null;
  const efforts = Array.isArray(rawMeta.reasoningEfforts) ? rawMeta.reasoningEfforts : [];
  const effortOptions = efforts
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item) => {
      const value =
        typeof item.value === "string" ? item.value : typeof item.id === "string" ? item.id : "";
      const name =
        typeof item.label === "string" && item.label.trim()
          ? item.label
          : typeof item.name === "string" && item.name.trim()
            ? item.name
            : value;
      const description = typeof item.description === "string" ? item.description : undefined;
      return value ? { value, name, ...(description ? { description } : {}) } : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const firstEffort = effortOptions[0];
  if (!firstEffort) return null;
  const optionId =
    typeof rawMeta.reasoningEffortId === "string" && rawMeta.reasoningEffortId.trim()
      ? rawMeta.reasoningEffortId.trim()
      : "reasoning_effort";
  const currentEffort =
    typeof rawMeta.reasoningEffort === "string" &&
    effortOptions.some((item) => item.value === rawMeta.reasoningEffort)
      ? rawMeta.reasoningEffort
      : firstEffort.value;
  return {
    id: optionId,
    name: optionId === "thought_level" ? "Thinking Level" : "Reasoning Effort",
    category: "thought_level",
    type: "select",
    currentValue: currentEffort,
    options: effortOptions,
  };
}

const AGY_THREE_STOP_OPTIONS = [
  { value: "low", name: "Low" },
  { value: "medium", name: "Medium" },
  { value: "high", name: "High" },
];

const AGY_FOUR_STOP_OPTIONS = [...AGY_THREE_STOP_OPTIONS, { value: "xhigh", name: "Extra High" }];

function agyThoughtOption(
  currentValue: string,
  options: Array<{ value: string; name: string }>,
): Extract<SessionConfigOption, { type: "select" }> {
  return {
    id: "thought_level",
    name: "Thinking Level",
    category: "thought_level",
    type: "select",
    currentValue,
    options: options.map((item) => ({ ...item })),
  };
}

/**
 * Antigravity CLI（agy acp）握手阶段不返回全量模型的 thought_level，
 * 提供官方实测的初始档位映射作为草稿态兜底；真实会话返回后会自动覆盖。
 */
function buildAgyFallbackThoughtLevels(): Record<
  string,
  Extract<SessionConfigOption, { type: "select" }> | null
> {
  return {
    "gemini-4-neon": agyThoughtOption("high", AGY_FOUR_STOP_OPTIONS),
    "gemini-4-carbon": agyThoughtOption("high", AGY_THREE_STOP_OPTIONS),
    "gemini-4-hydrogen": agyThoughtOption("high", AGY_FOUR_STOP_OPTIONS),
    "gemini-pro-orchestrator-neon": null,
    "gemini-pro-orchestrator": null,
    "gemini-pro-orchestrator-argon": null,
    "claude-opus-5-5": agyThoughtOption("medium", AGY_THREE_STOP_OPTIONS),
    "claude-sonnet-5-5": agyThoughtOption("medium", AGY_THREE_STOP_OPTIONS),
  };
}

/**
 * Antigravity CLI（agy acp）握手阶段不返回 availableCommands，
 * 提供官方实测的核心斜杠命令作为草稿态预览；会话建立后收到 available_commands_update 会自动覆盖。
 */
const AGY_FALLBACK_COMMANDS: AvailableCommand[] = [
  {
    name: "swarm",
    get description() {
      return mt("agent.agy.cmd.swarm");
    },
  },
  {
    name: "plan",
    get description() {
      return mt("agent.agy.cmd.plan");
    },
  },
  {
    name: "goal",
    get description() {
      return mt("agent.agy.cmd.goal");
    },
  },
  {
    name: "compact",
    get description() {
      return mt("agent.agy.cmd.compact");
    },
  },
  {
    name: "teamwork",
    get description() {
      return mt("agent.agy.cmd.teamwork");
    },
  },
  {
    name: "boost",
    get description() {
      return mt("agent.agy.cmd.boost");
    },
  },
  {
    name: "browser",
    get description() {
      return mt("agent.agy.cmd.browser");
    },
  },
  {
    name: "grill-me",
    get description() {
      return mt("agent.agy.cmd.grillMe");
    },
  },
  {
    name: "learn",
    get description() {
      return mt("agent.agy.cmd.learn");
    },
  },
  {
    name: "schedule",
    get description() {
      return mt("agent.agy.cmd.schedule");
    },
  },
];

/**
 * 从 initialize._meta.availableCommands 提取 Agent 斜杠命令预览（如 Grok Build CLI）；
 * 对 agy 预设提供官方核心命令作为草稿态预览。
 */
export function extractInitialAvailableCommands(
  initialized: InitializeResponse | undefined,
  presetId?: AgentPresetId,
): AvailableCommand[] | undefined {
  const meta = initialized?._meta;
  if (isRecord(meta) && Array.isArray(meta.availableCommands)) {
    const commands: AvailableCommand[] = [];
    for (const item of meta.availableCommands) {
      if (!isRecord(item) || typeof item.name !== "string" || !item.name.trim()) continue;
      const description = typeof item.description === "string" ? item.description : "";
      const input =
        isRecord(item.input) && typeof item.input.hint === "string"
          ? { hint: item.input.hint }
          : undefined;
      commands.push({
        name: item.name.trim(),
        description,
        ...(input ? { input } : {}),
      });
    }
    if (commands.length > 0) return commands;
  }
  if (presetId === "agy") {
    return AGY_FALLBACK_COMMANDS.map((cmd) => ({ ...cmd }));
  }
  return undefined;
}

/**
 * 从 initialize._meta.modelState 提取每个模型各自的思考强度范围（例如 Grok 4.7 有 4 档，Grok 4.5 有 3 档）；
 * 对 agy 预设提供官方初始映射作为草稿态兜底。
 */
export function extractInitialThoughtLevelsByModel(
  initialized: InitializeResponse | undefined,
  presetId?: AgentPresetId,
): Record<string, Extract<SessionConfigOption, { type: "select" }> | null> | undefined {
  const meta = initialized?._meta;
  if (isRecord(meta)) {
    const modelState = meta.modelState;
    if (isRecord(modelState)) {
      const available = Array.isArray(modelState.availableModels) ? modelState.availableModels : [];
      const map: Record<string, Extract<SessionConfigOption, { type: "select" }> | null> = {};
      let hasEntry = false;
      for (const item of available) {
        if (!isRecord(item) || typeof item.modelId !== "string" || !item.modelId) continue;
        const rawMeta = isRecord(item._meta) ? item._meta : undefined;
        map[item.modelId] = extractThoughtOptionFromModelMeta(rawMeta);
        hasEntry = true;
      }
      if (hasEntry) return map;
    }
  }
  if (presetId === "agy") {
    return buildAgyFallbackThoughtLevels();
  }
  return undefined;
}

/**
 * 从 initialize._meta.modelState 提取标准 SessionConfigOption[] 预览（例如 Grok Build CLI）。
 * 这样在新建聊天草稿态、还没建过会话之前，前端就能把该 Agent 的模型列表放进模型选择器。
 */
export function extractInitialConfigOptions(
  initialized: InitializeResponse | undefined,
): SessionConfigOption[] | undefined {
  const meta = initialized?._meta;
  if (!isRecord(meta)) return undefined;
  const modelState = meta.modelState;
  if (!isRecord(modelState)) return undefined;
  const available = Array.isArray(modelState.availableModels) ? modelState.availableModels : [];
  const modelOptions = available
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item) => {
      const value = typeof item.modelId === "string" ? item.modelId : "";
      const name = typeof item.name === "string" && item.name.trim() ? item.name : value;
      const description = typeof item.description === "string" ? item.description : undefined;
      return value ? { value, name, ...(description ? { description } : {}), _raw: item } : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  const firstModel = modelOptions[0];
  if (!firstModel) return undefined;

  const currentModelId =
    typeof modelState.currentModelId === "string" &&
    modelOptions.some((item) => item.value === modelState.currentModelId)
      ? modelState.currentModelId
      : firstModel.value;

  const result: SessionConfigOption[] = [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: currentModelId,
      options: modelOptions.map(({ value, name, description }) => ({
        value,
        name,
        ...(description ? { description } : {}),
      })),
    },
  ];

  const currentRaw = modelOptions.find((item) => item.value === currentModelId)?._raw;
  const rawMeta = currentRaw && isRecord(currentRaw._meta) ? currentRaw._meta : undefined;
  const currentThought = extractThoughtOptionFromModelMeta(rawMeta);
  if (currentThought) {
    result.push(currentThought);
  }

  return result;
}

/** 从 grok 启动参数中提取可能覆盖的 --leader-socket 参数，避免删错实例。 */
function extractGrokLeaderSocketArgs(presetArgs: readonly string[]): string[] {
  for (let i = 0; i < presetArgs.length; i += 1) {
    const arg = presetArgs[i] ?? "";
    if (arg === "--leader-socket" && presetArgs[i + 1]) {
      return ["--leader-socket", presetArgs[i + 1] as string];
    }
    if (arg.startsWith("--leader-socket=")) {
      return [arg];
    }
  }
  return [];
}

/** 判断 CLI 删除输出是否明确表示该会话已不存在，避免把权限或网络错误误判为已删除。 */
function isCliSessionNotFoundOutput(text: string): boolean {
  const lower = text.toLowerCase();
  if (
    lower.includes("operation not permitted") ||
    lower.includes("permission denied") ||
    lower.includes("403") ||
    lower.includes("401") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound") ||
    lower.includes("failed to delete remote session")
  ) {
    return false;
  }
  return /\b(?:no matching conversations?|conversations? not found|session not found|no such session|does not exist|0 conversations? matched)\b/i.test(
    text,
  );
}

function runExecFile(
  bin: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<{ ok: boolean; stdout: string; stderr: string; message: string }> {
  return new Promise((resolveRun) => {
    execFile(
      bin,
      args,
      {
        env,
        timeout: CLI_DELETE_TIMEOUT_MS,
        maxBuffer: 2 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolveRun({ ok: true, stdout, stderr, message: "" });
          return;
        }
        resolveRun({
          ok: false,
          stdout,
          stderr,
          message: stderr.trim() || stdout.trim() || error.message,
        });
      },
    );
  });
}

async function resolvePromptBlocks(inputs: AgentPromptInput[]): Promise<ContentBlock[]> {
  const blocks: ContentBlock[] = [];
  for (const item of inputs) {
    if (item.type !== "localImage") {
      blocks.push(item);
      continue;
    }
    if (!item.path || !isAbsolute(item.path)) {
      throw new Error("本地图片路径必须是绝对路径");
    }
    const bytes = await readFile(item.path);
    if (bytes.byteLength > MAX_LOCAL_IMAGE_BYTES) {
      throw new Error("图片体积超过 5 MB，无法直接发给 ACP Agent");
    }
    const mimeType =
      IMAGE_MIME_BY_EXT[extname(item.path).toLowerCase()] ?? "application/octet-stream";
    blocks.push({
      type: "image",
      data: bytes.toString("base64"),
      mimeType,
    });
  }
  return blocks;
}

export class AgentCenter {
  readonly #options: AgentCenterOptions;
  readonly #slots = new Map<AgentPresetId, AgentSlot>();
  readonly #sessionOwners = new Map<string, AgentPresetId>();
  /** ACP 原生子智能体会话到父会话的映射（childSessionId -> parentSessionId）。 */
  readonly #subagentParents = new Map<string, string>();
  readonly #sessionModelIds = new Map<string, string>();
  readonly #grokSessionModes = new Map<string, string>();
  readonly #sessionModes = new Map<string, { id: string; name?: string }>();
  readonly #sessionModeConfigIds = new Map<string, string>();
  readonly #sessionMcpServers = new Map<string, Set<string>>();
  readonly #lastContextUsage = new Map<string, string>();
  readonly #injectedMemoryBySession = new Map<string, string>();
  readonly #injectedSkillsBySession = new Map<string, string>();
  readonly #toolCallsById = new Map<string, ToolCallSnapshot>();
  readonly #listeners = new Set<(event: AgentEvent) => void>();
  readonly #pending = new Map<string, PendingPermissionEntry>();
  /** 后台探测 Antigravity 套餐标签时临时静默的会话 ID，避免无意义通知推送到界面。 */
  readonly #suppressedProbeSessions = new Set<string>();
  readonly #agySubagentWatcher: AgySubagentWatcher;
  #agyPlanProbeInFlight: Promise<string | undefined> | undefined;
  #nextPermissionId = 1;
  #shuttingDown = false;

  constructor(options: AgentCenterOptions) {
    this.#options = options;
    this.#agySubagentWatcher = new AgySubagentWatcher({
      onNotification: (parentSessionId, childSessionId, notification) => {
        if (this.#shuttingDown || this.#suppressedProbeSessions.has(parentSessionId)) return;
        this.#subagentParents.set(childSessionId, parentSessionId);
        this.#sessionOwners.set(childSessionId, "agy");
        this.#emit({ kind: "sessionUpdate", presetId: "agy", notification });
      },
    });
  }

  /**
   * 确保已启用的（或指定 presetId 的）ACP Agent 进程已拉起并完成握手。
   * 多 Agent 模式下并行启动，只要至少一个成功就返回聚合结果；全部失败时抛出默认 Agent 的错误。
   */
  async connect(presetId?: AgentPresetId): Promise<AgentConnectResult> {
    if (this.#shuttingDown) throw new Error("SoloLab 正在退出");
    const snapshot = await this.#options.config.load();
    if (presetId) {
      await this.#connectSlot(presetId, snapshot);
      return this.#buildConnectResult(snapshot, presetId);
    }

    const targets = snapshot.enabledPresets.map((preset) => preset.id);
    const settled = await Promise.allSettled(targets.map((id) => this.#connectSlot(id, snapshot)));
    const primaryIndex = Math.max(0, targets.indexOf(snapshot.activePreset.id));
    const anyReady = settled.some((item) => item.status === "fulfilled");
    if (!anyReady) {
      const primaryFailure = settled[primaryIndex] ?? settled[0];
      if (primaryFailure && primaryFailure.status === "rejected") {
        throw primaryFailure.reason;
      }
      throw new Error("无法连接任何已启用的 ACP Agent");
    }
    const primaryTargetId = targets[primaryIndex] ?? snapshot.activePreset.id;
    const readyPresetId =
      settled[primaryIndex]?.status === "fulfilled"
        ? primaryTargetId
        : (targets.find((_id, index) => settled[index]?.status === "fulfilled") ??
          snapshot.activePreset.id);
    return this.#buildConnectResult(snapshot, readyPresetId);
  }

  /** 返回当前聚合连接状态、所有已启用 Agent 快照、CLI 探测结果和本机 MCP 状态。 */
  async status(): Promise<AgentStatus> {
    const [snapshot, notesUrl, memoryUrl, canvasUrl, browserUrl, externalStatuses, cliStatuses] =
      await Promise.all([
        this.#options.config.load(),
        this.#notesMcpUrl(),
        this.#memoryMcpUrl(),
        this.#canvasMcpUrl(),
        this.#browserMcpUrl(),
        this.#externalMcpStatuses(),
        this.#cliMcpStatuses(),
      ]);
    const agents = await this.#buildAgentStatuses(snapshot);
    const primary = agents.find((item) => item.presetId === snapshot.activePreset.id) ?? agents[0];
    const readyAgent =
      primary?.state === "ready"
        ? primary
        : (agents.find((item) => item.state === "ready") ?? primary);
    const notesMcp: AgentMcpStatus = {
      name: NOTES_MCP_NAME,
      running: Boolean(notesUrl),
      url: notesUrl ?? null,
    };
    const memoryMcp: AgentMcpStatus = {
      name: MEMORY_MCP_NAME,
      running: Boolean(memoryUrl),
      url: memoryUrl ?? null,
    };
    const canvasMcp: AgentMcpStatus = {
      name: CANVAS_MCP_NAME,
      running: Boolean(canvasUrl),
      url: canvasUrl ?? null,
    };
    const browserMcp: AgentMcpStatus = {
      name: BROWSER_MCP_NAME,
      running: Boolean(browserUrl),
      url: browserUrl ?? null,
    };
    const localMcps: AgentMcpStatus[] = [notesMcp, memoryMcp, canvasMcp, browserMcp];
    const seenLower = new Set<string>(localMcps.map((item) => item.name.toLowerCase()));
    for (const item of [...externalStatuses, ...cliStatuses]) {
      const key = item.name.toLowerCase();
      if (seenLower.has(key)) continue;
      seenLower.add(key);
      localMcps.push(item);
    }
    return {
      state: readyAgent?.state ?? "idle",
      reason: readyAgent?.reason,
      activePreset: primary?.preset ?? snapshot.activePreset,
      probe: primary?.probe ?? (await this.#options.config.probe(snapshot.activePreset.id)),
      agentInfo: readyAgent?.agentInfo ?? null,
      agentCapabilities: readyAgent?.agentCapabilities ?? null,
      authMethods: readyAgent?.authMethods ?? [],
      agents,
      notesMcp,
      memoryMcp,
      canvasMcp,
      browserMcp,
      localMcps,
      scratchCwd: this.#scratchCwd(),
    };
  }

  async listSessions(params: AgentListSessionsParams = {}): Promise<AgentListSessionsResult> {
    const snapshot = await this.#options.config.load();
    const hiddenKeys = this.#options.sessionStates
      ? await this.#options.sessionStates.getHiddenKeys()
      : undefined;
    if (params.presetId) {
      const targetPresetId = params.presetId;
      const { client } = await this.#ensureClient(targetPresetId);
      if (
        !this.#slots.get(targetPresetId)?.initialized?.agentCapabilities?.sessionCapabilities?.list
      ) {
        return { sessions: [] };
      }
      const response = await this.#runRpc(targetPresetId, () =>
        client.listSessions({
          cwd: params.cwd,
          cursor: params.cursor,
        }),
      );
      const sessions: AgentSessionInfo[] = [];
      for (const session of response.sessions) {
        this.#sessionOwners.set(session.sessionId, targetPresetId);
        if (hiddenKeys?.has(sessionStateKey(targetPresetId, session.sessionId))) continue;
        sessions.push({ ...session, presetId: targetPresetId });
      }
      return { ...response, sessions };
    }

    const enabledIds = snapshot.enabledPresets.map((preset) => preset.id);
    if (enabledIds.length === 1) {
      const targetId = enabledIds[0] ?? snapshot.activePreset.id;
      const { client } = await this.#ensureClient(targetId);
      if (!this.#slots.get(targetId)?.initialized?.agentCapabilities?.sessionCapabilities?.list) {
        return { sessions: [] };
      }
      const response = await this.#runRpc(targetId, () =>
        client.listSessions({
          cwd: params.cwd,
          cursor: params.cursor,
        }),
      );
      const sessions: AgentSessionInfo[] = [];
      for (const session of response.sessions) {
        this.#sessionOwners.set(session.sessionId, targetId);
        if (hiddenKeys?.has(sessionStateKey(targetId, session.sessionId))) continue;
        sessions.push({ ...session, presetId: targetId });
      }
      return { ...response, sessions };
    }

    // 多 Agent 汇总模式：并行拉取所有已启用且可用的 Agent 全部分页会话，合并返回。
    await this.connect().catch(() => {});
    const results = await Promise.allSettled(
      enabledIds.map((presetId) => this.#fetchAllSessionsForSlot(presetId, params.cwd)),
    );
    const merged: AgentSessionInfo[] = [];
    const seen = new Set<string>();
    for (const outcome of results) {
      if (outcome.status !== "fulfilled") continue;
      for (const session of outcome.value) {
        const ownerPresetId = session.presetId ?? snapshot.activePreset.id;
        const key = sessionStateKey(ownerPresetId, session.sessionId);
        if (seen.has(key) || hiddenKeys?.has(key)) continue;
        seen.add(key);
        merged.push(session);
      }
    }
    return { sessions: merged };
  }

  async newSession(
    params: AgentNewSessionParams = {},
    origin: ThreadOrigin = "user",
    clientOrigin: "desktop" | "remote" = "desktop",
  ): Promise<AgentNewSessionResult> {
    const targetPresetId = params.presetId ?? (await this.#defaultPresetId());
    const { client, presetId } = await this.#ensureClient(targetPresetId);
    const rawCwd = params.cwd?.trim();
    if (rawCwd && !isAbsolute(rawCwd)) throw new Error("会话工作目录必须是绝对路径");
    let cwd: string;
    if (rawCwd) {
      cwd = resolve(rawCwd);
    } else {
      cwd = this.#scratchCwd();
      await mkdir(cwd, { recursive: true });
    }
    const { mcpServers, nativeCliNames } = await this.#mcpServers(presetId, cwd);
    const memoryPrompt = this.#options.getMemoryPrompt?.().trim() ?? "";
    const skillsPrompt = await this.#skillsPrompt();
    const supportsSystemPrompt = Boolean(
      this.#slots.get(presetId)?.initialized?.agentCapabilities?.sessionCapabilities?.systemPrompt,
    );
    const systemPromptContent: ContentBlock[] = [
      ...(memoryPrompt ? [{ type: "text" as const, text: memoryPrompt }] : []),
      ...(skillsPrompt ? [{ type: "text" as const, text: skillsPrompt }] : []),
    ];
    const response = await this.#runRpc(presetId, () =>
      client.newSession({
        cwd,
        additionalDirectories: params.additionalDirectories,
        mcpServers,
        ...(supportsSystemPrompt && systemPromptContent.length > 0
          ? { systemPrompt: { mode: "append", content: systemPromptContent } }
          : {}),
      }),
    );
    if (supportsSystemPrompt && memoryPrompt) {
      this.#injectedMemoryBySession.set(response.sessionId, memoryPrompt);
    }
    if (supportsSystemPrompt && skillsPrompt) {
      this.#injectedSkillsBySession.set(response.sessionId, skillsPrompt);
    }
    this.#sessionOwners.set(response.sessionId, presetId);
    this.#reportAgyPlanLabel(presetId, response._meta);
    this.#recordSessionModels(
      presetId,
      response.sessionId,
      response.configOptions,
      extractResponseModels(response),
    );
    this.#options.usageTracker?.recordSessionConfig(response.sessionId, response.configOptions);
    await this.#options.origins.record(response.sessionId, origin).catch(() => {});
    const modes =
      presetId === "grok" && !hasModeOption(response.configOptions, response.modes)
        ? cloneGrokModes(this.#grokSessionModes.get(response.sessionId) ?? "default")
        : response.modes;
    this.#recordSessionMode(response.sessionId, response.configOptions, modes);
    this.#recordSessionMcpServers(response.sessionId, mcpServers, nativeCliNames);
    this.#emit({
      kind: "sessionCreated",
      presetId,
      sessionId: response.sessionId,
      cwd,
      origin: clientOrigin,
      configOptions: response.configOptions,
      modes: modes ?? null,
    });
    return { ...response, ...(modes ? { modes } : {}), cwd, presetId };
  }

  async loadSession(
    params: AgentLoadSessionParams,
    clientOrigin: "desktop" | "remote" = "desktop",
  ): Promise<LoadSessionResponse> {
    this.#suppressedProbeSessions.delete(params.sessionId);
    const targetPresetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    const { client, presetId } = await this.#ensureClient(targetPresetId);
    const { mcpServers, nativeCliNames } = await this.#mcpServers(presetId, params.cwd);
    this.#lastContextUsage.delete(params.sessionId);
    this.#emit({
      kind: "sessionLoadStarted",
      presetId,
      sessionId: params.sessionId,
      cwd: params.cwd,
      origin: clientOrigin,
    });
    const response = await this.#runRpc(presetId, () =>
      client.loadSession({
        sessionId: params.sessionId,
        cwd: params.cwd,
        additionalDirectories: params.additionalDirectories,
        mcpServers,
      }),
    );
    this.#sessionOwners.set(params.sessionId, presetId);
    this.#reportAgyPlanLabel(presetId, response._meta);
    this.#recordSessionModels(
      presetId,
      params.sessionId,
      response.configOptions,
      extractResponseModels(response),
    );
    this.#options.usageTracker?.recordSessionConfig(params.sessionId, response.configOptions);
    const modes =
      presetId === "grok" && !hasModeOption(response.configOptions, response.modes)
        ? cloneGrokModes(this.#grokSessionModes.get(params.sessionId) ?? "default")
        : response.modes;
    this.#recordSessionMode(params.sessionId, response.configOptions, modes);
    this.#recordSessionMcpServers(params.sessionId, mcpServers, nativeCliNames);
    this.#emit({
      kind: "sessionLoadFinished",
      presetId,
      sessionId: params.sessionId,
      cwd: params.cwd,
      origin: clientOrigin,
      configOptions: response.configOptions,
      modes: modes ?? null,
    });
    return modes ? { ...response, modes } : response;
  }

  async forkSession(
    params: AgentForkSessionParams,
    origin: ThreadOrigin = "user",
  ): Promise<ForkSessionResponse> {
    const targetPresetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    const { client, presetId } = await this.#ensureClient(targetPresetId);
    const { mcpServers, nativeCliNames } = await this.#mcpServers(presetId, params.cwd);
    const response = await this.#runRpc(presetId, () =>
      client.forkSession({
        sessionId: params.sessionId,
        cwd: params.cwd,
        additionalDirectories: params.additionalDirectories,
        mcpServers,
      }),
    );
    this.#sessionOwners.set(response.sessionId, presetId);
    this.#reportAgyPlanLabel(presetId, response._meta);
    this.#recordSessionModels(
      presetId,
      response.sessionId,
      response.configOptions,
      extractResponseModels(response),
    );
    this.#options.usageTracker?.recordSessionConfig(response.sessionId, response.configOptions);
    await this.#options.origins.record(response.sessionId, origin).catch(() => {});
    const modes =
      presetId === "grok" && !hasModeOption(response.configOptions, response.modes)
        ? cloneGrokModes(this.#grokSessionModes.get(response.sessionId) ?? "default")
        : response.modes;
    this.#recordSessionMode(
      response.sessionId,
      response.configOptions,
      response.modes ?? (this.#sessionModes.has(params.sessionId) ? undefined : modes),
      params.sessionId,
    );
    this.#recordSessionMcpServers(response.sessionId, mcpServers, nativeCliNames);
    return modes ? { ...response, modes } : response;
  }

  async closeSession(params: AgentCloseSessionParams): Promise<CloseSessionResponse> {
    const targetPresetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    const { client, presetId } = await this.#ensureClient(targetPresetId);
    const response = await this.#runRpc(presetId, () =>
      client.closeSession({ sessionId: params.sessionId }),
    );
    this.#cleanupSessionMemory(params.sessionId);
    return response;
  }

  async listArchivedSessions(): Promise<ArchivedAgentSession[]> {
    if (!this.#options.sessionStates) return [];
    return this.#options.sessionStates.listArchived();
  }

  async archiveSession(params: AgentArchiveSessionParams): Promise<ArchivedAgentSession> {
    const presetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    if (!this.#options.sessionStates) {
      return {
        presetId,
        sessionId: params.sessionId,
        archivedAt: new Date().toISOString(),
        title: params.title,
        cwd: params.cwd,
        updatedAt: params.updatedAt,
      };
    }
    return this.#options.sessionStates.archive({
      presetId,
      sessionId: params.sessionId,
      title: params.title,
      cwd: params.cwd,
      updatedAt: params.updatedAt,
    });
  }

  async unarchiveSession(params: AgentUnarchiveSessionParams): Promise<void> {
    const presetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    await this.#options.sessionStates?.unarchive(presetId, params.sessionId);
  }

  async deleteSession(params: AgentDeleteSessionParams): Promise<AgentDeleteSessionResult> {
    const presetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    const physical = await this.#tryPhysicalDelete(presetId, params.sessionId);
    if (physical.deleted) {
      await this.#options.sessionStates?.purge(presetId, params.sessionId);
    } else {
      await this.#options.sessionStates?.markDeleted(presetId, params.sessionId);
    }
    this.#cleanupSessionMemory(params.sessionId);
    await this.#options.origins.delete(params.sessionId).catch(() => {});
    await this.#options.pastedImages
      ?.release(sessionStateKey(presetId, params.sessionId))
      .catch(() => {});
    return { mode: physical.deleted ? "deleted" : "hidden" };
  }

  async listDeletedSessions(): Promise<DeletedAgentSession[]> {
    if (!this.#options.sessionStates) return [];
    return this.#options.sessionStates.listDeleted();
  }

  /** 对仍停留在本地黑名单中的存量已删除会话逐条执行底层物理删除。 */
  async purgeDeletedSessions(): Promise<AgentPurgeDeletedSessionsResult> {
    if (!this.#options.sessionStates) {
      return { total: 0, deletedCount: 0, remainingCount: 0, failed: [] };
    }
    const entries = await this.#options.sessionStates.listDeleted();
    let deletedCount = 0;
    const failed: AgentPurgeDeletedFailure[] = [];

    for (const entry of entries) {
      const physical = await this.#tryPhysicalDelete(entry.presetId, entry.sessionId);
      if (physical.deleted) {
        await this.#options.sessionStates.purge(entry.presetId, entry.sessionId);
        this.#cleanupSessionMemory(entry.sessionId);
        await this.#options.origins.delete(entry.sessionId).catch(() => {});
        await this.#options.pastedImages
          ?.release(sessionStateKey(entry.presetId, entry.sessionId))
          .catch(() => {});
        deletedCount += 1;
      } else {
        failed.push({
          presetId: entry.presetId,
          sessionId: entry.sessionId,
          reason: physical.reason ?? "当前 Agent 暂不支持物理删除会话",
        });
      }
    }

    return {
      total: entries.length,
      deletedCount,
      remainingCount: failed.length,
      failed,
    };
  }

  async #tryPhysicalDelete(
    presetId: AgentPresetId,
    sessionId: string,
  ): Promise<{ deleted: boolean; reason?: string }> {
    const trimmedId = sessionId.trim();
    if (!trimmedId) return { deleted: false, reason: "会话 ID 不能为空" };

    let acpFailureReason: string | undefined;
    const hasCliFallback = presetId === "agy" || presetId === "grok";
    const existingSlot = this.#slots.get(presetId);
    const hasLiveClient = Boolean(existingSlot?.client && !existingSlot.client.closed);
    // 对 agy / grok 若当前未连 ACP（且非测试桩），直接走 CLI 删除，避免空转拉起常驻进程。
    const shouldTryAcp = !hasCliFallback || hasLiveClient || Boolean(this.#options.launchOverride);

    if (shouldTryAcp) {
      try {
        const { client } = await this.#ensureClient(presetId);
        const capabilities =
          this.#slots.get(presetId)?.initialized?.agentCapabilities?.sessionCapabilities;
        if (capabilities?.delete) {
          await this.#runRpc(presetId, () => client.deleteSession({ sessionId: trimmedId }));
          return { deleted: true };
        }
        if (capabilities?.close) {
          await this.#runRpc(presetId, () => client.closeSession({ sessionId: trimmedId })).catch(
            () => {},
          );
        }
      } catch (error) {
        acpFailureReason = error instanceof Error ? error.message : String(error);
      }
    }

    if (hasCliFallback) {
      return this.#deleteSessionViaCli(presetId, trimmedId);
    }

    return {
      deleted: false,
      reason: acpFailureReason ?? "当前 Agent 暂不支持物理删除会话",
    };
  }

  async #deleteSessionViaCli(
    presetId: "agy" | "grok",
    sessionId: string,
  ): Promise<{ deleted: boolean; reason?: string }> {
    if (sessionId.startsWith("-")) {
      return { deleted: false, reason: "无效的会话 ID" };
    }
    if (this.#options.cliDeleteOverride) {
      return this.#options.cliDeleteOverride({ presetId, sessionId });
    }
    if (this.#options.launchOverride) {
      return { deleted: false, reason: "当前 Agent 暂不支持物理删除会话" };
    }
    try {
      const launch = await this.#options.config.resolveLaunch(presetId);
      const cliArgs =
        presetId === "agy"
          ? ["conversations", "clean", "--yes", sessionId]
          : [...extractGrokLeaderSocketArgs(launch.args), "sessions", "delete", sessionId];
      const result = await runExecFile(launch.bin, cliArgs, launch.env);
      if (result.ok) {
        return { deleted: true };
      }
      const combined = `${result.stderr}\n${result.stdout}`.trim();
      if (isCliSessionNotFoundOutput(combined)) {
        return { deleted: true };
      }
      return {
        deleted: false,
        reason: result.message || `${presetId} CLI 删除会话失败`,
      };
    } catch (error) {
      return {
        deleted: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async listSessionMeta(): Promise<Record<string, AgentSessionMeta>> {
    if (!this.#options.sessionStates) return {};
    return this.#options.sessionStates.listMeta();
  }

  async updateSessionMeta(params: AgentUpdateSessionMetaParams): Promise<AgentSessionMeta> {
    const presetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    if (!this.#options.sessionStates) {
      return {
        presetId,
        sessionId: params.sessionId,
        ...(params.customTitle?.trim() ? { customTitle: params.customTitle.trim() } : {}),
        ...(params.pinned ? { pinned: true, pinnedAt: new Date().toISOString() } : {}),
        ...(params.lastPromptAt ? { lastPromptAt: params.lastPromptAt } : {}),
      };
    }
    return this.#options.sessionStates.updateMeta({
      presetId,
      sessionId: params.sessionId,
      customTitle: params.customTitle,
      pinned: params.pinned,
      lastPromptAt: params.lastPromptAt,
    });
  }

  /** 批量删除指定项目下的全部活跃和已归档会话（均走真删除流程，不删除项目代码文件）。 */
  async deleteProjectSessions(params: {
    canonicalProjectPath: string;
    canonicalize: (raw: string) => string;
    sessions?: Array<{ sessionId: string; presetId?: AgentPresetId }>;
  }): Promise<{ deletedActiveCount: number; deletedArchivedCount: number }> {
    let deletedActiveCount = 0;
    let deletedArchivedCount = 0;
    const seen = new Set<string>();
    for (const item of params.sessions ?? []) {
      const sid = item.sessionId.trim();
      if (!sid) continue;
      const key = `${item.presetId ?? ""}:${sid}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await this.deleteSession({ sessionId: sid, presetId: item.presetId });
      deletedActiveCount += 1;
    }
    const archivedEntries = this.#options.sessionStates
      ? await this.#options.sessionStates.listArchivedByCwd(
          params.canonicalProjectPath,
          params.canonicalize,
        )
      : [];
    for (const entry of archivedEntries) {
      const key = `${entry.presetId}:${entry.sessionId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await this.deleteSession({ sessionId: entry.sessionId, presetId: entry.presetId });
      deletedArchivedCount += 1;
    }
    return { deletedActiveCount, deletedArchivedCount };
  }

  #cleanupSessionMemory(sessionId: string): void {
    this.#agySubagentWatcher.stopParentSession(sessionId);
    this.#sessionOwners.delete(sessionId);
    this.#sessionModelIds.delete(sessionId);
    this.#grokSessionModes.delete(sessionId);
    this.#sessionModes.delete(sessionId);
    this.#sessionModeConfigIds.delete(sessionId);
    this.#sessionMcpServers.delete(sessionId);
    this.#lastContextUsage.delete(sessionId);
    this.#injectedMemoryBySession.delete(sessionId);
    this.#injectedSkillsBySession.delete(sessionId);
  }

  async prompt(
    params: AgentPromptParams,
    meta?: { origin?: "desktop" | "remote"; turnId?: string },
  ): Promise<PromptResponse> {
    const promptOrigin = meta?.origin ?? "desktop";
    const turnId = meta?.turnId?.trim() || randomUUID();
    const targetPresetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    if (this.#options.sessionStates) {
      if (await this.#options.sessionStates.isArchived(targetPresetId, params.sessionId)) {
        throw new Error("该对话已归档，请先在设置中恢复后再发送消息");
      }
      if (await this.#options.sessionStates.isDeleted(targetPresetId, params.sessionId)) {
        throw new Error("该对话已删除，无法发送消息");
      }
    }
    const { client, presetId } = await this.#ensureClient(targetPresetId);
    void this.#options.sessionStates?.recordPrompt(presetId, params.sessionId).catch(() => {});
    const localImagePaths = params.prompt
      .filter((item): item is Extract<AgentPromptInput, { type: "localImage" }> => {
        return item.type === "localImage" && Boolean(item.path);
      })
      .map((item) => item.path);
    if (localImagePaths.length > 0) {
      void this.#options.pastedImages
        ?.record(sessionStateKey(presetId, params.sessionId), localImagePaths)
        .catch(() => {});
    }
    const userText = params.prompt
      .filter((item): item is Extract<AgentPromptInput, { type: "text" }> => item.type === "text")
      .map((item) => item.text)
      .join("\n");
    const imageCount = params.prompt.filter(
      (item) => item.type === "localImage" || item.type === "image",
    ).length;
    const blocks = await resolvePromptBlocks(params.prompt);
    const memoryPrompt = this.#options.getMemoryPrompt?.().trim() ?? "";
    const needsMemoryBlock =
      Boolean(memoryPrompt) && this.#injectedMemoryBySession.get(params.sessionId) !== memoryPrompt;
    const skillsPrompt = await this.#skillsPrompt();
    const needsSkillsBlock =
      Boolean(skillsPrompt) && this.#injectedSkillsBySession.get(params.sessionId) !== skillsPrompt;
    const promptBlocks: ContentBlock[] = [
      ...blocks,
      ...(needsMemoryBlock
        ? [{ type: "text" as const, text: wrapInjectedMemoryBlock(memoryPrompt) }]
        : []),
      ...(needsSkillsBlock
        ? [{ type: "text" as const, text: wrapInjectedSkillsBlock(skillsPrompt) }]
        : []),
    ];
    this.#emit({
      kind: "promptStarted",
      presetId,
      sessionId: params.sessionId,
      turnId,
      origin: promptOrigin,
      text: userText,
      ...(imageCount > 0 ? { imageCount } : {}),
    });
    const finish = this.#options.usageTracker?.beginPrompt(params.sessionId, presetId);
    try {
      const response = await this.#runRpc(presetId, () =>
        client.prompt({
          sessionId: params.sessionId,
          prompt: promptBlocks,
        }),
      );
      if (needsMemoryBlock) {
        this.#injectedMemoryBySession.set(params.sessionId, memoryPrompt);
      }
      if (needsSkillsBlock) {
        this.#injectedSkillsBySession.set(params.sessionId, skillsPrompt);
      }
      finish?.(response);
      this.#emitPromptContextUsage(presetId, params.sessionId, response);
      this.#emit({
        kind: "promptFinished",
        presetId,
        sessionId: params.sessionId,
        turnId,
        origin: promptOrigin,
        ok: true,
        stopReason: response.stopReason,
        cancelled: response.stopReason === "cancelled",
      });
      return response;
    } catch (error) {
      finish?.();
      const message = error instanceof Error ? error.message : String(error);
      this.#emit({
        kind: "promptFinished",
        presetId,
        sessionId: params.sessionId,
        turnId,
        origin: promptOrigin,
        ok: false,
        error: message,
      });
      throw error;
    }
  }

  async cancel(params: AgentCancelParams): Promise<void> {
    const targetPresetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    const slot = this.#slots.get(targetPresetId);
    const client = slot?.client;
    if (!client || client.closed) return;
    await this.#runRpc(targetPresetId, () => client.cancel({ sessionId: params.sessionId }));
  }

  async setConfigOption(
    params: AgentSetConfigOptionParams,
  ): Promise<SetSessionConfigOptionResponse> {
    const targetPresetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    const { client, presetId } = await this.#ensureClient(targetPresetId);
    const request: SetSessionConfigOptionRequest =
      typeof params.value === "boolean"
        ? {
            sessionId: params.sessionId,
            configId: params.configId,
            type: "boolean",
            value: params.value,
          }
        : {
            sessionId: params.sessionId,
            configId: params.configId,
            value: params.value,
          };
    const response = await this.#runRpc(presetId, () => client.setConfigOption(request));
    this.#recordSessionModels(presetId, params.sessionId, response.configOptions, undefined);
    const modeRecorded = this.#recordSessionMode(
      params.sessionId,
      response.configOptions,
      undefined,
    );
    if (
      !modeRecorded &&
      typeof params.value === "string" &&
      (params.configId === "mode" ||
        params.configId === this.#sessionModeConfigIds.get(params.sessionId))
    ) {
      this.#sessionModes.set(params.sessionId, { id: params.value });
    }
    if (this.#isSessionAutoMode(params.sessionId)) {
      this.#autoApprovePendingMcpPermissions(params.sessionId);
    }
    this.#options.usageTracker?.recordSessionConfig(params.sessionId, response.configOptions);
    return response;
  }

  async setMode(params: AgentSetModeParams): Promise<SetSessionModeResponse> {
    const targetPresetId = await this.#resolveSessionPresetId(params.sessionId, params.presetId);
    const { client, presetId } = await this.#ensureClient(targetPresetId);
    if (presetId === "grok") {
      const previous = this.#grokSessionModes.get(params.sessionId) ?? "default";
      if (params.modeId === "auto") {
        await this.#runRpc(presetId, () =>
          client.setMode({ sessionId: params.sessionId, modeId: "default" }),
        );
        await this.#runRpc(presetId, () =>
          client.prompt({
            sessionId: params.sessionId,
            prompt: [{ type: "text", text: "/always-approve on" }],
          }),
        );
        this.#grokSessionModes.set(params.sessionId, "auto");
        this.#sessionModes.set(params.sessionId, { id: "auto", name: "always-approve" });
        this.#autoApprovePendingMcpPermissions(params.sessionId);
        this.#emit({
          kind: "sessionUpdate",
          presetId,
          notification: {
            sessionId: params.sessionId,
            update: { sessionUpdate: "current_mode_update", currentModeId: "auto" },
          },
        });
        return {};
      }
      if (previous === "auto") {
        await this.#runRpc(presetId, () =>
          client.prompt({
            sessionId: params.sessionId,
            prompt: [{ type: "text", text: "/always-approve off" }],
          }),
        );
      }
      const response = await this.#runRpc(presetId, () =>
        client.setMode({
          sessionId: params.sessionId,
          modeId: params.modeId,
        }),
      );
      this.#grokSessionModes.set(params.sessionId, params.modeId);
      this.#sessionModes.set(params.sessionId, { id: params.modeId });
      if (this.#isSessionAutoMode(params.sessionId)) {
        this.#autoApprovePendingMcpPermissions(params.sessionId);
      }
      return response;
    }
    const response = await this.#runRpc(presetId, () =>
      client.setMode({
        sessionId: params.sessionId,
        modeId: params.modeId,
      }),
    );
    this.#sessionModes.set(params.sessionId, { id: params.modeId });
    if (this.#isSessionAutoMode(params.sessionId)) {
      this.#autoApprovePendingMcpPermissions(params.sessionId);
    }
    return response;
  }

  /** 回复暂存中的权限审批请求。若已失效或已处理则静默忽略。 */
  respondPermission(requestId: string, outcome: RequestPermissionOutcome): void {
    const entry = this.#pending.get(requestId);
    if (!entry) return;
    this.#pending.delete(requestId);
    entry.cleanup();
    entry.resolve({ outcome });
    this.#emit({
      kind: "permissionResolved",
      presetId: entry.presetId,
      requestId,
      sessionId: entry.permission.sessionId,
      reason: "responded",
    });
  }

  /** 获取当前尚未答复的权限审批快照。 */
  pendingPermissions(): PendingPermission[] {
    return Array.from(this.#pending.values(), (entry) => entry.permission);
  }

  /** 订阅中心事件。订阅时立即把所有未答复的权限审批补发一遍，防止界面刷新丢审批。 */
  subscribe(listener: (event: AgentEvent) => void): () => void {
    this.#listeners.add(listener);
    for (const entry of this.#pending.values()) {
      listener({
        kind: "permissionRequested",
        presetId: entry.presetId,
        permission: entry.permission,
      });
    }
    return () => this.#listeners.delete(listener);
  }

  stderr(presetId?: AgentPresetId): string[] {
    if (presetId) return this.#slots.get(presetId)?.bridge.stderr() ?? [];
    for (const slot of this.#slots.values()) {
      const lines = slot.bridge.stderr();
      if (lines.length > 0) return lines;
    }
    return [];
  }

  /** 若内置 Codex 桥接正在运行，直接复用该长连接查询配额，避免重复拉起子进程。 */
  async readCodexRateLimits(): Promise<unknown | undefined> {
    const bridge = this.#slots.get("codex")?.bridge;
    if (!(bridge instanceof CodexAcpBridge) || !bridge.running) return undefined;
    return bridge.readRateLimits();
  }

  /** 若 Grok Build 的 ACP 长连接正在运行，直接复用该连接调 `_x.ai/billing` 查询套餐与配额。 */
  async readGrokBilling(signal?: AbortSignal): Promise<unknown | undefined> {
    const slot = this.#slots.get("grok");
    if (!slot?.bridge.running || !slot.client || slot.client.closed || !slot.initialized) {
      return undefined;
    }
    const timeoutSignal = AbortSignal.timeout(15_000);
    const reqSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    try {
      return await slot.client.request(
        "_x.ai/billing",
        {},
        { cancellationSignal: reqSignal, stopWaitingOnCancel: true },
      );
    } catch (error) {
      if (!signal?.aborted && timeoutSignal.aborted) {
        throw new Error("Timed out reading Grok Build billing");
      }
      throw error;
    }
  }

  /**
   * 主动探测 Antigravity 订阅套餐标签（供菜单栏配额冷启动或首次刷新自动识别）。
   * `agy usage --json` 与 `initialize` 不返回套餐等级，因此复用现有 `agy acp` 长连接，
   * 对一条已有历史会话调用无消息回放、不新建磁盘目录的 `session/resume` 读取 `_meta.antigravity.tier`。
   */
  probeAgyPlanLabel(): Promise<string | undefined> {
    if (this.#agyPlanProbeInFlight) return this.#agyPlanProbeInFlight;
    const run = (async (): Promise<string | undefined> => {
      if (this.#shuttingDown) return undefined;
      const snapshot = await this.#options.config.load();
      if (!snapshot.enabledPresets.some((preset) => preset.id === "agy")) {
        return undefined;
      }
      const { client } = await this.#ensureClient("agy");
      const caps = this.#slots.get("agy")?.initialized?.agentCapabilities?.sessionCapabilities;
      if (!caps?.list || !caps?.resume) return undefined;

      const listed = await this.#runRpc("agy", () => client.listSessions({}));
      const target =
        listed.sessions.find((session) => !this.#sessionModelIds.has(session.sessionId)) ??
        listed.sessions[0];
      if (!target) return undefined;

      const shouldSuppress = !this.#sessionModelIds.has(target.sessionId);
      if (shouldSuppress) {
        this.#suppressedProbeSessions.add(target.sessionId);
      }
      try {
        const resumed = await this.#runRpc("agy", () =>
          client.resumeSession({
            sessionId: target.sessionId,
            cwd: target.cwd || this.#scratchCwd(),
            mcpServers: [],
          }),
        );
        this.#reportAgyPlanLabel("agy", resumed._meta);
        return extractAgyPlanLabelFromMeta(resumed._meta);
      } finally {
        if (shouldSuppress) {
          const timer = setTimeout(() => {
            this.#suppressedProbeSessions.delete(target.sessionId);
          }, 1_000);
          timer.unref?.();
        }
      }
    })().finally(() => {
      this.#agyPlanProbeInFlight = undefined;
    });
    this.#agyPlanProbeInFlight = run;
    return run;
  }

  getConfig(): Promise<AgentConfigSnapshot> {
    return this.#options.config.load();
  }

  async saveConfig(input: AgentConfigInput | unknown): Promise<AgentConfigSnapshot> {
    const before = await this.#options.config.load();
    const after = await this.#options.config.save(input);
    const enabledAfter = new Set(after.config.enabledPresetIds);
    const beforeById = new Map(before.presets.map((preset) => [preset.id, preset]));
    const afterById = new Map(after.presets.map((preset) => [preset.id, preset]));

    const stops: Promise<void>[] = [];
    for (const [id, slot] of this.#slots) {
      if (!slot.bridge.running && !slot.connecting) continue;
      const disabled = !enabledAfter.has(id);
      const prevPreset = beforeById.get(id);
      const nextPreset = afterById.get(id);
      const launchChanged =
        !prevPreset ||
        !nextPreset ||
        prevPreset.command !== nextPreset.command ||
        JSON.stringify(prevPreset.args) !== JSON.stringify(nextPreset.args) ||
        (id === "custom" &&
          JSON.stringify(before.config.custom.env ?? {}) !==
            JSON.stringify(after.config.custom.env ?? {}));
      if (disabled || launchChanged) {
        stops.push(this.#stopSlot(slot, "已切换 ACP Agent 配置"));
      }
    }
    await Promise.all(stops);
    return after;
  }

  probeAgent(presetId?: AgentPresetId): Promise<AgentProbeResult> {
    return this.#options.config.probe(presetId);
  }

  /** 主动重启指定（或全部已启用）ACP Agent，不算崩溃，不触发退避。 */
  async restart(presetId?: AgentPresetId): Promise<AgentConnectResult> {
    if (presetId) {
      const slot = this.#slots.get(presetId);
      if (slot) {
        clearTimeout(slot.restartTimer);
        slot.restartTimer = undefined;
        slot.restartAttempts = 0;
        await this.#stopSlot(slot, "正在重启 ACP Agent");
      }
      return this.connect(presetId);
    }

    const stops: Promise<void>[] = [];
    for (const slot of this.#slots.values()) {
      clearTimeout(slot.restartTimer);
      slot.restartTimer = undefined;
      slot.restartAttempts = 0;
      stops.push(this.#stopSlot(slot, "正在重启 ACP Agent"));
    }
    await Promise.all(stops);
    return this.connect();
  }

  async shutdown(): Promise<void> {
    this.#shuttingDown = true;
    this.#agySubagentWatcher.stopAll();
    const shutdowns: Promise<void>[] = [];
    for (const slot of this.#slots.values()) {
      clearTimeout(slot.restartTimer);
      slot.restartTimer = undefined;
      shutdowns.push(slot.bridge.shutdown());
    }
    this.#clearPending("closed");
    this.#injectedMemoryBySession.clear();
    this.#injectedSkillsBySession.clear();
    this.#sessionModes.clear();
    this.#sessionModeConfigIds.clear();
    this.#sessionMcpServers.clear();
    this.#toolCallsById.clear();
    this.#options.usageTracker?.clearActive();
    await Promise.all(shutdowns);
  }

  #getOrCreateSlot(presetId: AgentPresetId): AgentSlot {
    const existing = this.#slots.get(presetId);
    if (existing) return existing;
    const onMessage = (line: string) => {
      for (const listener of slot.transport.messages) listener(line);
    };
    const onClose = (reason: string) => this.#onSlotClosed(slot, reason);
    const bridge: AgentProcessBridge =
      presetId === "pi"
        ? new PiAcpBridge({
            onMessage,
            onClose,
            extensionDir: this.#options.piExtensionDir,
            sessionsDir: this.#options.piSessionsDir,
          })
        : presetId === "codex"
          ? new CodexAcpBridge({
              onMessage,
              onClose,
              clientInfo: {
                name: this.#options.clientInfo.name,
                title: this.#options.clientInfo.title ?? undefined,
                version: this.#options.clientInfo.version,
              },
              onRateLimitsUpdated: this.#options.onCodexRateLimitsUpdated,
            })
          : new AgentBridge({ onMessage, onClose });
    const slot: AgentSlot = {
      presetId,
      bridge,
      transport: {
        messages: new Set(),
        closes: new Set(),
      },
      client: undefined,
      initialized: undefined,
      preset: undefined,
      modelContextSizes: new Map(),
      connecting: undefined,
      state: "idle",
      lastReason: undefined,
      startedAt: 0,
      restartAttempts: 0,
      restartTimer: undefined,
      stopping: false,
    };
    this.#slots.set(presetId, slot);
    return slot;
  }

  async #defaultPresetId(): Promise<AgentPresetId> {
    const snapshot = await this.#options.config.load();
    return snapshot.activePreset.id;
  }

  async #resolveSessionPresetId(
    sessionId: string,
    explicit?: AgentPresetId,
  ): Promise<AgentPresetId> {
    if (explicit) return explicit;
    const known = this.#sessionOwners.get(sessionId);
    if (known) return known;
    return this.#defaultPresetId();
  }

  async #ensureClient(
    presetId: AgentPresetId,
  ): Promise<{ client: AcpClient; presetId: AgentPresetId }> {
    const snapshot = await this.#options.config.load();
    await this.#connectSlot(presetId, snapshot);
    const slot = this.#slots.get(presetId);
    const client = slot?.client;
    if (!client || client.closed) throw new Error("ACP Agent 没有运行");
    return { client, presetId };
  }

  async #fetchAllSessionsForSlot(
    presetId: AgentPresetId,
    cwd?: string,
  ): Promise<AgentSessionInfo[]> {
    const slot = this.#slots.get(presetId);
    if (!slot?.client || slot.client.closed) return [];
    if (!slot.initialized?.agentCapabilities?.sessionCapabilities?.list) return [];
    const client = slot.client;
    const sessions: AgentSessionInfo[] = [];
    let cursor: string | undefined;
    const seenCursors = new Set<string>();
    for (let page = 0; page < MAX_LIST_PAGES_PER_AGENT; page++) {
      const response = await this.#runRpc(presetId, () => client.listSessions({ cwd, cursor }));
      for (const session of response.sessions) {
        this.#sessionOwners.set(session.sessionId, presetId);
        sessions.push({ ...session, presetId });
      }
      const next = response.nextCursor ?? undefined;
      if (!next || seenCursors.has(next)) break;
      seenCursors.add(next);
      cursor = next;
    }
    return sessions;
  }

  async #stopSlot(slot: AgentSlot, reason: string): Promise<void> {
    if (!slot.bridge.running && !slot.connecting) return;
    slot.stopping = true;
    try {
      await slot.bridge.stop(reason);
    } finally {
      slot.stopping = false;
    }
  }

  #connectSlot(
    presetId: AgentPresetId,
    snapshot: AgentConfigSnapshot,
  ): Promise<InitializeResponse> {
    if (this.#shuttingDown) return Promise.reject(new Error("SoloLab 正在退出"));
    const slot = this.#getOrCreateSlot(presetId);
    if (slot.client && !slot.client.closed && slot.initialized && slot.preset) {
      return Promise.resolve(slot.initialized);
    }
    slot.connecting ??= this.#startSlot(slot, snapshot).catch((error: unknown) => {
      slot.connecting = undefined;
      this.#setSlotState(slot, "error", error instanceof Error ? error.message : String(error));
      throw error;
    });
    return slot.connecting;
  }

  async #startSlot(slot: AgentSlot, snapshot: AgentConfigSnapshot): Promise<InitializeResponse> {
    slot.stopping = false;
    this.#setSlotState(slot, "connecting");

    let launchPreset: AgentPreset =
      snapshot.presets.find((item) => item.id === slot.presetId) ?? snapshot.activePreset;

    const transportChannel = {
      messages: new Set<(line: string) => void>(),
      closes: new Set<(reason: string) => void>(),
    };
    slot.transport = transportChannel;

    await slot.bridge.start(async () => {
      if (this.#options.launchOverride) {
        const overridden = await this.#options.launchOverride(slot.presetId);
        if (overridden.preset) launchPreset = overridden.preset;
        return overridden;
      }
      const resolved = await this.#options.config.resolveLaunch(slot.presetId);
      launchPreset = resolved.preset;
      return {
        bin: resolved.bin,
        args: resolved.args,
        env: resolved.env,
      };
    });

    const bridge = slot.bridge;
    const lineTransport: LineTransport = {
      send: (line) =>
        bridge.send(line).catch(() => {
          void bridge.stop("写入 ACP Agent 失败");
        }),
      onMessage: (listener) => {
        transportChannel.messages.add(listener);
        return () => transportChannel.messages.delete(listener);
      },
      onClose: (listener) => {
        transportChannel.closes.add(listener);
        return () => transportChannel.closes.delete(listener);
      },
      close: () => void bridge.stop(),
    };

    const client = AcpClient.fromLineTransport(lineTransport, {
      name: this.#options.clientInfo.name,
    });

    client.onSessionUpdate((notification) => {
      if (this.#suppressedProbeSessions.has(notification.sessionId)) return;
      this.#sessionOwners.set(notification.sessionId, slot.presetId);
      if (notification.update.sessionUpdate === "subagent_update") {
        const childId = notification.update.sessionId;
        if (childId && childId !== notification.sessionId) {
          this.#subagentParents.set(childId, notification.sessionId);
          this.#sessionOwners.set(childId, slot.presetId);
        }
      }
      if (
        notification.update.sessionUpdate === "tool_call" ||
        notification.update.sessionUpdate === "tool_call_update"
      ) {
        this.#recordToolCallSnapshot(notification.update);
      }
      if (notification.update.sessionUpdate === "config_option_update") {
        this.#recordSessionModels(
          slot.presetId,
          notification.sessionId,
          notification.update.configOptions,
          undefined,
        );
        this.#recordSessionMode(
          notification.sessionId,
          notification.update.configOptions,
          undefined,
        );
        if (this.#isSessionAutoMode(notification.sessionId)) {
          this.#autoApprovePendingMcpPermissions(notification.sessionId);
        }
      } else if (notification.update.sessionUpdate === "current_mode_update") {
        const grokLockedAuto =
          slot.presetId === "grok" && this.#grokSessionModes.get(notification.sessionId) === "auto";
        if (!grokLockedAuto) {
          if (slot.presetId === "grok") {
            this.#grokSessionModes.set(notification.sessionId, notification.update.currentModeId);
          }
          this.#sessionModes.set(notification.sessionId, {
            id: notification.update.currentModeId,
          });
          if (this.#isSessionAutoMode(notification.sessionId)) {
            this.#autoApprovePendingMcpPermissions(notification.sessionId);
          }
        }
      }
      this.#options.usageTracker?.onSessionUpdate(notification);
      this.#emit({ kind: "sessionUpdate", presetId: slot.presetId, notification });
      if (slot.presetId === "agy") {
        this.#agySubagentWatcher.observeSessionUpdate(notification, launchPreset.args);
      }
      this.#maybeEmitMetaContextUsage(slot, notification);
    });

    client.onPermissionRequest((request, { signal }) => {
      const cached = this.#toolCallsById.get(request.toolCall.toolCallId);
      if (!signal.aborted && isMemoryMcpToolCall(request.toolCall, cached?.name)) {
        const allow = this.#selectAutoApproveOption(request.options, true);
        if (allow) {
          return Promise.resolve({
            outcome: { outcome: "selected", optionId: allow.optionId },
          });
        }
      }
      if (
        !signal.aborted &&
        this.#isSessionAutoMode(request.sessionId) &&
        isMcpToolCall(request.toolCall, {
          knownToolName: cached?.name,
          knownTitles: cached?.titles,
          knownRawInput: cached?.rawInput,
          knownMeta: cached?.meta,
          requestMeta: request._meta,
          knownServerNames: this.#sessionMcpServersFor(request.sessionId),
        })
      ) {
        const allow = this.#selectAutoApproveOption(request.options, false);
        if (allow) {
          return Promise.resolve({
            outcome: { outcome: "selected", optionId: allow.optionId },
          });
        }
      }
      return new Promise<RequestPermissionResponse>((resolve) => {
        const requestId = `perm-${this.#nextPermissionId++}`;
        const permission: PendingPermission = {
          requestId,
          sessionId: request.sessionId,
          toolCall: request.toolCall,
          options: request.options,
          meta: request._meta,
        };
        const onAbort = () => {
          if (!this.#pending.delete(requestId)) return;
          resolve({ outcome: { outcome: "cancelled" } });
          this.#emit({
            kind: "permissionResolved",
            presetId: slot.presetId,
            requestId,
            sessionId: request.sessionId,
            reason: "cancelled",
          });
        };
        if (signal.aborted) {
          resolve({ outcome: { outcome: "cancelled" } });
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
        this.#pending.set(requestId, {
          presetId: slot.presetId,
          permission,
          resolve,
          cleanup: () => signal.removeEventListener("abort", onAbort),
        });
        this.#emit({ kind: "permissionRequested", presetId: slot.presetId, permission });
      });
    });

    slot.client = client;
    let initialized: InitializeResponse;
    try {
      initialized = await this.#initializeWithSubagentFallback(slot.presetId, client);
      if (client.closed) {
        throw new Error("ACP Agent 在握手期间退出");
      }
    } catch (error) {
      slot.client = undefined;
      slot.initialized = undefined;
      slot.stopping = true;
      try {
        client.close("ACP 握手失败");
        await slot.bridge.stop("ACP 握手失败");
      } finally {
        slot.stopping = false;
      }
      throw error;
    }

    slot.initialized = initialized;
    slot.preset = launchPreset;
    this.#reportAgyPlanLabel(slot.presetId, initialized._meta);
    slot.modelContextSizes.clear();
    if (isRecord(initialized._meta) && isRecord(initialized._meta.modelState)) {
      extractModelContextSizesFromRaw(
        initialized._meta.modelState.availableModels,
        slot.modelContextSizes,
      );
    }
    slot.startedAt = Date.now();
    this.#setSlotState(slot, "ready");
    return initialized;
  }

  #onSlotClosed(slot: AgentSlot, reason: string): void {
    if (slot.presetId === "agy") {
      this.#agySubagentWatcher.stopAll();
    }
    for (const listener of slot.transport.closes) listener(reason);
    slot.client = undefined;
    slot.initialized = undefined;
    slot.connecting = undefined;
    this.#clearPending("closed", slot.presetId);
    this.#setSlotState(slot, "closed", reason);

    if (slot.stopping || this.#shuttingDown) {
      slot.stopping = false;
      return;
    }
    if (
      slot.startedAt > 0 &&
      Date.now() - slot.startedAt >= (this.#options.stableMs ?? STABLE_MS)
    ) {
      slot.restartAttempts = 0;
    }
    this.#scheduleRestart(slot);
  }

  #scheduleRestart(slot: AgentSlot): void {
    const delays = this.#options.restartDelaysMs ?? RESTART_DELAYS_MS;
    if (slot.restartTimer || this.#shuttingDown) return;
    const delay = delays[slot.restartAttempts];
    if (delay === undefined) return;
    slot.restartAttempts += 1;
    slot.restartTimer = setTimeout(() => {
      slot.restartTimer = undefined;
      this.connect(slot.presetId).catch(() => {
        // 启动前失败不会触发 bridge onClose，在这里继续排下一次退避。
        this.#scheduleRestart(slot);
      });
    }, delay);
  }

  #clearPending(reason: "cancelled" | "closed", presetId?: AgentPresetId): void {
    for (const [requestId, entry] of this.#pending) {
      if (presetId && entry.presetId !== presetId) continue;
      this.#pending.delete(requestId);
      entry.cleanup();
      entry.resolve({ outcome: { outcome: "cancelled" } });
      this.#emit({
        kind: "permissionResolved",
        presetId: entry.presetId,
        requestId,
        sessionId: entry.permission.sessionId,
        reason,
      });
    }
  }

  async #runRpc<T>(presetId: AgentPresetId, op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch (error) {
      if (isAuthRequiredError(error)) {
        const message = error instanceof Error ? error.message : String(error);
        const data =
          typeof error === "object" && error !== null && "data" in error
            ? (error as { data?: unknown }).data
            : undefined;
        this.#emit({ kind: "authRequired", presetId, message, data });
      }
      throw error;
    }
  }

  async #skillsPrompt(): Promise<string> {
    if (!this.#options.getSkillsPrompt) return "";
    try {
      return (await this.#options.getSkillsPrompt()).trim();
    } catch {
      return "";
    }
  }

  async #notesMcpUrl(): Promise<string | undefined> {
    if (!this.#options.getNotesMcpUrl) return undefined;
    try {
      return await this.#options.getNotesMcpUrl();
    } catch {
      return undefined;
    }
  }

  async #memoryMcpUrl(): Promise<string | undefined> {
    if (!this.#options.getMemoryMcpUrl) return undefined;
    try {
      return await this.#options.getMemoryMcpUrl();
    } catch {
      return undefined;
    }
  }

  async #canvasMcpUrl(): Promise<string | undefined> {
    if (!this.#options.getCanvasMcpUrl) return undefined;
    try {
      return await this.#options.getCanvasMcpUrl();
    } catch {
      return undefined;
    }
  }

  async #browserMcpUrl(): Promise<string | undefined> {
    if (!this.#options.getBrowserMcpUrl) return undefined;
    try {
      return await this.#options.getBrowserMcpUrl();
    } catch {
      return undefined;
    }
  }

  async #externalMcpServers(): Promise<McpServer[]> {
    if (!this.#options.getExternalMcpServers) return [];
    try {
      return await this.#options.getExternalMcpServers();
    } catch {
      return [];
    }
  }

  async #externalMcpStatuses(): Promise<AgentMcpStatus[]> {
    if (!this.#options.getExternalMcpStatuses) return [];
    try {
      return await this.#options.getExternalMcpStatuses();
    } catch {
      return [];
    }
  }

  async #cliMcpStatuses(): Promise<AgentMcpStatus[]> {
    try {
      return (await this.#options.getCliMcpStatuses?.()) ?? [];
    } catch {
      return [];
    }
  }

  async #cliMcpNamesForPreset(presetId: AgentPresetId, cwd?: string): Promise<ReadonlySet<string>> {
    try {
      return (await this.#options.getCliMcpNamesForPreset?.(presetId, cwd)) ?? new Set();
    } catch {
      return new Set();
    }
  }

  async #mcpServers(
    presetId: AgentPresetId,
    cwd?: string,
  ): Promise<{ mcpServers: McpServer[]; nativeCliNames: ReadonlySet<string> }> {
    const [notesUrl, memoryUrl, canvasUrl, browserUrl, externalServers, nativeCliNames] =
      await Promise.all([
        this.#notesMcpUrl(),
        this.#memoryMcpUrl(),
        this.#canvasMcpUrl(),
        this.#browserMcpUrl(),
        this.#externalMcpServers(),
        this.#cliMcpNamesForPreset(presetId, cwd),
      ]);
    const servers: McpServer[] = [];
    const seen = new Set<string>();
    if (notesUrl) {
      seen.add(NOTES_MCP_NAME.toLowerCase());
      servers.push({
        type: "http",
        name: NOTES_MCP_NAME,
        url: notesUrl,
        headers: [],
      });
    }
    if (memoryUrl) {
      seen.add(MEMORY_MCP_NAME.toLowerCase());
      servers.push({
        type: "http",
        name: MEMORY_MCP_NAME,
        url: memoryUrl,
        headers: [],
      });
    }
    if (canvasUrl) {
      seen.add(CANVAS_MCP_NAME.toLowerCase());
      servers.push({
        type: "http",
        name: CANVAS_MCP_NAME,
        url: canvasUrl,
        headers: [],
      });
    }
    if (browserUrl) {
      seen.add(BROWSER_MCP_NAME.toLowerCase());
      servers.push({
        type: "http",
        name: BROWSER_MCP_NAME,
        url: browserUrl,
        headers: [],
      });
    }
    for (const external of externalServers) {
      const lower = external.name.toLowerCase();
      // 如果目标 CLI 自己的配置里已经启用了同名 MCP，跳过重复下发，避免拉起双进程或覆盖 CLI 托管的 OAuth。
      if (seen.has(lower) || nativeCliNames.has(lower)) continue;
      seen.add(lower);
      servers.push(external);
    }
    return { mcpServers: servers, nativeCliNames };
  }

  #scratchCwd(): string {
    return resolve(this.#options.defaultCwd ?? homedir());
  }

  async #buildAgentStatuses(snapshot: AgentConfigSnapshot): Promise<AgentInstanceStatus[]> {
    return Promise.all(
      snapshot.enabledPresets.map(async (preset) => {
        const probe = await this.#options.config.probe(preset.id);
        const slot = this.#slots.get(preset.id);
        return {
          presetId: preset.id,
          preset: slot?.preset ?? preset,
          state: slot?.state ?? "idle",
          reason: slot?.lastReason,
          probe,
          agentInfo: slot?.initialized?.agentInfo ?? null,
          agentCapabilities: slot?.initialized?.agentCapabilities ?? null,
          authMethods: slot?.initialized?.authMethods ?? [],
          initialConfigOptions: extractInitialConfigOptions(slot?.initialized),
          initialThoughtLevelsByModel: extractInitialThoughtLevelsByModel(
            slot?.initialized,
            preset.id,
          ),
          initialModes: extractInitialModes(preset.id, slot?.initialized),
          initialAvailableCommands: extractInitialAvailableCommands(slot?.initialized, preset.id),
        };
      }),
    );
  }

  async #buildConnectResult(
    snapshot: AgentConfigSnapshot,
    focusPresetId: AgentPresetId,
  ): Promise<AgentConnectResult> {
    const agents = await this.#buildAgentStatuses(snapshot);
    const focusSlot = this.#slots.get(focusPresetId);
    const activePreset = focusSlot?.preset ?? snapshot.activePreset;
    return {
      protocolVersion: focusSlot?.initialized?.protocolVersion ?? 1,
      agentInfo: focusSlot?.initialized?.agentInfo ?? null,
      agentCapabilities: focusSlot?.initialized?.agentCapabilities ?? null,
      authMethods: focusSlot?.initialized?.authMethods ?? [],
      activePreset,
      agents,
      pendingPermissions: this.pendingPermissions(),
      scratchCwd: this.#scratchCwd(),
    };
  }

  #reportAgyPlanLabel(presetId: AgentPresetId, meta: unknown): void {
    if (presetId !== "agy" || !this.#options.onAgyPlanLabelDetected) return;
    const label = extractAgyPlanLabelFromMeta(meta);
    if (label) {
      this.#options.onAgyPlanLabelDetected(label);
    }
  }

  #setSlotState(slot: AgentSlot, state: AgentConnectionState, reason?: string): void {
    if (slot.state === state && slot.lastReason === reason) return;
    slot.state = state;
    slot.lastReason = reason;
    this.#emit({
      kind: "stateChanged",
      presetId: slot.presetId,
      state,
      ...(reason !== undefined ? { reason } : {}),
    });
  }

  #recordSessionModels(
    presetId: AgentPresetId,
    sessionId: string,
    configOptions?: SessionConfigOption[] | null,
    models?: unknown,
  ): void {
    const slot = this.#slots.get(presetId);
    if (slot && isRecord(models)) {
      extractModelContextSizesFromRaw(models.availableModels, slot.modelContextSizes);
    }
    const modelId = extractCurrentModelValue(configOptions, models);
    if (modelId) this.#sessionModelIds.set(sessionId, modelId);
  }

  #recordSessionMode(
    sessionId: string,
    configOptions?: SessionConfigOption[] | null,
    modes?: SessionModeState | null,
    fallbackFromSessionId?: string,
  ): boolean {
    const extracted = extractSessionMode(configOptions, modes);
    if (extracted) {
      this.#sessionModes.set(sessionId, {
        id: extracted.id,
        ...(extracted.name ? { name: extracted.name } : {}),
      });
      if (extracted.configId) {
        this.#sessionModeConfigIds.set(sessionId, extracted.configId);
      }
      return true;
    }
    if (fallbackFromSessionId) {
      const inheritedMode = this.#sessionModes.get(fallbackFromSessionId);
      if (inheritedMode) {
        this.#sessionModes.set(sessionId, { ...inheritedMode });
      }
      const inheritedConfigId = this.#sessionModeConfigIds.get(fallbackFromSessionId);
      if (inheritedConfigId) {
        this.#sessionModeConfigIds.set(sessionId, inheritedConfigId);
      }
      return Boolean(inheritedMode);
    }
    return false;
  }

  #recordSessionMcpServers(
    sessionId: string,
    mcpServers: readonly McpServer[],
    nativeCliNames?: ReadonlySet<string>,
  ): void {
    const names = new Set<string>();
    for (const server of mcpServers) {
      const trimmed = typeof server.name === "string" ? server.name.trim().toLowerCase() : "";
      if (trimmed) names.add(trimmed);
    }
    if (nativeCliNames) {
      for (const cliName of nativeCliNames) {
        const trimmed = cliName.trim().toLowerCase();
        if (trimmed) names.add(trimmed);
      }
    }
    this.#sessionMcpServers.set(sessionId, names);
  }

  #recordToolCallSnapshot(update: {
    toolCallId: string;
    name?: string | null;
    title?: string | null;
    rawInput?: unknown;
    _meta?: unknown;
  }): void {
    const existing = this.#toolCallsById.get(update.toolCallId);
    if (!existing && this.#toolCallsById.size >= 1000) {
      const oldest = this.#toolCallsById.keys().next().value;
      if (oldest) this.#toolCallsById.delete(oldest);
    }
    const titles = existing ? [...existing.titles] : [];
    const nextTitle = typeof update.title === "string" ? update.title.trim() : "";
    if (nextTitle && titles.length < 4 && !titles.includes(nextTitle)) {
      titles.push(nextTitle);
    }
    const name =
      typeof update.name === "string" && update.name.trim() ? update.name.trim() : existing?.name;
    const rawInput = update.rawInput !== undefined ? update.rawInput : existing?.rawInput;
    const meta = isRecord(update._meta) ? { ...existing?.meta, ...update._meta } : existing?.meta;
    this.#toolCallsById.set(update.toolCallId, {
      ...(name ? { name } : {}),
      titles,
      ...(rawInput !== undefined ? { rawInput } : {}),
      ...(meta ? { meta } : {}),
    });
  }

  /** 握手时声明支持 ACP 子智能体会话；若旧版 Agent 严格校验报 -32602，自动降级重试。 */
  async #initializeWithSubagentFallback(
    presetId: AgentPresetId,
    client: AcpClient,
  ): Promise<InitializeResponse> {
    try {
      return await this.#runRpc(presetId, () =>
        client.initialize({
          clientInfo: this.#options.clientInfo,
          clientCapabilities: { subagents: {} },
        }),
      );
    } catch (error) {
      if (error instanceof AgentRpcError && error.code === -32602 && !client.closed) {
        return this.#runRpc(presetId, () =>
          client.initialize({
            clientInfo: this.#options.clientInfo,
            clientCapabilities: {},
          }),
        );
      }
      throw error;
    }
  }

  #isDescendantSession(sessionId: string, ancestorSessionId: string): boolean {
    const visited = new Set<string>();
    let current: string | undefined = sessionId;
    while (current && !visited.has(current)) {
      if (current === ancestorSessionId) return true;
      visited.add(current);
      current = this.#subagentParents.get(current);
    }
    return false;
  }

  #sessionMcpServersFor(sessionId: string): Set<string> | undefined {
    const visited = new Set<string>();
    let current: string | undefined = sessionId;
    while (current && !visited.has(current)) {
      const servers = this.#sessionMcpServers.get(current);
      if (servers) return servers;
      visited.add(current);
      current = this.#subagentParents.get(current);
    }
    return undefined;
  }

  #isSessionAutoMode(sessionId: string): boolean {
    const visited = new Set<string>();
    let current: string | undefined = sessionId;
    while (current && !visited.has(current)) {
      const mode = this.#sessionModes.get(current);
      if (isAutoApprovalMode(mode?.id, mode?.name)) return true;
      if (this.#grokSessionModes.get(current) === "auto") return true;
      visited.add(current);
      current = this.#subagentParents.get(current);
    }
    return false;
  }

  #selectAutoApproveOption<T extends { kind: string; optionId: string }>(
    options: readonly T[],
    preferAlways: boolean,
  ): T | undefined {
    if (preferAlways) {
      return (
        options.find((option) => option.kind === "allow_always") ??
        options.find((option) => option.kind === "allow_once")
      );
    }
    return (
      options.find((option) => option.kind === "allow_once") ??
      options.find((option) => option.kind === "allow_always")
    );
  }

  #autoApprovePendingMcpPermissions(sessionId: string): void {
    for (const [requestId, entry] of this.#pending) {
      if (!this.#isDescendantSession(entry.permission.sessionId, sessionId)) continue;
      const cached = this.#toolCallsById.get(entry.permission.toolCall.toolCallId);
      if (
        !isMcpToolCall(entry.permission.toolCall, {
          knownToolName: cached?.name,
          knownTitles: cached?.titles,
          knownRawInput: cached?.rawInput,
          knownMeta: cached?.meta,
          requestMeta: entry.permission.meta,
          knownServerNames: this.#sessionMcpServersFor(entry.permission.sessionId),
        })
      ) {
        continue;
      }
      const allow = this.#selectAutoApproveOption(entry.permission.options, false);
      if (!allow) continue;
      this.#pending.delete(requestId);
      entry.cleanup();
      entry.resolve({ outcome: { outcome: "selected", optionId: allow.optionId } });
      this.#emit({
        kind: "permissionResolved",
        presetId: entry.presetId,
        requestId,
        sessionId: entry.permission.sessionId,
        reason: "responded",
      });
    }
  }

  #resolveContextWindowSize(
    slot: AgentSlot | undefined,
    sessionId: string,
    modelId?: string,
  ): number | undefined {
    const resolvedModel = modelId ?? this.#sessionModelIds.get(sessionId);
    if (slot) {
      if (resolvedModel) {
        const matched = slot.modelContextSizes.get(resolvedModel);
        if (matched && matched > 0) return matched;
      }
      const first = slot.modelContextSizes.values().next().value;
      if (typeof first === "number" && first > 0) return first;
      if (slot.presetId === "grok") return GROK_DEFAULT_CONTEXT_TOKENS;
    }
    return undefined;
  }

  #emitSyntheticUsageUpdate(
    slot: AgentSlot | undefined,
    sessionId: string,
    used: number,
    costUsd?: number,
    modelId?: string,
  ): void {
    if (!slot || !Number.isFinite(used) || used <= 0) return;
    const size = this.#resolveContextWindowSize(slot, sessionId, modelId);
    if (!size || size <= 0) return;
    const roundedUsed = Math.round(used);
    const dedupeKey = `${roundedUsed}:${size}:${costUsd !== undefined ? costUsd.toFixed(6) : ""}`;
    if (this.#lastContextUsage.get(sessionId) === dedupeKey) return;
    this.#lastContextUsage.set(sessionId, dedupeKey);
    this.#emit({
      kind: "sessionUpdate",
      presetId: slot.presetId,
      notification: {
        sessionId,
        update: {
          sessionUpdate: "usage_update",
          used: roundedUsed,
          size,
          ...(costUsd !== undefined ? { cost: { amount: costUsd, currency: "USD" } } : {}),
        },
      },
    });
  }

  #maybeEmitMetaContextUsage(
    slot: AgentSlot,
    notification: { sessionId: string; update: { sessionUpdate: string }; _meta?: unknown },
  ): void {
    if (notification.update.sessionUpdate === "usage_update") {
      this.#lastContextUsage.delete(notification.sessionId);
      return;
    }
    if (!isRecord(notification._meta)) return;
    const totalTokens = notification._meta.totalTokens;
    if (typeof totalTokens === "number" && Number.isFinite(totalTokens) && totalTokens > 0) {
      this.#emitSyntheticUsageUpdate(slot, notification.sessionId, totalTokens);
    }
  }

  #emitPromptContextUsage(
    presetId: AgentPresetId,
    sessionId: string,
    response: PromptResponse,
  ): void {
    if (!isRecord(response._meta)) return;
    const meta = response._meta;
    const totalTokens = meta.totalTokens;
    if (typeof totalTokens !== "number" || !Number.isFinite(totalTokens) || totalTokens <= 0) {
      return;
    }
    const modelId =
      typeof meta.modelId === "string" && meta.modelId.trim() ? meta.modelId.trim() : undefined;
    if (modelId) this.#sessionModelIds.set(sessionId, modelId);
    const metaUsage = isRecord(meta.usage) ? meta.usage : undefined;
    const costTicks = metaUsage?.costUsdTicks;
    const costUsd =
      typeof costTicks === "number" && Number.isFinite(costTicks) && costTicks >= 0
        ? costTicks / COST_USD_TICKS_PER_USD
        : undefined;
    this.#emitSyntheticUsageUpdate(
      this.#slots.get(presetId),
      sessionId,
      totalTokens,
      costUsd,
      modelId,
    );
  }

  #emit(event: AgentEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
