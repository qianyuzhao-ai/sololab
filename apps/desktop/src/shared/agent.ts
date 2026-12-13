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
export type AgentPresetId = "agy" | "grok" | "codex" | "claude" | "pi" | "custom";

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
  /** 新建聊天时的默认 Agent（必须包含在 enabledPresetIds 中）。 */
  activePresetId: AgentPresetId;
  /** 同时启用的 ACP Agent 列表（汇总会话列表与统一模型选择器的来源）。 */
  enabledPresetIds: AgentPresetId[];
  overrides?: Partial<Record<Exclude<AgentPresetId, "custom">, AgentPresetOverride>>;
  custom: AgentCustomConfig;
};

export type AgentConfigInput = Partial<AgentConfig>;

export type AgentConfigSnapshot = {
  config: AgentConfig;
  presets: AgentPreset[];
  activePreset: AgentPreset;
  enabledPresets: AgentPreset[];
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

/** 本机、外部或 CLI 原生 MCP 的挂载状态。 */
export type AgentMcpStatus = {
  name: string;
  running: boolean;
  url: string | null;
  source?: "builtin" | "external" | "cli";
  transport?: "http" | "sse" | "stdio";
  description?: string;
  sourceLabel?: string;
  presetIds?: AgentPresetId[];
  configPath?: string;
};

/** 单个已启用 ACP Agent 的连接状态、能力与初始模型配置。 */
export type AgentInstanceStatus = {
  presetId: AgentPresetId;
  preset: AgentPreset;
  state: AgentConnectionState;
  reason?: string;
  probe: AgentProbeResult;
  agentInfo: Implementation | null;
  agentCapabilities: AgentCapabilities | null;
  authMethods: AuthMethod[];
  /** 握手阶段附带的模型/思考深度配置预览（例如 Grok 的 _meta.modelState）。 */
  initialConfigOptions?: SessionConfigOption[];
  /** 按模型 ID 区分的思考强度选项（null 表示该模型不支持思考强度调节）。 */
  initialThoughtLevelsByModel?: Record<
    string,
    Extract<SessionConfigOption, { type: "select" }> | null
  >;
  initialModes?: SessionModeState;
  /** 握手阶段附带的 Agent 斜杠命令预览（用于新聊天草稿态即可展示核心命令）。 */
  initialAvailableCommands?: AvailableCommand[];
};

/** connect() / restart() 的返回值。 */
export type AgentConnectResult = {
  protocolVersion: number;
  agentInfo: Implementation | null;
  agentCapabilities: AgentCapabilities | null;
  authMethods: AuthMethod[];
  activePreset: AgentPreset;
  /** 所有已启用 Agent 的当前状态快照。 */
  agents: AgentInstanceStatus[];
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
  /** 所有已启用 Agent 的当前状态快照。 */
  agents: AgentInstanceStatus[];
  notesMcp: AgentMcpStatus;
  memoryMcp: AgentMcpStatus;
  canvasMcp?: AgentMcpStatus;
  browserMcp?: AgentMcpStatus;
  /** 本机内置 MCP 服务统一状态列表（按展示顺序排列）。 */
  localMcps?: AgentMcpStatus[];
  scratchCwd: string;
};

/** 带来源 Agent 标记的会话摘要（用于多 Agent 汇总列表与路由）。 */
export type AgentSessionInfo = SessionInfo & {
  presetId?: AgentPresetId;
};

export type AgentListSessionsResult = Omit<ListSessionsResponse, "sessions"> & {
  sessions: AgentSessionInfo[];
};

/** 发给 session/prompt 的单个内容块；localImage 由主进程读盘并转成 ACP image base64 块。 */
export type AgentPromptInput = ContentBlock | { type: "localImage"; path: string };

export type AgentListSessionsParams = {
  cwd?: string;
  cursor?: string;
  /** 可选：只拉取指定 Agent 的会话；省略时并行汇总所有已启用且就绪的 Agent。 */
  presetId?: AgentPresetId;
};

export type AgentNewSessionParams = {
  /** 可选：不传时主进程自动回退到专属无项目目录（scratchCwd）。 */
  cwd?: string;
  additionalDirectories?: string[];
  /** 可选：指定用哪个已启用的 Agent 建会话，默认用 activePresetId。 */
  presetId?: AgentPresetId;
};

export type AgentNewSessionResult = NewSessionResponse & {
  cwd: string;
  presetId: AgentPresetId;
};

export type AgentLoadSessionParams = {
  sessionId: SessionId;
  cwd: string;
  additionalDirectories?: string[];
  presetId?: AgentPresetId;
};

export type AgentForkSessionParams = {
  sessionId: SessionId;
  cwd: string;
  additionalDirectories?: string[];
  presetId?: AgentPresetId;
};

export type AgentCloseSessionParams = {
  sessionId: SessionId;
  presetId?: AgentPresetId;
};

/** 本地归档的 Coding 会话记录（持久化在 userData/agent-sessions.json）。 */
export type ArchivedAgentSession = {
  sessionId: SessionId;
  presetId: AgentPresetId;
  archivedAt: string;
  title?: string | null;
  cwd?: string;
  updatedAt?: string | null;
};

export type AgentArchiveSessionParams = {
  sessionId: SessionId;
  presetId?: AgentPresetId;
  title?: string | null;
  cwd?: string;
  updatedAt?: string | null;
};

export type AgentUnarchiveSessionParams = {
  sessionId: SessionId;
  presetId?: AgentPresetId;
};

export type AgentDeleteSessionParams = {
  sessionId: SessionId;
  presetId?: AgentPresetId;
};

/** 删除会话的执行结果：deleted 表示底层已物理删除，hidden 表示底层暂不支持真删而回退到本地隐藏。 */
export type AgentDeleteSessionResult = {
  mode: "deleted" | "hidden";
};

/** 历史遗留或因底层不支持真删而留在本地黑名单中的会话记录。 */
export type DeletedAgentSession = {
  sessionId: SessionId;
  presetId: AgentPresetId;
  deletedAt: string;
};

export type AgentPurgeDeletedFailure = {
  sessionId: SessionId;
  presetId: AgentPresetId;
  reason: string;
};

export type AgentPurgeDeletedSessionsResult = {
  total: number;
  deletedCount: number;
  remainingCount: number;
  failed: AgentPurgeDeletedFailure[];
};

export type AgentPromptParams = {
  sessionId: SessionId;
  prompt: AgentPromptInput[];
  presetId?: AgentPresetId;
};

export type AgentCancelParams = {
  sessionId: SessionId;
  presetId?: AgentPresetId;
};

export type AgentSetConfigOptionParams = {
  sessionId: SessionId;
  configId: string;
  value: string | boolean;
  presetId?: AgentPresetId;
};

export type AgentSetModeParams = {
  sessionId: SessionId;
  modeId: string;
  presetId?: AgentPresetId;
};

/** 用户在 Coding 侧栏添加过的本地项目目录。 */
export type AgentProject = {
  path: string;
  name: string;
  addedAt: string;
};

/** 主进程持久化的项目分组状态：手动添加的项目、置顶项目与手动排序顺序。 */
export type AgentProjectsSnapshot = {
  projects: AgentProject[];
  /** 已置顶的项目规范化绝对路径列表（按置顶先后顺序）。 */
  pinnedProjects: string[];
  /** 手动排序模式下保存的项目规范化绝对路径顺序。 */
  manualOrder: string[];
};

/** 删除项目（仅移除项目及清理工作台会话，不删本地目录）入参。 */
export type AgentDeleteProjectParams = {
  path: string;
  /** 前端已知的该项目活跃会话列表，主进程会一并关闭/标记删除，并自动扫描删除已归档会话中属于该目录的条目。 */
  sessions?: Array<{ sessionId: string; presetId?: AgentPresetId }>;
};

export type AgentDeleteProjectResult = {
  snapshot: AgentProjectsSnapshot;
  deletedActiveCount: number;
  deletedArchivedCount: number;
};

/** 单个项目目录对应的 Git 仓库元信息（用于按 Git 仓库分组和显示分支/worktree 副标题）。 */
export type AgentProjectGitMeta = {
  path: string;
  /** Git 仓库主目录（对 worktree 会解析到主仓库根），非 Git 仓库为 null。 */
  repoRoot: string | null;
  /** 仓库展示名（repoRoot 最后一段）。 */
  repoName: string | null;
  /** 当前分支名（游离 HEAD 时为短 SHA 或 "HEAD"），非 Git 仓库为 null。 */
  branch: string | null;
  /** 是否为独立 git worktree。 */
  isWorktree: boolean;
};

/** 持久化在本地的 Coding 会话附加元数据（重命名、置顶、最后发送时间）。 */
export type AgentSessionMeta = {
  presetId: AgentPresetId;
  sessionId: string;
  /** 用户手动重命名的自定义标题。 */
  customTitle?: string;
  /** 是否置顶该会话。 */
  pinned?: boolean;
  /** 置顶时间（ISO 字符串）。 */
  pinnedAt?: string;
  /** 用户最后一次发送 prompt 的时间（ISO 字符串），用于 Sort By: Last Prompt。 */
  lastPromptAt?: string;
};

export type AgentUpdateSessionMetaParams = {
  sessionId: string;
  presetId?: AgentPresetId;
  /** 传字符串设置自定义标题；传 null 或空串清除自定义标题。 */
  customTitle?: string | null;
  pinned?: boolean;
  lastPromptAt?: string;
};

export type AgentAttachmentKind = "folder" | "file" | "image";

/** 粘贴进输入框的单个图片条目：带本机绝对路径（Finder 复制）或原始图片字节（截图/网页复制）。 */
export type AgentPastedImageInput = {
  path?: string;
  bytes?: Uint8Array;
  mimeType?: string;
  name?: string;
};

/**
 * 预加载脚本挂在 `window.sololab.agent` 上的接口契约（将在 Block 2 接入 IPC）。
 * Block 1 先把类型定稳，方便 @frontend 提前对齐。
 */
export interface AgentApi {
  /** 确保已启用的（或指定 presetId 的）ACP Agent 已拉起并完成握手，返回握手信息与未答复审批列表。 */
  connect(presetId?: AgentPresetId): Promise<AgentConnectResult>;
  /** 返回当前连接状态、所有已启用 Agent 快照、CLI 探测结果和 sololab_notes MCP 状态。 */
  status(): Promise<AgentStatus>;
  /** 主动重启指定（或全部已启用）ACP Agent 进程（例如刚完成本机登录后）。 */
  restart(presetId?: AgentPresetId): Promise<AgentConnectResult>;
  /** 获取指定（或默认）ACP Agent 子进程最近 500 行 stderr。 */
  stderr(presetId?: AgentPresetId): Promise<string[]>;

  listSessions(params?: AgentListSessionsParams): Promise<AgentListSessionsResult>;
  /** 新建会话，主进程自动挂载 sololab_notes HTTP MCP；省略 cwd 时自动回退到默认目录。 */
  newSession(params?: AgentNewSessionParams): Promise<AgentNewSessionResult>;
  /** 加载历史会话；重放的 session/update 通过 onEvents 推送，且保证在返回前 flush 完毕。 */
  loadSession(params: AgentLoadSessionParams): Promise<LoadSessionResponse>;
  forkSession(params: AgentForkSessionParams): Promise<ForkSessionResponse>;
  closeSession(params: AgentCloseSessionParams): Promise<CloseSessionResponse>;
  /** 列出本地已归档会话（按归档时间倒序）。 */
  listArchivedSessions(): Promise<ArchivedAgentSession[]>;
  /** 归档会话：移出 Coding 侧栏并阻止继续发送，直到在设置里恢复。 */
  archiveSession(params: AgentArchiveSessionParams): Promise<ArchivedAgentSession>;
  /** 取消归档会话：恢复回 Coding 侧栏对应项目或「最近」列表。 */
  unarchiveSession(params: AgentUnarchiveSessionParams): Promise<void>;
  /** 删除会话：优先调用底层真删除（ACP session/delete 或 CLI 子命令），不支持时回退到本地隐藏。 */
  deleteSession(params: AgentDeleteSessionParams): Promise<AgentDeleteSessionResult>;
  /** 列出仍停留在本地隐藏黑名单中的历史已删除会话记录。 */
  listDeletedSessions(): Promise<DeletedAgentSession[]>;
  /** 尝试对存量黑名单会话逐条执行底层物理删除，释放磁盘空间。 */
  purgeDeletedSessions(): Promise<AgentPurgeDeletedSessionsResult>;
  prompt(params: AgentPromptParams): Promise<PromptResponse>;
  cancel(params: AgentCancelParams): Promise<void>;
  setConfigOption(params: AgentSetConfigOptionParams): Promise<SetSessionConfigOptionResponse>;
  setMode(params: AgentSetModeParams): Promise<SetSessionModeResponse>;

  /** 回复待审批的 session/request_permission 请求。 */
  respondPermission(requestId: string, outcome: RequestPermissionOutcome): Promise<void>;
  /** 订阅主进程推送的批量事件（sessionUpdate 16ms 合并，其余事件立刻送达）。 */
  onEvents(listener: (events: AgentEvent[]) => void): () => void;

  /** 列出、更新会话本地元数据（重命名、置顶、最后提问时间）。 */
  listSessionMeta(): Promise<Record<string, AgentSessionMeta>>;
  updateSessionMeta(params: AgentUpdateSessionMetaParams): Promise<AgentSessionMeta>;

  /** 本地项目目录管理（添加、删除连带清理会话、置顶、手动排序、Git 仓库元信息）。 */
  listProjects(): Promise<AgentProjectsSnapshot>;
  addProject(path: string): Promise<AgentProjectsSnapshot>;
  removeProject(path: string): Promise<AgentProjectsSnapshot>;
  deleteProject(params: AgentDeleteProjectParams): Promise<AgentDeleteProjectResult>;
  pinProject(path: string, pinned: boolean): Promise<AgentProjectsSnapshot>;
  reorderProjects(paths: string[]): Promise<AgentProjectsSnapshot>;
  projectGitMeta(paths: string[]): Promise<Record<string, AgentProjectGitMeta>>;

  /** 系统文件/目录选择与拖拽附件解析。 */
  pickProject(): Promise<string | null>;
  pickFolder(title: string): Promise<string | null>;
  pickAttachments(): Promise<[path: string, kind: AgentAttachmentKind][]>;
  droppedAttachments(files: File[]): Promise<[path: string, kind: AgentAttachmentKind][]>;
  pastedAttachments(files: File[]): Promise<[path: string, kind: AgentAttachmentKind][]>;
  pasteClipboardImages(): Promise<[path: string, kind: AgentAttachmentKind][]>;

  /** 多 Agent 预设配置与 CLI 可用性探测。 */
  getConfig(): Promise<AgentConfigSnapshot>;
  saveConfig(input: AgentConfigInput): Promise<AgentConfigSnapshot>;
  probeAgent(presetId?: AgentPresetId): Promise<AgentProbeResult>;
}
