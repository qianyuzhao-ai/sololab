import type { AgentApi } from "./agent.ts";
import type { AIProviderId, AISettings, AISettingsInput, AITestFeature } from "./ai.ts";
import type { CanvasDocument, CanvasEvent, CanvasSaveInput, CanvasSummary } from "./canvas.ts";
import type { ContextBudgetSnapshot } from "./context-budget.ts";
import type { LocalePreference } from "./locale.ts";
import type {
  BuiltinMcpId,
  ExternalMcpImportResult,
  ExternalMcpServer,
  ExternalMcpServerInput,
  McpEvent,
  McpProbeResult,
  McpRemoteAuthInput,
  McpSnapshot,
} from "./mcp.ts";
import type {
  MemoryCreateInput,
  MemoryEvent,
  MemoryItem,
  MemorySettings,
  MemoryUpdateInput,
} from "./memory.ts";
import type {
  NoteBlock,
  NoteExportAsset,
  NoteExportFormat,
  Page,
  PageBacklink,
  PageSearchHit,
  PagesEvent,
  PageTreeNode,
  TrashedPage,
} from "./notes.ts";
import type { NotesAIPort, NotesAISettings, NotesAISettingsInput } from "./notes-ai.ts";
import type {
  DesktopNotificationClickEvent,
  DesktopNotificationInput,
  DesktopNotificationResult,
} from "./notifications.ts";
import type {
  CloudflaredProbeResult,
  PairedRemoteDeviceView,
  RemoteApnsEnvironment,
  RemoteApnsMode,
  RemoteApnsSettings,
  RemoteApnsSettingsInput,
  RemoteControlEvent,
  RemoteControlSettings,
  RemoteControlSettingsInput,
  RemoteControlSnapshot,
  RemotePairingTicketView,
  RemoteTestPushResult,
  RemoteTunnelMode,
  RemoteTunnelState,
} from "./remote-control.ts";
import type {
  ScreenshotCapturePayload,
  ScreenshotPermissionStatus,
  ScreenshotSaveResult,
  ScreenshotSettings,
  ScreenshotSettingsInput,
  ScreenshotStartOptions,
  ScreenshotStartResult,
  ScreenshotTranslateRequest,
  ScreenshotTranslateResult,
} from "./screenshot.ts";
import type {
  SkillCreateInput,
  SkillDetail,
  SkillEntry,
  SkillEvent,
  SkillImportInput,
  SkillImportInspectResult,
  SkillsSnapshot,
} from "./skills.ts";
import type { UpdateState } from "./updater.ts";
import type {
  QuotaSnapshot,
  UsageEvent,
  UsageFilter,
  UsageLogsQuery,
  UsagePriceItem,
  UsageRange,
  UsageSettings,
  UsageSettingsInput,
  UsageSummary,
  UsageTurnLog,
} from "./usage.ts";
import type { VoiceSettings, VoiceSettingsInput, VoiceStreamEvent } from "./voice.ts";

export type {
  AgentApi,
  AgentArchiveSessionParams,
  AgentAttachmentKind,
  AgentCancelParams,
  AgentCapabilities,
  AgentCloseSessionParams,
  AgentConfig,
  AgentConfigInput,
  AgentConfigSnapshot,
  AgentConnectionState,
  AgentConnectResult,
  AgentCustomConfig,
  AgentDeleteProjectParams,
  AgentDeleteProjectResult,
  AgentDeleteSessionParams,
  AgentDeleteSessionResult,
  AgentEvent,
  AgentForkSessionParams,
  AgentInstanceStatus,
  AgentListSessionsParams,
  AgentListSessionsResult,
  AgentLoadSessionParams,
  AgentMcpStatus,
  AgentNewSessionParams,
  AgentNewSessionResult,
  AgentPastedImageInput,
  AgentPreset,
  AgentPresetId,
  AgentPresetOverride,
  AgentProbeResult,
  AgentProject,
  AgentProjectGitMeta,
  AgentProjectsSnapshot,
  AgentPromptInput,
  AgentPromptParams,
  AgentPurgeDeletedFailure,
  AgentPurgeDeletedSessionsResult,
  AgentRequestOutcome,
  AgentSessionInfo,
  AgentSessionMeta,
  AgentSetConfigOptionParams,
  AgentSetModeParams,
  AgentStatus,
  AgentUnarchiveSessionParams,
  AgentUpdateSessionMetaParams,
  ArchivedAgentSession,
  AuthMethod,
  AvailableCommand,
  CloseSessionResponse,
  ContentBlock,
  DeletedAgentSession,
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
} from "./agent.ts";
export { unwrapAgentOutcome } from "./agent.ts";
export type {
  AINotesFeatureConfig,
  AIProviderConfig,
  AIProviderConfigInput,
  AIProviderId,
  AIProviderMeta,
  AIScreenshotTranslateFeatureConfig,
  AISettings,
  AISettingsInput,
  AITestFeature,
  AIVoiceFeatureConfig,
  ScreenshotTargetLanguage,
} from "./ai.ts";
export {
  AI_PROVIDER_DEFAULTS,
  AI_PROVIDER_IDS,
  DASHSCOPE_REGION_URLS,
  SCREENSHOT_TARGET_LANGUAGES,
} from "./ai.ts";

export type {
  CanvasAppState,
  CanvasDocument,
  CanvasElement,
  CanvasEvent,
  CanvasFiles,
  CanvasSaveInput,
  CanvasSummary,
} from "./canvas.ts";
export {
  type ContextBudgetSnapshot,
  type ContextMcpServerItem,
  type ContextRuleItem,
  type ContextSkillItem,
  DEFAULT_CONTEXT_REFERENCE_BUDGET_TOKENS,
  EXTENSIONS_CONTEXT_BUDGET_TOKENS,
  RULES_CONTEXT_BUDGET_TOKENS,
  type RuleSourceKind,
  TOTAL_CONTEXT_BUDGET_TOKENS,
} from "./context-budget.ts";
export type { AppLocale, LocalePreference } from "./locale.ts";
export {
  APP_LOCALES,
  isAppLocale,
  isLocalePreference,
  LOCALE_PREFERENCES,
  resolveAppLocale,
} from "./locale.ts";
export {
  BUILTIN_MCP_IDS,
  type BuiltinMcpId,
  type BuiltinMcpInfo,
  type CliMcpScope,
  type CliMcpServer,
  type ExternalMcpImportResult,
  type ExternalMcpServer,
  type ExternalMcpServerInput,
  type ExternalMcpTransport,
  type McpEvent,
  type McpKeyValue,
  type McpOAuthStatus,
  type McpProbeResult,
  type McpRemoteAuthInput,
  type McpSnapshot,
  type McpToolInfo,
  type ScannedCliAgentInfo,
} from "./mcp.ts";
export type {
  MemoryCreateInput,
  MemoryErrorCode,
  MemoryEvent,
  MemoryItem,
  MemorySettings,
  MemorySource,
  MemoryUpdateInput,
} from "./memory.ts";
export {
  formatPinnedMemoryPrompt,
  inspectPinnedMemoryPrompt,
  MAX_MEMORY_CONTENT_LENGTH,
  MAX_PINNED_CONTEXT_CHARS,
  MAX_PINNED_CONTEXT_TOKENS,
  MAX_PINNED_MEMORIES,
  MEMORY_TAG_CLOSE,
  MEMORY_TAG_OPEN,
  type PinnedMemoryPromptInspection,
  stripInjectedMemoryText,
  wrapInjectedMemoryBlock,
} from "./memory.ts";
export type {
  NoteBlock,
  NoteExportAsset,
  NoteExportFormat,
  NoteOp,
  Page,
  PageBacklink,
  PageSearchHit,
  PagesEvent,
  PageTreeNode,
  TrashedPage,
} from "./notes.ts";
export { ASSET_PREFIX, NOTE_LINK_TYPE } from "./notes.ts";
export type {
  NotesAIEvent,
  NotesAIPort,
  NotesAIProvider,
  NotesAIRequest,
  NotesAISettings,
  NotesAISettingsInput,
} from "./notes-ai.ts";
export type {
  DesktopNotificationClickEvent,
  DesktopNotificationInput,
  DesktopNotificationKind,
  DesktopNotificationResult,
} from "./notifications.ts";
export { isPageIcon } from "./page-icon.ts";
export type {
  ScreenshotCapturePayload,
  ScreenshotOcrBox,
  ScreenshotPermissionStatus,
  ScreenshotSaveResult,
  ScreenshotSettings,
  ScreenshotSettingsInput,
  ScreenshotStartOptions,
  ScreenshotStartResult,
  ScreenshotTranslateBlock,
  ScreenshotTranslateRequest,
  ScreenshotTranslateResult,
} from "./screenshot.ts";
export {
  DEFAULT_SCREENSHOT_SHORTCUT,
  formatShortcutForDisplay,
  isValidScreenshotAccelerator,
} from "./screenshot.ts";
export type {
  SkillCreateInput,
  SkillDetail,
  SkillEntry,
  SkillEvent,
  SkillExtraFile,
  SkillImportInput,
  SkillImportInspectResult,
  SkillPromptInspectionItem,
  SkillsPromptInspection,
  SkillsSnapshot,
} from "./skills.ts";
export {
  buildSkillMarkdown,
  formatSkillIndexLine,
  formatSkillsPrompt,
  inspectSkillsPrompt,
  isValidSkillSlug,
  MAX_SKILLS_AND_MCP_BUDGET_TOKENS,
  MAX_SKILLS_CONTEXT_CHARS,
  normalizeSkillSlug,
  parseSkillMarkdown,
  SKILL_INVOKE_TAG_CLOSE,
  SKILL_INVOKE_TAG_OPEN,
  SKILL_SLUG_RE,
  SKILLS_TAG_CLOSE,
  SKILLS_TAG_OPEN,
  stripInjectedSkillsText,
  wrapInjectedSkillsBlock,
  wrapSkillInvokeBlock,
} from "./skills.ts";
export {
  estimateMcpToolTokens,
  estimateTokenScore,
  estimateTokens,
  type McpToolSchemaLike,
} from "./token-estimate.ts";
export type { UpdatePhase, UpdateState } from "./updater.ts";
export type {
  ActiveUsageTask,
  ProviderQuotaSnapshot,
  QuotaBucket,
  QuotaGroup,
  QuotaProviderId,
  QuotaSnapshot,
  QuotaWindow,
  UsageDailyPoint,
  UsageEvent,
  UsageFilter,
  UsageLogsQuery,
  UsageModelStats,
  UsagePresetStats,
  UsagePriceItem,
  UsageRange,
  UsageSettings,
  UsageSettingsInput,
  UsageSummary,
  UsageTurnLog,
} from "./usage.ts";
export type {
  VoiceAsrProtocol,
  VoiceSettings,
  VoiceSettingsInput,
  VoiceStreamEvent,
} from "./voice.ts";
export { VOICE_BUILTIN_MODELS } from "./voice.ts";
export type {
  CloudflaredProbeResult,
  PairedRemoteDeviceView,
  RemoteApnsEnvironment,
  RemoteApnsMode,
  RemoteApnsSettings,
  RemoteApnsSettingsInput,
  RemoteControlEvent,
  RemoteControlSettings,
  RemoteControlSettingsInput,
  RemoteControlSnapshot,
  RemotePairingTicketView,
  RemoteTestPushResult,
  RemoteTunnelMode,
  RemoteTunnelState,
};

/**
 * 预加载脚本挂在 `window.sololab` 上的接口。界面只能通过它用本机能力，碰不到 Node。
 *
 * 只放类型，主进程、预加载脚本和界面（apps/web）共用这一份。
 * 加新接口时，三处要一起改：这里的类型、preload/index.ts、main 里对应的 ipcMain.handle。
 */

export type AttachmentKind = "folder" | "file" | "image";

export type ThemeSource = "system" | "light" | "dark";

/** 终端推给界面的事件。output 是 shell 输出的文字，closed 是 shell 退出了。 */
export type TerminalEvent =
  | { type: "output"; data: string }
  | { type: "closed"; code: number | null };

/** 内置浏览器里页面的一条报错：控制台的 error、没接住的异常，或者页面加载失败。 */
export type ConsoleError = {
  message: string;
  /** 出错的源文件地址。加载失败时没有。 */
  source?: string;
  line?: number;
  /** 出错时页面的地址。 */
  pageUrl: string;
  /** 时间戳（毫秒）。 */
  at: number;
};

/** 内置浏览器里捕获到的网络请求报错（HTTP 4xx/5xx 或网络失败，已过滤主动取消与 favicon 404 噪音）。 */
export type NetworkError = {
  method: string;
  url: string;
  resourceType: string;
  status?: number;
  errorText?: string;
  durationMs: number;
  pageUrl: string;
  at: number;
};

export type BrowserColorScheme = "auto" | "light" | "dark";
export type BrowserReducedMotion = "auto" | "reduce" | "no-preference";

export type BrowserEmulationInput = {
  /** 传 null 表示恢复自适应视口（responsive）。 */
  width?: number | null;
  height?: number | null;
  /** 当前容器等比缩放系数（0.15 ~ 1）。 */
  fitScale?: number;
  /** 是否开启触屏与移动端 UA 模拟。 */
  mobile?: boolean;
  /** 独立模拟网页 prefers-color-scheme，不改 SoloLab 自身主题。 */
  colorScheme?: BrowserColorScheme;
  /** 独立模拟网页 prefers-reduced-motion。 */
  reducedMotion?: BrowserReducedMotion;
};

export type BrowserEmulationState = {
  mode: "responsive" | "emulated";
  width: number | null;
  height: number | null;
  scale: number;
  mobile: boolean;
  colorScheme: BrowserColorScheme;
  reducedMotion: BrowserReducedMotion;
};

/** 内置浏览器里被点选出的单个页面元素上下文（含关键样式、开发态框架组件/源码线索与局部截图）。 */
export type BrowserPickedElement = {
  pageUrl: string;
  pageTitle?: string;
  tag: string;
  id?: string;
  classes: string[];
  selector: string;
  role?: string;
  ariaLabel?: string;
  text?: string;
  htmlPreview: string;
  rect: BrowserRect;
  styles: Record<string, string>;
  componentName?: string;
  sourceFile?: string;
  sourceLine?: number;
  screenshotPath?: string;
};

/** 内置浏览器一键截图保存到本机临时图片附件后的返回结果。 */
export type BrowserChatCaptureResult = {
  path: string;
  pageUrl: string;
  pageTitle?: string;
  width: number;
  height: number;
  viewportWidth?: number | null;
  viewportHeight?: number | null;
};

/** 内置浏览器推给界面的事件。 */
export type BrowserEvent =
  | {
      type: "load";
      url: string;
      loading: boolean;
      canGoBack?: boolean;
      canGoForward?: boolean;
    }
  /** 主框架加载失败（例如本地服务尚未就绪或连接被断开），界面据此展示失败提示与重试按钮。 */
  | { type: "loadFailed"; url: string; code: number; description: string; message: string }
  | { type: "title"; title: string }
  /** 网页要开新窗口（target=_blank、window.open），交给界面开成新标签。 */
  | { type: "newTab"; url: string }
  | { type: "consoleError"; error: ConsoleError }
  | { type: "networkError"; error: NetworkError }
  /** 页面跳走了（不是页内跳转），之前的报错清空。 */
  | { type: "consoleCleared" }
  /** 页面缩放比例变化（0.25 ~ 3）。 */
  | { type: "zoom"; factor: number }
  /** 标签页视口或媒体模拟状态变化。 */
  | { type: "emulation"; state: BrowserEmulationState }
  /** 用户通过页面右键菜单选择了「将此元素发给 AI」。 */
  | { type: "elementPicked"; element: BrowserPickedElement };

/** 主进程（如 MCP）要求界面打开、切换或关闭内置浏览器标签的控制事件。 */
export type BrowserControlEvent =
  | { type: "openTab"; tabId: string; url: string; activate: boolean }
  | { type: "focusTab"; tabId: string; url: string }
  | { type: "closeTab"; tabId: string };

/** 浏览器视图在窗口里的位置和大小，单位是 CSS 像素。 */
export type BrowserRect = { x: number; y: number; width: number; height: number };

/** 本地目录里的单个条目。 */
export type FileDirectoryEntry = {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
};

/** 读取本地文件的结果（base64 编码 + 原始字节数）。 */
export type FileReadResult = {
  dataBase64: string;
  bytes: number;
};

/** 本地文件监听推送事件，changedPaths 为发生变动的绝对路径列表。 */
export type FileWatchEvent = {
  watchId: string;
  changedPaths: string[];
};

/** 模糊文件搜索命中条目，path 为相对项目根目录的路径。 */
export type FileSearchHit = {
  path: string;
  fileName: string;
};

/** 只读 Git 子命令执行结果。 */
export type GitExecResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

/** 单个本地 Git 分支信息。 */
export type GitBranchEntry = {
  name: string;
  current: boolean;
  /** 分支已在别的 worktree 打开，当前工作区切过去会冲突。 */
  checkedOutElsewhere?: boolean;
  upstream?: string;
  /** 最近一次提交的时间戳（秒）。 */
  committerDate?: number;
};

/** 单个远端 Git 分支信息。 */
export type GitRemoteBranchEntry = {
  /** 去掉 refs/remotes/ 后的引用名，比如 origin/main。 */
  ref: string;
  /** 切到本地跟踪时对应的短分支名，比如 main。 */
  name: string;
  /** 最近一次提交的时间戳（秒）。 */
  committerDate?: number;
};

/** 项目目录当前的 Git 分支概况。 */
export type GitBranchesInfo = {
  isGitRepo: boolean;
  /** 当前所在分支名；游离 HEAD 时为 null。 */
  current: string | null;
  detached: boolean;
  /** 游离 HEAD 时当前指向的短提交号。 */
  detachedCommit?: string;
  /** 刚 git init 还没有任何提交的仓库。 */
  unborn: boolean;
  branches: GitBranchEntry[];
  remoteBranches: GitRemoteBranchEntry[];
};

/** 切换分支的参数：切本地分支，或按远端分支建本地跟踪分支。 */
export type GitSwitchBranchInput =
  | { kind?: "local"; name: string }
  | { kind: "remote"; ref: string };

/** 新建分支的参数。 */
export type GitCreateBranchInput = {
  name: string;
  /** 基于哪个已有本地分支名、完整引用（refs/...）或提交哈希创建；不填就从当前位置拉。 */
  startPoint?: string;
  /** 创建后是否立即切换到新分支；默认 true。 */
  checkout?: boolean;
};

/** 切换或新建分支后的结果。 */
export type GitBranchActionResult = {
  branch: string;
};

/** 一条储藏记录（git stash）。 */
export type GitStashEntry = {
  index: number;
  ref: string;
  sha: string;
  message: string;
  timestamp: number;
};

/** 当前仓库正在进行的多步操作状态。 */
export type GitOperationState = "merge" | "rebase" | "cherry-pick" | "revert";

/** 单个 Git 引用（本地分支、远端分支或标签）。 */
export type GitRefEntry = {
  /** 完整引用名，比如 refs/heads/main、refs/remotes/origin/main、refs/tags/v2.1.0。 */
  fullRef: string;
  /** 展示名，比如 main、origin/main、v2.1.0。 */
  name: string;
  kind: "local" | "remote" | "tag";
  /** 远端分支所属的 remote 名称，比如 origin。 */
  remote?: string;
  /** 远端分支去掉 remote 前缀后的短名，比如 main。 */
  shortName?: string;
  /** 指向的目标提交 SHA（tag 会剥壳到真实 commit SHA）。 */
  sha: string;
  current?: boolean;
  upstream?: string;
  /** 相对上游分支领先的提交数。 */
  ahead?: number;
  /** 相对上游分支落后的提交数。 */
  behind?: number;
  /** 上游跟踪分支已在远端被删除（gone）。 */
  upstreamGone?: boolean;
  /** 分支已在其他 worktree 中检出。 */
  checkedOutElsewhere?: boolean;
  /** 创建或最近提交时间戳（秒）。 */
  date?: number;
};

/** Git 仓库总览：HEAD 状态、全部分支/标签、储藏与工作区状态。 */
export type GitRepoOverview = {
  isGitRepo: boolean;
  unborn: boolean;
  detached: boolean;
  currentBranch: string | null;
  headSha: string | null;
  headShort?: string;
  localBranches: GitRefEntry[];
  remoteBranches: GitRefEntry[];
  tags: GitRefEntry[];
  uncommittedCount: number;
  /** 已配置的远端名称列表（按最长前缀优先排序）。 */
  remotes?: string[];
  /** 当前储藏列表（仅仓库有效时返回）。 */
  stashes?: GitStashEntry[];
  /** 正在进行中的合并/变基/拣选/撤销操作。 */
  operationState?: GitOperationState;
  /** 工作区尚未解决的冲突文件数。 */
  conflictCount?: number;
};

/** 提交记录树中的单条提交节点。 */
export type GitLogCommit = {
  sha: string;
  shortSha: string;
  parents: string[];
  subject: string;
  authorName: string;
  authorEmail: string;
  /** 提交时间戳（秒）。 */
  timestamp: number;
};

/** 查询提交记录树的筛选与分页参数。 */
export type GitLogQuery = {
  /** 为空或 "all" 时看全部分支；传 "HEAD" 或完整/短引用名则只看对应历史。 */
  ref?: string;
  search?: string;
  limit?: number;
  skip?: number;
};

/** 提交记录树分页结果。 */
export type GitLogResult = {
  commits: GitLogCommit[];
  hasMore: boolean;
};

/** 改动文件状态字母：A 新增、M 修改、D 删除、R 重命名、C 复制、T 类型变更、U 未跟踪。 */
export type GitChangedFileStatus = "A" | "M" | "D" | "R" | "C" | "T" | "U";

/** 单次提交或未提交工作区中的一条改动文件记录。 */
export type GitChangedFile = {
  path: string;
  oldPath?: string;
  status: GitChangedFileStatus;
  additions: number;
  deletions: number;
  binary: boolean;
  /** git status --porcelain 的暂存区状态字母。 */
  indexStatus?: string;
  /** git status --porcelain 的工作区状态字母。 */
  worktreeStatus?: string;
  /** 是否包含已暂存的改动。 */
  staged?: boolean;
  /** 是否包含未暂存的改动（含未跟踪和冲突文件）。 */
  unstaged?: boolean;
  /** 是否处于合并冲突状态。 */
  conflicted?: boolean;
  stagedAdditions?: number;
  stagedDeletions?: number;
  unstagedAdditions?: number;
  unstagedDeletions?: number;
};

/** 某次提交的完整元信息、所属分支与改动文件清单。 */
export type GitCommitDetail = {
  sha: string;
  shortSha: string;
  parents: string[];
  subject: string;
  body: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  branches: string[];
  files: GitChangedFile[];
};

/** 请求单个文件 diff 时的目标定位。 */
export type GitFileDiffTarget =
  | {
      kind: "commit";
      sha: string;
      path: string;
      oldPath?: string;
      ignoreWhitespace?: boolean;
    }
  | {
      kind: "uncommitted";
      path: string;
      oldPath?: string;
      status?: GitChangedFileStatus;
      ignoreWhitespace?: boolean;
      /** 仅在未提交文件查看时区分总 diff、已暂存 diff 与未暂存 diff。 */
      scope?: "all" | "staged" | "unstaged";
    };

/** 单个文件的 diff 返回内容。 */
export type GitFileDiffResult = {
  path: string;
  oldPath?: string;
  patch: string;
  rawKind?: "add" | "delete";
  binary: boolean;
  tooLarge?: boolean;
};

/** Git 写操作统一返回的结果摘要。 */
export type GitActionMessageResult = {
  message: string;
  conflicts?: boolean;
  sha?: string;
  branch?: string;
  path?: string;
};

/** 创建独立 Git 工作树（Worktree）的参数。 */
export type GitCreateWorktreeInput = {
  /** 新工作树目标目录的绝对路径（不能已存在）。 */
  path: string;
  /** 分支名：createBranch 为 true 时新建该分支，为 false 时检出已有本地分支。 */
  branch: string;
  /** 是否同时新建分支（-b），默认 true。 */
  createBranch?: boolean;
  /** 新建分支时的起始引用/提交（可选，默认 HEAD）。 */
  startPoint?: string;
};

/** 拉取远端引用（Fetch）的参数。 */
export type GitFetchInput = {
  remote?: string;
  prune?: boolean;
};

/** 拉取并更新当前分支（Pull）的参数。 */
export type GitPullInput = {
  mode?: "merge" | "rebase" | "ff-only";
  remote?: string;
  branch?: string;
};

/** 推送分支或标签到远端（Push）的参数。 */
export type GitPushInput = {
  remote?: string;
  branch?: string;
  setUpstream?: boolean;
  forceWithLease?: boolean;
  tags?: boolean;
};

/** 更新指定本地分支的参数（当前分支走 pull，非当前分支做无检出快进更新）。 */
export type GitUpdateBranchInput = {
  name: string;
  mode?: "merge" | "rebase" | "ff-only";
};

/** 删除本地或远端分支的参数。 */
export type GitDeleteBranchInput = {
  kind: "local" | "remote";
  name: string;
  force?: boolean;
  deleteRemote?: boolean;
  remote?: string;
};

/** 重命名本地分支的参数。 */
export type GitRenameBranchInput = {
  oldName: string;
  newName: string;
};

/** 合并指定引用到当前分支的参数。 */
export type GitMergeInput = {
  ref: string;
  noFf?: boolean;
};

/** 将当前分支变基到目标引用的参数。 */
export type GitRebaseInput = {
  onto: string;
};

/** 继续、跳过或中止正在进行的合并/变基/拣选/撤销。 */
export type GitOperationContinueInput = {
  action: "continue" | "abort" | "skip";
};

/** 暂存工作区改动参数。 */
export type GitStageInput = {
  paths?: string[];
  all?: boolean;
};

/** 取消暂存参数。 */
export type GitUnstageInput = {
  paths?: string[];
  all?: boolean;
};

/** 丢弃工作区改动参数。 */
export type GitDiscardInput = {
  paths?: string[];
  all?: boolean;
  includeUntracked?: boolean;
};

/** 提交暂存区（或全部改动）参数。 */
export type GitCommitInput = {
  message: string;
  amend?: boolean;
  stageAll?: boolean;
  push?: boolean;
};

/** 针对单个提交节点的操作参数。 */
export type GitCommitActionInput =
  | { action: "checkout"; sha: string }
  | { action: "cherry-pick"; sha: string }
  | { action: "revert"; sha: string }
  | { action: "reset"; sha: string; mode: "soft" | "mixed" | "hard" };

/** 标签创建、推送或删除参数。 */
export type GitTagActionInput =
  | { action: "create"; name: string; target?: string; message?: string; push?: boolean }
  | { action: "delete"; name: string; deleteRemote?: boolean; remote?: string }
  | { action: "push"; name: string; remote?: string };

/** 储藏（Stash）保存、应用、弹出、建分支或删除参数。 */
export type GitStashActionInput =
  | { action: "save"; message?: string; includeUntracked?: boolean }
  | { action: "apply" | "pop" | "drop"; ref: string }
  | { action: "branch"; ref: string; branchName: string };

export interface DesktopApi {
  /** 统一 AI 模型配置（笔记 AI、语音输入、截屏翻译共用）。 */
  ai: {
    settings(): Promise<AISettings>;
    saveSettings(input: AISettingsInput): Promise<AISettings>;
    clearProviderKey(provider: AIProviderId): Promise<AISettings>;
    testConnection(feature: AITestFeature): Promise<void>;
  };
  /** 屏幕截图、标注与图内文字原位翻译。 */
  screenshot: {
    settings(): Promise<ScreenshotSettings>;
    saveSettings(input: ScreenshotSettingsInput): Promise<ScreenshotSettings>;
    permissionStatus(): Promise<ScreenshotPermissionStatus>;
    openPermissionSettings(): Promise<void>;
    start(options?: ScreenshotStartOptions): Promise<ScreenshotStartResult>;
    getSession(captureId: string, displayId: string): Promise<ScreenshotCapturePayload>;
    ready(captureId: string, displayId: string): Promise<void>;
    claimDisplay(captureId: string, displayId: string): Promise<void>;
    copyAndClose(captureId: string, pngBytes: Uint8Array): Promise<void>;
    saveImage(captureId: string, pngBytes: Uint8Array): Promise<ScreenshotSaveResult>;
    cancel(captureId?: string): Promise<void>;
    translate(
      captureId: string,
      request: ScreenshotTranslateRequest,
    ): Promise<ScreenshotTranslateResult>;
    cancelTranslate(captureId: string): Promise<void>;
    openSettings(captureId?: string, path?: string): Promise<void>;
    onSettingsChanged(listener: (settings: ScreenshotSettings) => void): () => void;
  };
  /** 标准 ACP 编码 Agent 引擎（默认本机 agy acp）。 */
  agent: AgentApi;
  notesAI: NotesAIPort & {
    settings(): Promise<NotesAISettings>;
    saveSettings(input: NotesAISettingsInput): Promise<NotesAISettings>;
    testConnection(): Promise<void>;
  };
  terminal: {
    /** 开一个终端。事件通过 onEvent 推回来，shell 退出或 stop 以后不再推。 */
    start(
      id: string,
      cwd: string,
      cols: number,
      rows: number,
      onEvent: (event: TerminalEvent) => void,
    ): Promise<void>;
    /** 往终端写。键盘输入是文字，粘贴二进制时是字节。 */
    write(id: string, data: string | Uint8Array): Promise<void>;
    resize(id: string, cols: number, rows: number): Promise<void>;
    stop(id: string): Promise<void>;
  };
  browser: {
    open(
      id: string,
      url: string,
      rect: BrowserRect,
      onEvent: (event: BrowserEvent) => void,
    ): Promise<void>;
    setBounds(id: string, rect: BrowserRect): Promise<void>;
    setVisible(id: string, visible: boolean): Promise<void>;
    /** 截取当前标签页画面（JPEG data URL），浮层遮挡时用作定格底图，避免隐藏原生视图后露白。 */
    captureSnapshot(id: string): Promise<string | null>;
    navigate(id: string, url: string): Promise<void>;
    /** 后退（-1）、前进（1）。 */
    go(id: string, delta: -1 | 1): Promise<void>;
    reload(id: string, ignoreCache?: boolean): Promise<void>;
    stop(id: string): Promise<void>;
    setZoom(id: string, factor: number): Promise<number>;
    setEmulation(id: string, input: BrowserEmulationInput): Promise<BrowserEmulationState>;
    toggleDevTools(id: string): Promise<boolean>;
    pickElement(id: string): Promise<BrowserPickedElement | null>;
    cancelPickElement(id: string): Promise<void>;
    captureForChat(id: string): Promise<BrowserChatCaptureResult>;
    close(id: string): Promise<void>;
    /** 清掉内置浏览器的 cookie、缓存和网站数据；传 origin 时仅清理指定站点。 */
    clearData(origin?: string): Promise<void>;
    /** 本机这个端口有没有服务在听。 */
    portOpen(port: number): Promise<boolean>;
    /** 用 Chrome 打开，没装就用系统默认浏览器。 */
    openInChrome(url: string): Promise<void>;
    /** 接收主进程（如 MCP）发来的标签页控制指令。 */
    onControl(listener: (event: BrowserControlEvent) => void): () => void;
  };
  files: {
    /** 本机装了的「打开方式」应用。 */
    openWithApps(): Promise<string[]>;
    /** 用指定应用打开，app 为 null 时用系统默认的。 */
    openWith(path: string, app: string | null): Promise<void>;
    /** 在 Finder 里选中。 */
    reveal(path: string): Promise<void>;
    /** 列出目录内的一层文件和子目录。 */
    readDirectory(path: string): Promise<FileDirectoryEntry[]>;
    /** 读取本地文件（base64，最大 10 MB）。 */
    readFile(path: string): Promise<FileReadResult>;
    /** 写入本地文件（base64，最大 10 MB）。 */
    writeFile(path: string, dataBase64: string, options?: { mkdirp?: boolean }): Promise<void>;
    /** 递归创建目录。 */
    createDirectory(path: string): Promise<void>;
    /** 监听目录变动。 */
    watch(watchId: string, path: string): Promise<void>;
    /** 停止监听。 */
    unwatch(watchId: string): Promise<void>;
    /** 订阅文件变动事件。 */
    onChanged(listener: (event: FileWatchEvent) => void): () => void;
    /** 在项目目录下按文件名模糊搜索（自动忽略 .git / .gitignore）。 */
    searchFiles(root: string, query: string): Promise<FileSearchHit[]>;
    /** 执行受白名单限制的只读 Git 子命令。 */
    gitExec(cwd: string, args: string[]): Promise<GitExecResult>;
    /** 列出当前项目的本地与远端 Git 分支。 */
    gitListBranches(cwd: string): Promise<GitBranchesInfo>;
    /** 切换到指定本地分支或远端分支（自动建立本地跟踪分支）。 */
    gitSwitchBranch(cwd: string, input: GitSwitchBranchInput): Promise<GitBranchActionResult>;
    /** 新建本地分支并立即切换过去。 */
    gitCreateBranch(cwd: string, input: GitCreateBranchInput): Promise<GitBranchActionResult>;
    /** 获取仓库分支、标签、HEAD 与未提交计数总览。 */
    gitOverview(cwd: string): Promise<GitRepoOverview>;
    /** 读取带父子关系的提交记录列表，支持分支筛选、搜索与分页。 */
    gitLog(cwd: string, query?: GitLogQuery): Promise<GitLogResult>;
    /** 读取单次提交的完整说明、所属分支与改动文件列表。 */
    gitCommitDetail(cwd: string, sha: string): Promise<GitCommitDetail>;
    /** 列出当前工作区未提交的改动文件。 */
    gitUncommittedFiles(cwd: string): Promise<GitChangedFile[]>;
    /** 读取单个文件在某次提交或工作区中的 diff 改动。 */
    gitFileDiff(cwd: string, target: GitFileDiffTarget): Promise<GitFileDiffResult>;
    /** 从远端获取最新引用（Fetch）。 */
    gitFetch(cwd: string, input?: GitFetchInput): Promise<GitActionMessageResult>;
    /** 从上游拉取并更新当前分支（Pull）。 */
    gitPull(cwd: string, input?: GitPullInput): Promise<GitActionMessageResult>;
    /** 推送当前或指定分支/标签到远端（Push）。 */
    gitPush(cwd: string, input?: GitPushInput): Promise<GitActionMessageResult>;
    /** 更新本地分支（当前分支走 pull，非当前分支做快进同步）。 */
    gitUpdateBranch(cwd: string, input: GitUpdateBranchInput): Promise<GitActionMessageResult>;
    /** 删除本地分支（可选强删与同步删远端）或远端分支。 */
    gitDeleteBranch(cwd: string, input: GitDeleteBranchInput): Promise<GitActionMessageResult>;
    /** 重命名本地分支。 */
    gitRenameBranch(cwd: string, input: GitRenameBranchInput): Promise<GitActionMessageResult>;
    /** 合并指定分支或提交到当前分支。 */
    gitMerge(cwd: string, input: GitMergeInput): Promise<GitActionMessageResult>;
    /** 将当前分支变基到目标分支或引用。 */
    gitRebase(cwd: string, input: GitRebaseInput): Promise<GitActionMessageResult>;
    /** 继续、跳过或中止进行中的合并/变基/拣选/撤销操作。 */
    gitOperation(cwd: string, input: GitOperationContinueInput): Promise<GitActionMessageResult>;
    /** 暂存工作区指定文件或全部改动。 */
    gitStage(cwd: string, input: GitStageInput): Promise<GitActionMessageResult>;
    /** 取消暂存指定文件或全部改动。 */
    gitUnstage(cwd: string, input: GitUnstageInput): Promise<GitActionMessageResult>;
    /** 丢弃工作区指定文件或全部未暂存改动。 */
    gitDiscard(cwd: string, input: GitDiscardInput): Promise<GitActionMessageResult>;
    /** 创建提交（支持 amend、自动全部暂存与顺带推送）。 */
    gitCommit(cwd: string, input: GitCommitInput): Promise<GitActionMessageResult>;
    /** 对指定提交执行检出、拣选、撤销或重置操作。 */
    gitCommitAction(cwd: string, input: GitCommitActionInput): Promise<GitActionMessageResult>;
    /** 创建、推送或删除标签。 */
    gitTagAction(cwd: string, input: GitTagActionInput): Promise<GitActionMessageResult>;
    /** 保存、应用、弹出、转分支或删除储藏（Stash）。 */
    gitStashAction(cwd: string, input: GitStashActionInput): Promise<GitActionMessageResult>;
    /** 在独立目录创建并检出新的 Git 工作树（Worktree）。 */
    gitCreateWorktree(cwd: string, input: GitCreateWorktreeInput): Promise<GitActionMessageResult>;
  };
  /** 笔记的页面。一律按页面的 id 找，见 shared/notes.ts。 */
  pages: {
    tree(): Promise<PageTreeNode[]>;
    read(id: string): Promise<Page>;
    /** 新建一页，放在那一层的最后。parentId 不给就建在最外层。 */
    create(input: { parentId?: string | null; title?: string }): Promise<Page>;
    save(id: string, blocks: NoteBlock[]): Promise<Page>;
    /** 改标题。什么字都行，空的也行。 */
    rename(id: string, title: string): Promise<Page>;
    setIcon(id: string, icon: string | null): Promise<Page>;
    /** 挪到另一页下面（null 是最外层），排在那一层的第 index 个；不给就排最后。 */
    move(id: string, parentId: string | null, index?: number): Promise<void>;
    /** 放进废纸篓，连它下面的页面一起。 */
    remove(id: string): Promise<void>;
    /** 废纸篓里有什么，刚删的在前面。 */
    trash(): Promise<TrashedPage[]>;
    /** 从废纸篓里放回来，连跟着它一起删的子页面。 */
    restore(id: string): Promise<Page>;
    /** 把废纸篓里的一页彻底删掉，连它下面的页面和附件。回不来。 */
    purge(id: string): Promise<void>;
    search(query: string): Promise<PageSearchHit[]>;
    /** 哪些页面链到了这一页。 */
    backlinks(id: string): Promise<PageBacklink[]>;
    /** 把图片等附件存到这一页名下，返回实际用的文件名。 */
    saveAsset(id: string, fileName: string, bytes: Uint8Array): Promise<string>;
    readAsset(id: string, fileName: string): Promise<Uint8Array>;
    readExportImage(url: string): Promise<{ bytes: Uint8Array; type: string }>;
    /** 内容由编辑器快照生成；系统对话框决定保存位置。取消返回 null。PDF 的 content 是 HTML。 */
    exportFile(
      title: string,
      format: NoteExportFormat,
      content: string | Uint8Array,
      assets?: NoteExportAsset[],
    ): Promise<string | null>;
    onEvent(listener: (event: PagesEvent) => void): () => void;
  };
  /** 全局个人记忆（SQLite + 本机 sololab_memory MCP）。 */
  memories: {
    list(): Promise<MemoryItem[]>;
    search(query: string): Promise<MemoryItem[]>;
    create(input: MemoryCreateInput): Promise<MemoryItem>;
    update(id: string, input: MemoryUpdateInput): Promise<MemoryItem>;
    remove(id: string): Promise<void>;
    clear(): Promise<number>;
    settings(): Promise<MemorySettings>;
    saveSettings(input: Partial<MemorySettings>): Promise<MemorySettings>;
    onEvent(listener: (event: MemoryEvent) => void): () => void;
  };
  /** 内置 Excalidraw 画布（SQLite + 本机 sololab_canvas MCP）。 */
  canvas: {
    list(): Promise<CanvasSummary[]>;
    read(id: string): Promise<CanvasDocument | null>;
    create(title?: string): Promise<CanvasDocument>;
    save(id: string, input: CanvasSaveInput): Promise<CanvasSummary>;
    rename(id: string, title: string): Promise<CanvasSummary>;
    remove(id: string): Promise<void>;
    onEvent(listener: (event: CanvasEvent) => void): () => void;
  };
  /** 用量统计与 Antigravity 配额监控。 */
  usage: {
    getQuota(): Promise<QuotaSnapshot>;
    refreshQuota(): Promise<QuotaSnapshot>;
    summary(range: UsageRange, filter?: UsageFilter): Promise<UsageSummary>;
    logs(query?: UsageLogsQuery): Promise<UsageTurnLog[]>;
    pricing(): Promise<UsagePriceItem[]>;
    settings(): Promise<UsageSettings>;
    saveSettings(input: UsageSettingsInput): Promise<UsageSettings>;
    /** 从菜单栏 Popover 唤起主窗口并跳转到「设置 → 用量」。 */
    openDetails(): Promise<void>;
    resizeTray(height: number): Promise<void>;
    onEvent(listener: (event: UsageEvent) => void): () => void;
  };
  /** 语音输入（内置阿里云百炼纯声学流式 ASR + 轻量模型去口水词）。 */
  voice: {
    settings(): Promise<VoiceSettings>;
    saveSettings(input: VoiceSettingsInput): Promise<VoiceSettings>;
    testConnection(): Promise<void>;
    requestMicrophonePermission(): Promise<boolean>;
    startStream(id: string, listener: (event: VoiceStreamEvent) => void): Promise<void>;
    pushStreamAudio(id: string, pcm16: Uint8Array): Promise<void>;
    finishStream(id: string): Promise<void>;
    cancelStream(id: string): Promise<void>;
  };
  app: {
    /** 打开系统表情面板，字符会插入界面当前聚焦的输入框。 */
    showEmojiPanel(): Promise<void>;
    /** 用系统浏览器打开链接，只接受 http 和 https。 */
    openExternal(url: string): Promise<void>;
    /** 让窗口外观（红绿灯等）跟界面的深浅色一致。 */
    setTheme(theme: ThemeSource): Promise<void>;
    /** 同步界面语言偏好，刷新原生顶部菜单栏、托盘提示与系统对话框语言。 */
    setLocale(locale: LocalePreference): Promise<void>;
    /** 主进程请求主窗口跳转到指定站内路径（例如菜单栏点击打开用量详情）。 */
    onNavigate(listener: (path: string) => void): () => void;
  };
  /** macOS 原生桌面通知（主进程托管，点击可唤回窗口并跳回对应对话）。 */
  notifications: {
    show(input: DesktopNotificationInput): Promise<DesktopNotificationResult>;
    dismiss(target: { tag?: string; sessionId?: string }): Promise<void>;
    openSettings(): Promise<void>;
    onClick(listener: (event: DesktopNotificationClickEvent) => void): () => void;
  };
  /** 应用内自动更新（基于 GitHub Releases + electron-updater）。 */
  updater: {
    state(): Promise<UpdateState>;
    check(): Promise<UpdateState>;
    quitAndInstall(): Promise<void>;
    onEvent(listener: (state: UpdateState) => void): () => void;
  };
  /** 插件与 MCP 管理（暴露 4 个内置 MCP 给其他应用、连接外部 MCP 工具，以及只读发现已启用 CLI Agent 的 MCP）。 */
  mcp: {
    snapshot(projectPath?: string): Promise<McpSnapshot>;
    setBuiltinEnabled(id: BuiltinMcpId, enabled: boolean): Promise<McpSnapshot>;
    restartBuiltin(id: BuiltinMcpId): Promise<McpSnapshot>;
    probeBuiltin(id: BuiltinMcpId): Promise<McpProbeResult>;
    addExternal(input: ExternalMcpServerInput): Promise<ExternalMcpServer>;
    updateExternal(id: string, input: ExternalMcpServerInput): Promise<ExternalMcpServer>;
    setExternalEnabled(id: string, enabled: boolean): Promise<ExternalMcpServer>;
    removeExternal(id: string): Promise<void>;
    importExternals(inputs: ExternalMcpServerInput[]): Promise<ExternalMcpImportResult>;
    probeExternal(id: string): Promise<McpProbeResult>;
    probeCli(id: string, projectPath?: string): Promise<McpProbeResult>;
    probeInput(input: ExternalMcpServerInput): Promise<McpProbeResult>;
    authorizeRemote(input: McpRemoteAuthInput): Promise<McpProbeResult>;
    cancelAuthorize(url?: string): Promise<void>;
    revokeRemoteAuth(url: string): Promise<void>;
    onEvent(listener: (event: McpEvent) => void): () => void;
  };
  /** 全局 `~/.agents/skills/` Skill 扫描、启停、新建、导入与删除。 */
  skills: {
    snapshot(): Promise<SkillsSnapshot>;
    read(id: string): Promise<SkillDetail>;
    setEnabled(id: string, enabled: boolean): Promise<SkillsSnapshot>;
    create(input: SkillCreateInput): Promise<SkillEntry>;
    pickImportSource(): Promise<string | null>;
    inspectImportSource(sourcePath: string): Promise<SkillImportInspectResult>;
    importSkill(input: SkillImportInput): Promise<SkillEntry>;
    remove(id: string): Promise<void>;
    onEvent(listener: (event: SkillEvent) => void): () => void;
  };
  /** 汇总当前规则、常驻记忆、Skills 索引与 MCP 工具的上下文 Token 估算快照。 */
  contextBudget: {
    snapshot(projectPath?: string): Promise<ContextBudgetSnapshot>;
  };
  /** 远程操控（127.0.0.1 本地网关 + cloudflared 出站隧道 + 防自动休眠 + 扫码配对设备管理）。 */
  remote: {
    snapshot(): Promise<RemoteControlSnapshot>;
    probeCloudflared(): Promise<RemoteControlSnapshot>;
    saveSettings(input: RemoteControlSettingsInput): Promise<RemoteControlSnapshot>;
    createPairingTicket(): Promise<RemotePairingTicketView>;
    revokeDevice(deviceId: string): Promise<RemoteControlSnapshot>;
    testPush(): Promise<RemoteTestPushResult>;
    onEvent(listener: (event: RemoteControlEvent) => void): () => void;
  };
}

/** IPC 频道名。只在主进程和预加载脚本里用。 */
export const channels = {
  agentConnect: "agent:connect",
  agentStatus: "agent:status",
  agentRestart: "agent:restart",
  agentStderr: "agent:stderr",
  agentListSessions: "agent:list-sessions",
  agentNewSession: "agent:new-session",
  agentLoadSession: "agent:load-session",
  agentForkSession: "agent:fork-session",
  agentCloseSession: "agent:close-session",
  agentListArchivedSessions: "agent:list-archived-sessions",
  agentArchiveSession: "agent:archive-session",
  agentUnarchiveSession: "agent:unarchive-session",
  agentDeleteSession: "agent:delete-session",
  agentListDeletedSessions: "agent:list-deleted-sessions",
  agentPurgeDeletedSessions: "agent:purge-deleted-sessions",
  agentPrompt: "agent:prompt",
  agentCancel: "agent:cancel",
  agentSetConfigOption: "agent:set-config-option",
  agentSetMode: "agent:set-mode",
  agentRespondPermission: "agent:respond-permission",
  agentEvents: "agent:events",
  agentListProjects: "agent:list-projects",
  agentAddProject: "agent:add-project",
  agentRemoveProject: "agent:remove-project",
  agentDeleteProject: "agent:delete-project",
  agentPinProject: "agent:pin-project",
  agentReorderProjects: "agent:reorder-projects",
  agentListSessionMeta: "agent:list-session-meta",
  agentUpdateSessionMeta: "agent:update-session-meta",
  agentProjectGitMeta: "agent:project-git-meta",
  agentPickProject: "agent:pick-project",
  agentPickFolder: "agent:pick-folder",
  agentPickAttachments: "agent:pick-attachments",
  agentDroppedAttachments: "agent:dropped-attachments",
  agentPastedAttachments: "agent:pasted-attachments",
  agentPasteClipboardImages: "agent:paste-clipboard-images",
  agentGetConfig: "agent:get-config",
  agentSaveConfig: "agent:save-config",
  agentProbe: "agent:probe",
  aiSettings: "ai:settings",
  aiSaveSettings: "ai:save-settings",
  aiClearProviderKey: "ai:clear-provider-key",
  aiTest: "ai:test",
  screenshotSettings: "screenshot:settings",
  screenshotSaveSettings: "screenshot:save-settings",
  screenshotPermissionStatus: "screenshot:permission-status",
  screenshotOpenPermissionSettings: "screenshot:open-permission-settings",
  screenshotStart: "screenshot:start",
  screenshotGetSession: "screenshot:get-session",
  screenshotReady: "screenshot:ready",
  screenshotClaimDisplay: "screenshot:claim-display",
  screenshotCopyAndClose: "screenshot:copy-and-close",
  screenshotSaveImage: "screenshot:save-image",
  screenshotCancel: "screenshot:cancel",
  screenshotTranslate: "screenshot:translate",
  screenshotCancelTranslate: "screenshot:cancel-translate",
  screenshotOpenSettings: "screenshot:open-settings",
  screenshotSettingsChanged: "screenshot:settings-changed",
  notesAISettings: "notes-ai:settings",
  notesAITest: "notes-ai:test",
  notesAIStart: "notes-ai:start",
  notesAICancel: "notes-ai:cancel",
  notesAIEvent: "notes-ai:event",
  notesAISaveSettings: "notes-ai:save-settings",
  terminalStart: "terminal:start",
  terminalWrite: "terminal:write",
  terminalResize: "terminal:resize",
  terminalStop: "terminal:stop",
  terminalEvent: "terminal:event",
  browserOpen: "browser:open",
  browserSetBounds: "browser:set-bounds",
  browserSetVisible: "browser:set-visible",
  browserCaptureSnapshot: "browser:capture-snapshot",
  browserNavigate: "browser:navigate",
  browserGo: "browser:go",
  browserReload: "browser:reload",
  browserStop: "browser:stop",
  browserSetZoom: "browser:set-zoom",
  browserSetEmulation: "browser:set-emulation",
  browserToggleDevTools: "browser:toggle-devtools",
  browserPickElement: "browser:pick-element",
  browserCancelPickElement: "browser:cancel-pick-element",
  browserCaptureForChat: "browser:capture-for-chat",
  browserClose: "browser:close",
  browserClearData: "browser:clear-data",
  browserPortOpen: "browser:port-open",
  browserOpenInChrome: "browser:open-in-chrome",
  browserEvent: "browser:event",
  browserControl: "browser:control",
  filesOpenWithApps: "files:open-with-apps",
  filesOpenWith: "files:open-with",
  filesReveal: "files:reveal",
  filesReadDirectory: "files:read-directory",
  filesReadFile: "files:read-file",
  filesWriteFile: "files:write-file",
  filesCreateDirectory: "files:create-directory",
  filesWatch: "files:watch",
  filesUnwatch: "files:unwatch",
  filesChanged: "files:changed",
  filesSearch: "files:search",
  filesGitExec: "files:git-exec",
  filesGitListBranches: "files:git-list-branches",
  filesGitSwitchBranch: "files:git-switch-branch",
  filesGitCreateBranch: "files:git-create-branch",
  filesGitOverview: "files:git-overview",
  filesGitLog: "files:git-log",
  filesGitCommitDetail: "files:git-commit-detail",
  filesGitUncommittedFiles: "files:git-uncommitted-files",
  filesGitFileDiff: "files:git-file-diff",
  filesGitFetch: "files:git-fetch",
  filesGitPull: "files:git-pull",
  filesGitPush: "files:git-push",
  filesGitUpdateBranch: "files:git-update-branch",
  filesGitDeleteBranch: "files:git-delete-branch",
  filesGitRenameBranch: "files:git-rename-branch",
  filesGitMerge: "files:git-merge",
  filesGitRebase: "files:git-rebase",
  filesGitOperation: "files:git-operation",
  filesGitStage: "files:git-stage",
  filesGitUnstage: "files:git-unstage",
  filesGitDiscard: "files:git-discard",
  filesGitCommit: "files:git-commit",
  filesGitCommitAction: "files:git-commit-action",
  filesGitTagAction: "files:git-tag-action",
  filesGitStashAction: "files:git-stash-action",
  filesGitCreateWorktree: "files:git-create-worktree",
  pagesTree: "pages:tree",
  pagesRead: "pages:read",
  pagesCreate: "pages:create",
  pagesSave: "pages:save",
  pagesRename: "pages:rename",
  pagesSetIcon: "pages:set-icon",
  pagesMove: "pages:move",
  pagesRemove: "pages:remove",
  pagesTrash: "pages:trash",
  pagesRestore: "pages:restore",
  pagesPurge: "pages:purge",
  pagesSearch: "pages:search",
  pagesBacklinks: "pages:backlinks",
  pagesSaveAsset: "pages:save-asset",
  pagesReadAsset: "pages:read-asset",
  pagesExportFile: "pages:export-file",
  pagesReadExportImage: "pages:read-export-image",
  pagesEvent: "pages:event",
  memoriesList: "memories:list",
  memoriesSearch: "memories:search",
  memoriesCreate: "memories:create",
  memoriesUpdate: "memories:update",
  memoriesRemove: "memories:remove",
  memoriesClear: "memories:clear",
  memoriesGetSettings: "memories:get-settings",
  memoriesSaveSettings: "memories:save-settings",
  memoriesEvent: "memories:event",
  canvasList: "canvas:list",
  canvasRead: "canvas:read",
  canvasCreate: "canvas:create",
  canvasSave: "canvas:save",
  canvasRename: "canvas:rename",
  canvasRemove: "canvas:remove",
  canvasEvent: "canvas:event",
  usageGetQuota: "usage:get-quota",
  usageRefreshQuota: "usage:refresh-quota",
  usageSummary: "usage:summary",
  usageLogs: "usage:logs",
  usagePricing: "usage:pricing",
  usageGetSettings: "usage:get-settings",
  usageSaveSettings: "usage:save-settings",
  usageOpenDetails: "usage:open-details",
  usageResizeTray: "usage:resize-tray",
  usageEvent: "usage:event",
  voiceSettings: "voice:settings",
  voiceSaveSettings: "voice:save-settings",
  voiceTest: "voice:test",
  voiceRequestMic: "voice:request-mic",
  voiceStreamStart: "voice:stream-start",
  voiceStreamAudio: "voice:stream-audio",
  voiceStreamFinish: "voice:stream-finish",
  voiceStreamCancel: "voice:stream-cancel",
  voiceStreamEvent: "voice:stream-event",
  appOpenExternal: "app:open-external",
  appShowEmojiPanel: "app:show-emoji-panel",
  appSetTheme: "app:set-theme",
  appSetLocale: "app:set-locale",
  appNavigate: "app:navigate",
  notificationsShow: "notifications:show",
  notificationsDismiss: "notifications:dismiss",
  notificationsOpenSettings: "notifications:open-settings",
  notificationsClick: "notifications:click",
  updaterState: "updater:state",
  updaterCheck: "updater:check",
  updaterQuitAndInstall: "updater:quit-and-install",
  updaterEvent: "updater:event",
  mcpSnapshot: "mcp:snapshot",
  mcpSetBuiltinEnabled: "mcp:set-builtin-enabled",
  mcpRestartBuiltin: "mcp:restart-builtin",
  mcpProbeBuiltin: "mcp:probe-builtin",
  mcpAddExternal: "mcp:add-external",
  mcpUpdateExternal: "mcp:update-external",
  mcpSetExternalEnabled: "mcp:set-external-enabled",
  mcpRemoveExternal: "mcp:remove-external",
  mcpImportExternals: "mcp:import-externals",
  mcpProbeExternal: "mcp:probe-external",
  mcpProbeCli: "mcp:probe-cli",
  mcpProbeInput: "mcp:probe-input",
  mcpAuthorizeRemote: "mcp:authorize-remote",
  mcpCancelAuthorize: "mcp:cancel-authorize",
  mcpRevokeRemoteAuth: "mcp:revoke-remote-auth",
  mcpEvent: "mcp:event",
  skillsSnapshot: "skills:snapshot",
  skillsRead: "skills:read",
  skillsSetEnabled: "skills:set-enabled",
  skillsCreate: "skills:create",
  skillsPickImportSource: "skills:pick-import-source",
  skillsInspectImportSource: "skills:inspect-import-source",
  skillsImport: "skills:import",
  skillsRemove: "skills:remove",
  skillsEvent: "skills:event",
  contextBudgetSnapshot: "context-budget:snapshot",
  remoteSnapshot: "remote:snapshot",
  remoteProbeCloudflared: "remote:probe-cloudflared",
  remoteSaveSettings: "remote:save-settings",
  remoteCreatePairingTicket: "remote:create-pairing-ticket",
  remoteRevokeDevice: "remote:revoke-device",
  remoteTestPush: "remote:test-push",
  remoteEvent: "remote:event",
} as const;
