/**
 * Coding 工作台（ACP 协议）在主进程、预加载脚本和界面（apps/web）之间共享的类型定义。
 *
 * 只放类型与纯常量，不依赖 Node 或 Electron，这样浏览器/渲染进程也能安全引用。
 */
import type {
  AgentCapabilities,
  AgentConnectionState,
  AgentEvent,
  AgentRequestOutcome,
  AuthMethod,
  AvailableCommand,
  CloseSessionResponse,
  ContentBlock,
  ForkSessionResponse,
  Implementation,
  ListSessionsResponse,
  LoadSessionResponse,
  NewSessionResponse,
  PendingPermission,
  PermissionOption,
  PermissionOptionKind,
  Plan,
  PlanEntry,
  PromptResponse,
  RequestPermissionOutcome,
  SerializedAgentError,
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionId,
  SessionInfo,
  SessionModeState,
  SessionNotification,
  SessionUpdate,
  SetSessionConfigOptionResponse,
  SetSessionModeResponse,
  StopReason,
  ToolCall,
  ToolCallContent,
  ToolCallLocation,
  ToolCallStatus,
  ToolKind,
  UsageUpdate,
} from "@sololab/agent-protocol";

export type {
  AgentCapabilities,
  AgentConnectionState,
  AgentEvent,
  AgentRequestOutcome,
  AuthMethod,
  AvailableCommand,
  CloseSessionResponse,
  ContentBlock,
  ForkSessionResponse,
  Implementation,
  ListSessionsResponse,
  LoadSessionResponse,
  NewSessionResponse,
  PendingPermission,
  PermissionOption,
  PermissionOptionKind,
  Plan,
  PlanEntry,
  PromptResponse,
  RequestPermissionOutcome,
  SerializedAgentError,
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionId,
  SessionInfo,
  SessionModeState,
  SessionNotification,
  SessionUpdate,
  SetSessionConfigOptionResponse,
  SetSessionModeResponse,
  StopReason,
  ToolCall,
  ToolCallContent,
  ToolCallLocation,
  ToolCallStatus,
  ToolKind,
  UsageUpdate,
};

/** 零依赖跨进程错误还原（供 preload 使用，避免把 SDK/zod 打进 preload）。 */
export function unwrapAgentOutcome<T>(outcome: AgentRequestOutcome<T>): T {
  if (outcome.ok) return outcome.result;
  const { error } = outcome;
  const reconstructed = new Error(error.message) as Error & { code?: number; data?: unknown };
  if (error.kind === "rpc") {
    // contextBridge 克隆 Error 时会保留 name 和 message，自定义属性可能被丢弃；
    // 对 -32000 额外赋予 AgentAuthRequiredError 名称，渲染进程就能精确识别。
    reconstructed.name = error.code === -32000 ? "AgentAuthRequiredError" : "AgentRpcError";
    reconstructed.code = error.code;
    if (error.data !== undefined) reconstructed.data = error.data;
  } else if (error.kind === "disconnected") {
    reconstructed.name = "AgentDisconnectedError";
  }
  throw reconstructed;
}

/** 内置与自定义 ACP Agent 预设标识。 */
export type AgentPresetId = "agy" | "codex" | "claude" | "gemini" | "custom";

/** 单个 ACP Agent 预设定义。SoloLab 只拉起本机官方 CLI，绝不触碰任何 OAuth token。 */
export type AgentPreset = {
  id: AgentPresetId;
  name: string;
  description: string;
  command: string;
  args: string[];
  /** 未登录时给用户展示的推荐本机登录命令。 */
  loginCommand: string;
  /** 探测版本时用的参数，默认 ["--version"]。 */
  versionArgs?: string[];
};

export type AgentPresetOverride = {
  command?: string;
  args?: string[];
};

export type AgentCustomConfig = {
  command: string;
  args: string[];
  env?: Record<string, string>;
  loginCommand?: string;
};

/** 持久化在 userData/agent-config.json 中的配置。 */
export type AgentConfig = {
  activePresetId: AgentPresetId;
  overrides?: Partial<Record<Exclude<AgentPresetId, "custom">, AgentPresetOverride>>;
  custom: AgentCustomConfig;
};

export type AgentConfigInput = Partial<AgentConfig>;

export type AgentConfigSnapshot = {
  config: AgentConfig;
  presets: AgentPreset[];
  activePreset: AgentPreset;
};

/** 探测本机某个 ACP CLI 是否安装、路径和版本。 */
export type AgentProbeResult = {
  presetId: AgentPresetId;
  command: string;
  args: string[];
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  loginCommand: string;
  error?: string;
};

/** 本机 sololab_notes HTTP MCP 的挂载状态。 */
export type AgentMcpStatus = {
  name: string;
  running: boolean;
  url: string | null;
};

/** connect() / restart() 的返回值。 */
export type AgentConnectResult = {
  protocolVersion: number;
  agentInfo: Implementation | null;
  agentCapabilities: AgentCapabilities | null;
  authMethods: AuthMethod[];
  activePreset: AgentPreset;
  pendingPermissions: PendingPermission[];
  /** 「无项目新聊天」使用的专属工作目录，用来精准区分无项目会话与普通项目会话。 */
  scratchCwd: string;
};

/** status() 返回的完整状态快照。 */
export type AgentStatus = {
  state: AgentConnectionState;
  reason?: string;
  activePreset: AgentPreset;
  probe: AgentProbeResult;
  agentInfo: Implementation | null;
  agentCapabilities: AgentCapabilities | null;
  authMethods: AuthMethod[];
  notesMcp: AgentMcpStatus;
  scratchCwd: string;
};

/** 发给 session/prompt 的单个内容块；localImage 由主进程读盘并转成 ACP image base64 块。 */
export type AgentPromptInput = ContentBlock | { type: "localImage"; path: string };

export type AgentListSessionsParams = {
  cwd?: string;
  cursor?: string;
};

export type AgentNewSessionParams = {
  /** 可选：不传时主进程自动回退到专属无项目目录（scratchCwd）。 */
  cwd?: string;
  additionalDirectories?: string[];
};

export type AgentNewSessionResult = NewSessionResponse & {
  cwd: string;
};

export type AgentLoadSessionParams = {
  sessionId: SessionId;
  cwd: string;
  additionalDirectories?: string[];
};

export type AgentForkSessionParams = {
  sessionId: SessionId;
  cwd: string;
  additionalDirectories?: string[];
};

export type AgentCloseSessionParams = {
  sessionId: SessionId;
};

export type AgentPromptParams = {
  sessionId: SessionId;
  prompt: AgentPromptInput[];
};

export type AgentCancelParams = {
  sessionId: SessionId;
};

export type AgentSetConfigOptionParams = {
  sessionId: SessionId;
  configId: string;
  value: string | boolean;
};

export type AgentSetModeParams = {
  sessionId: SessionId;
  modeId: string;
};

/** 用户在 Coding 侧栏添加过的本地项目目录。 */
export type AgentProject = {
  path: string;
  name: string;
  addedAt: string;
};

/** 主进程持久化的项目分组状态：手动添加的项目 + 显式移除（隐藏）的目录。 */
export type AgentProjectsSnapshot = {
  projects: AgentProject[];
  hidden: string[];
};

export type AgentAttachmentKind = "folder" | "file" | "image";

/**
 * 预加载脚本挂在 `window.sololab.agent` 上的接口契约（将在 Block 2 接入 IPC）。
 * Block 1 先把类型定稳，方便 @frontend 提前对齐。
 */
export interface AgentApi {
  /** 确保当前选中的 ACP Agent 已拉起并完成握手，返回握手信息与未答复审批列表。 */
  connect(): Promise<AgentConnectResult>;
  /** 返回当前连接状态、预设、CLI 探测结果和 sololab_notes MCP 状态。 */
  status(): Promise<AgentStatus>;
  /** 主动重启当前 ACP Agent 进程（例如刚完成本机登录后）。 */
  restart(): Promise<AgentConnectResult>;
  /** 获取当前 ACP Agent 子进程最近 500 行 stderr。 */
  stderr(): Promise<string[]>;

  listSessions(params?: AgentListSessionsParams): Promise<ListSessionsResponse>;
  /** 新建会话，主进程自动挂载 sololab_notes HTTP MCP；省略 cwd 时自动回退到默认目录。 */
  newSession(params?: AgentNewSessionParams): Promise<AgentNewSessionResult>;
  /** 加载历史会话；重放的 session/update 通过 onEvents 推送，且保证在返回前 flush 完毕。 */
  loadSession(params: AgentLoadSessionParams): Promise<LoadSessionResponse>;
  forkSession(params: AgentForkSessionParams): Promise<ForkSessionResponse>;
  closeSession(params: AgentCloseSessionParams): Promise<CloseSessionResponse>;
  prompt(params: AgentPromptParams): Promise<PromptResponse>;
  cancel(params: AgentCancelParams): Promise<void>;
  setConfigOption(params: AgentSetConfigOptionParams): Promise<SetSessionConfigOptionResponse>;
  setMode(params: AgentSetModeParams): Promise<SetSessionModeResponse>;

  /** 回复待审批的 session/request_permission 请求。 */
  respondPermission(requestId: string, outcome: RequestPermissionOutcome): Promise<void>;
  /** 订阅主进程推送的批量事件（sessionUpdate 16ms 合并，其余事件立刻送达）。 */
  onEvents(listener: (events: AgentEvent[]) => void): () => void;

  /** 本地项目目录管理（单一数据源：包含已保存项目与已隐藏项目）。 */
  listProjects(): Promise<AgentProjectsSnapshot>;
  addProject(path: string): Promise<AgentProjectsSnapshot>;
  removeProject(path: string): Promise<AgentProjectsSnapshot>;

  /** 系统文件/目录选择与拖拽附件解析。 */
  pickProject(): Promise<string | null>;
  pickFolder(title: string): Promise<string | null>;
  pickAttachments(): Promise<[path: string, kind: AgentAttachmentKind][]>;
  droppedAttachments(files: File[]): Promise<[path: string, kind: AgentAttachmentKind][]>;

  /** 多 Agent 预设配置与 CLI 可用性探测。 */
  getConfig(): Promise<AgentConfigSnapshot>;
  saveConfig(input: AgentConfigInput): Promise<AgentConfigSnapshot>;
  probeAgent(presetId?: AgentPresetId): Promise<AgentProbeResult>;
}
