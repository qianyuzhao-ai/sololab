/**
 * SoloLab 的 Mac App（Electron 版）主进程。
 *
 * 界面就是 apps/web 的 React 页面。主进程负责窗口和本机能力：
 * ACP Agent 中心（agent-center.ts）在这里，界面经 IPC 用它；
 * 终端（terminal.ts）、内置浏览器（browser.ts）、文件操作（files.ts / workspace-files.ts）、笔记（notes-store.ts）也在这里。
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { serializeAgentError } from "@sololab/agent-protocol";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  nativeTheme,
  powerSaveBlocker,
  session,
  shell,
  systemPreferences,
} from "electron";
import {
  type AgentPresetId,
  type AgentPromptInput,
  type AgentRequestOutcome,
  AI_PROVIDER_IDS,
  type AIProviderId,
  type AITestFeature,
  type BrowserRect,
  BUILTIN_MCP_IDS,
  type BuiltinMcpId,
  channels,
  type DesktopNotificationInput,
  type DesktopNotificationKind,
  isLocalePreference,
  type NoteBlock,
  type QuotaProviderId,
  type RequestPermissionOutcome,
  type ScreenshotSettings,
  type ThemeSource,
  type UsageEvent,
  type UsageRange,
} from "../shared/api.ts";
import type { NotesAIRequest } from "../shared/notes-ai.ts";
import { AgentEventBatcher } from "./agent-batcher.ts";
import { AgentCenter } from "./agent-center.ts";
import { AgentConfigStore } from "./agent-config.ts";
import { AgentProjectsStore } from "./agent-projects.ts";
import { AgentSessionsStateStore } from "./agent-sessions-state.ts";
import { AISettingsStore } from "./ai-settings.ts";
import { setAppIdentity } from "./app-identity.ts";
import { buildAppMenuTemplate } from "./app-menu.ts";
import { AppUpdater } from "./app-updater.ts";
import {
  type NormalizePastedImage,
  resolveAttachments,
  resolvePastedAttachments,
} from "./attachments.ts";
import { Browsers, openInChrome, portOpen } from "./browser.ts";
import { BrowserMcp } from "./browser-mcp.ts";
import { CanvasMcp } from "./canvas-mcp.ts";
import { CanvasStore } from "./canvas-store.ts";
import { ContextBudgetService } from "./context-budget.ts";
import { openWith, openWithApps, reveal } from "./files.ts";
import {
  getProjectsGitMeta,
  gitCreateBranch,
  gitListBranches,
  gitSwitchBranch,
} from "./git-branches.ts";
import {
  gitCommitDetail,
  gitFileDiff,
  gitLog,
  gitOverview,
  gitUncommittedFiles,
} from "./git-history.ts";
import {
  gitCommit,
  gitCommitAction,
  gitCreateWorktree,
  gitDeleteBranch,
  gitDiscard,
  gitFetch,
  gitMerge,
  gitOperation,
  gitPull,
  gitPush,
  gitRebase,
  gitRenameBranch,
  gitStage,
  gitStashAction,
  gitTagAction,
  gitUnstage,
  gitUpdateBranch,
} from "./git-operations.ts";
import { mt } from "./i18n/index.ts";
import { MainLocaleStore, registerMainLocaleStore } from "./locale.ts";
import { McpManager } from "./mcp-manager.ts";
import { MemoryMcp } from "./memory-mcp.ts";
import {
  MemoryStore,
  parseMemoryCreateInput,
  parseMemorySettingsInput,
  parseMemoryUpdateInput,
} from "./memory-store.ts";
import { checkNotesAI } from "./notes-ai-check.ts";
import { NotesAIJobs } from "./notes-ai-jobs.ts";
import { NotesAIKeychain } from "./notes-ai-keychain.ts";
import { createAIMessageModel } from "./notes-ai-model.ts";
import { readNoteExportImage, saveNoteExport } from "./notes-export.ts";
import { NotesMcp } from "./notes-mcp.ts";
import { NotesStore } from "./notes-store.ts";
import { DesktopNotificationManager } from "./notifications.ts";
import { RemoteControlService } from "./remote-control-service.ts";
import { RemoteControlStore } from "./remote-control-store.ts";
import {
  APP_URL,
  handleAppProtocol,
  isAppProtocolUrl,
  registerAppScheme,
} from "./renderer-protocol.ts";
import { ScreenshotManager } from "./screenshot-manager.ts";
import { ScreenshotSettingsStore } from "./screenshot-settings.ts";
import {
  ScreenshotTranslateJobs,
  testScreenshotTranslateConnection,
  translateScreenshot,
} from "./screenshot-translate.ts";
import { SessionPastedImagesStore } from "./session-pasted-images.ts";
import { loadShellPath } from "./shell-path.ts";
import { SkillManager } from "./skill-manager.ts";
import { Terminals } from "./terminal.ts";
import { ThreadOrigins } from "./thread-origins.ts";
import { listModelPrices } from "./usage-pricing.ts";
import { isOfficialDeepSeekBaseUrl, UsageQuotaService } from "./usage-quota.ts";
import { UsageStore } from "./usage-store.ts";
import { UsageTracker } from "./usage-tracker.ts";
import { UsageTrayController } from "./usage-tray.ts";
import { testVoiceConnection, VoiceStreams } from "./voice-stream.ts";
import {
  createWorkspaceDirectory,
  FileWatchers,
  gitExec,
  readDirectory,
  readWorkspaceFile,
  searchWorkspaceFiles,
  writeWorkspaceFile,
} from "./workspace-files.ts";

// 先定名字和数据目录（开发版叫 SoloLab Dev），下面用到 userData 的地方才拿到对的路径。
setAppIdentity();
const mainLocale = new MainLocaleStore({
  filePath: join(app.getPath("userData"), "locale.json"),
  getSystemLocale: () => app.getLocale(),
});
registerMainLocaleStore(mainLocale);
const aiSettings = new AISettingsStore(
  join(app.getPath("userData"), "ai-settings.json"),
  new NotesAIKeychain(`${app.getName()}.ai`),
  {
    notesConfigPath: join(app.getPath("userData"), "notes-ai.json"),
    notesSecrets: new NotesAIKeychain(`${app.getName()}.notes-ai`),
    voiceConfigPath: join(app.getPath("userData"), "voice.json"),
    voiceSecrets: new NotesAIKeychain(`${app.getName()}.voice`),
  },
);
const notesAIJobs = new NotesAIJobs(async () =>
  createAIMessageModel(await aiSettings.resolveNotesCredentials()),
);
const voiceStreams = new VoiceStreams(() => aiSettings.resolveVoiceCredentials());
const testingAiFeatures = new Set<AITestFeature>();
const screenshotSettings = new ScreenshotSettingsStore(
  join(app.getPath("userData"), "screenshot.json"),
);
const screenshotTranslateJobs = new ScreenshotTranslateJobs();
// 自己的协议要在 app ready 之前登记。
registerAppScheme();

/** 开发时界面由 apps/web 的 Vite 提供（pnpm dev:desktop 会设这个变量）。没有就加载打包好的界面。 */
const rendererUrl = process.env.SOLOLAB_RENDERER_URL;
/** 打包好的界面：安装包里在 Resources/renderer；没打包时直接用 apps/web 的构建产物。 */
const rendererRoot = app.isPackaged
  ? join(process.resourcesPath, "renderer")
  : resolve(import.meta.dirname, "../../../web/dist");

let mainWindow: BrowserWindow | undefined;
let quitting = false;
let cleanupPromise: Promise<void> | undefined;
let cleanedUp = false;

/** 笔记中心：页面存在 App 数据目录的数据库里。界面和 agent 的工具都走它。 */
const pages = new NotesStore(join(app.getPath("userData"), "notes"));
/** 给 agent 用的笔记服务（MCP）。开发版和正式版可能同时开着，各用各的端口。 */
const notesMcp = new NotesMcp(() => pages);
const NOTES_MCP_PORT = app.isPackaged ? 47821 : 47822;

/** 全局个人记忆：存在 App 数据目录的数据库里，跨项目与跨 Agent 共享。 */
const memories = new MemoryStore(join(app.getPath("userData"), "memories"));
const memoryMcp = new MemoryMcp(() => memories);
const MEMORY_MCP_PORT = app.isPackaged ? 47823 : 47824;

/** 内置 Excalidraw 画布：存在 App 数据目录的 SQLite 里，通过 MCP 暴露给 Coding Agent。 */
const canvases = new CanvasStore(join(app.getPath("userData"), "canvases"));
const canvasMcp = new CanvasMcp(() => canvases);
const CANVAS_MCP_PORT = app.isPackaged ? 47825 : 47826;

const browsers = new Browsers(
  () => mainWindow,
  (event) => sendToUi(channels.browserControl, event),
);
const browserMcp = new BrowserMcp(() => browsers);
const BROWSER_MCP_PORT = app.isPackaged ? 47827 : 47828;

const agentConfig = new AgentConfigStore(join(app.getPath("userData"), "agent-config.json"));

/** 统一管理 4 个内置 MCP、用户接入的外部 MCP 以及只读发现已启用 CLI Agent 的 MCP。 */
const mcpManager = new McpManager({
  file: join(app.getPath("userData"), "mcp-config.json"),
  oauthFile: join(app.getPath("userData"), "mcp-oauth.json"),
  openExternal: (url) => shell.openExternal(url),
  clientInfo: { name: "sololab", version: app.getVersion() },
  getEnabledAgentPresets: async () => (await agentConfig.load()).enabledPresets,
  builtins: [
    { id: "sololab_notes", preferredPort: NOTES_MCP_PORT, server: notesMcp },
    { id: "sololab_memory", preferredPort: MEMORY_MCP_PORT, server: memoryMcp },
    { id: "sololab_canvas", preferredPort: CANVAS_MCP_PORT, server: canvasMcp },
    { id: "sololab_browser", preferredPort: BROWSER_MCP_PORT, server: browserMcp },
  ],
});
const skillManager = new SkillManager({
  configFile: join(app.getPath("userData"), "skills-config.json"),
  getReservedMcpTokens: () => mcpManager.getEnabledEstimatedTokens(),
});
const contextBudget = new ContextBudgetService({
  mcpManager,
  skillManager,
  memoryStore: memories,
});

const agentProjects = new AgentProjectsStore(join(app.getPath("userData"), "agent-projects.json"));
const agentSessionStates = new AgentSessionsStateStore(
  join(app.getPath("userData"), "agent-sessions.json"),
);
const sessionPastedImages = new SessionPastedImagesStore(
  join(app.getPath("userData"), "pasted-images"),
);
const usageStore = new UsageStore(join(app.getPath("userData"), "usage"));
const usageTracker = new UsageTracker(usageStore);
const usageQuota = new UsageQuotaService({
  getEnabledProviders: async () => {
    const snapshot = await agentConfig.load();
    const providers: QuotaProviderId[] = [];
    for (const preset of snapshot.enabledPresets) {
      if (preset.id === "agy" || preset.id === "codex" || preset.id === "grok") {
        providers.push(preset.id);
      }
    }
    if (providers.length === 0) {
      providers.push("agy");
    }
    const ai = await aiSettings.load().catch(() => undefined);
    const deepseek = ai?.providers.deepseek;
    if (deepseek?.hasKey && isOfficialDeepSeekBaseUrl(deepseek.baseURL)) {
      providers.push("deepseek");
    }
    return providers;
  },
  getCommand: async () => {
    const snapshot = await agentConfig.load();
    return snapshot.config.overrides?.agy?.command?.trim() || "agy";
  },
  getCodexCommand: async () => {
    const snapshot = await agentConfig.load();
    return snapshot.config.overrides?.codex?.command?.trim() || "codex";
  },
  getGrokCommand: async () => {
    const snapshot = await agentConfig.load();
    return snapshot.config.overrides?.grok?.command?.trim() || "grok";
  },
  readCodexRateLimits: () => agentCenter.readCodexRateLimits(),
  readGrokBilling: (signal) => agentCenter.readGrokBilling(signal),
  getDeepSeekCredentials: async () => {
    try {
      const creds = await aiSettings.resolveProviderCredentials("deepseek");
      if (!isOfficialDeepSeekBaseUrl(creds.baseURL)) return undefined;
      return { baseURL: creds.baseURL, apiKey: creds.apiKey };
    } catch {
      return undefined;
    }
  },
  initialAgyPlanLabel: usageStore.getAgyPlanLabel(),
  probeAgyPlanLabel: () => agentCenter.probeAgyPlanLabel(),
});
const usageTray = new UsageTrayController({
  getUrl: () => new URL("tray/usage", rendererUrl ?? APP_URL).toString(),
  locale: mainLocale.getLocale(),
  onOpen: () => {
    void usageQuota.refreshIfStale();
  },
});
const screenshotManager = new ScreenshotManager({
  getUrl: (captureId, displayId) => {
    const url = new URL("screenshot", rendererUrl ?? APP_URL);
    url.searchParams.set("captureId", captureId);
    url.searchParams.set("displayId", displayId);
    return url.toString();
  },
  settingsStore: screenshotSettings,
  aiSettingsStore: aiSettings,
  onHideTray: () => usageTray.hide(),
  onSettingsChanged: (settings) => sendScreenshotSettingsChanged(settings),
  onOpenSettings: (path) => openMainRoute(path),
  onAbortTranslations: (captureId) => {
    if (captureId) screenshotTranslateJobs.cancel(captureId);
    else screenshotTranslateJobs.cancelAll();
  },
});
const agentCenter = new AgentCenter({
  config: agentConfig,
  clientInfo: { name: "sololab", title: "SoloLab", version: app.getVersion() },
  origins: new ThreadOrigins(join(app.getPath("userData"), "agent-thread-origins.json")),
  sessionStates: agentSessionStates,
  pastedImages: sessionPastedImages,
  defaultCwd: join(app.getPath("userData"), "agent-scratch"),
  getNotesMcpUrl: () => mcpManager.getBuiltinUrl("sololab_notes"),
  getMemoryMcpUrl: () => mcpManager.getBuiltinUrl("sololab_memory"),
  getCanvasMcpUrl: () => mcpManager.getBuiltinUrl("sololab_canvas"),
  getBrowserMcpUrl: () => mcpManager.getBuiltinUrl("sololab_browser"),
  getExternalMcpServers: () => mcpManager.getEnabledExternalAcpServers(),
  getExternalMcpStatuses: () => mcpManager.getEnabledExternalStatuses(),
  getCliMcpStatuses: () => mcpManager.getEnabledCliStatuses(),
  getCliMcpNamesForPreset: (presetId, cwd) =>
    mcpManager.getEnabledCliServerNamesForPreset(presetId, cwd),
  getMemoryPrompt: () => memories.promptContext(),
  getSkillsPrompt: () => skillManager.promptContext(),
  usageTracker,
  piExtensionDir: join(app.getPath("userData"), "pi-bridge"),
  onCodexRateLimitsUpdated: (payload) => usageQuota.updateCodexRateLimits(payload),
  onAgyPlanLabelDetected: (label) => {
    usageStore.setAgyPlanLabel(label);
    usageQuota.updateAgyPlanLabel(label);
  },
});

/** 中心的事件攒一帧再发给界面。 */
const agentBatcher = new AgentEventBatcher((events) => {
  const contents = mainWindow?.webContents;
  if (contents && !contents.isDestroyed()) contents.send(channels.agentEvents, events);
});
/** 界面这边的订阅。页面每次（重新）连接都换一个新的，中心会补发还没回答的审批。 */
let unsubscribeAgentUi: (() => void) | undefined;

const terminals = new Terminals();
const fileWatchers = new FileWatchers();

const remoteControlStore = new RemoteControlStore({
  filePath: join(app.getPath("userData"), "remote-control.json"),
  secrets: new NotesAIKeychain(`${app.getName()}.remote`),
});
const remoteControl = new RemoteControlService({
  store: remoteControlStore,
  agentCenter,
  projectsStore: agentProjects,
  sleepBlocker: {
    start: () => powerSaveBlocker.start("prevent-app-suspension"),
    stop: (id) => powerSaveBlocker.stop(id),
    isStarted: (id) => powerSaveBlocker.isStarted(id),
  },
});
/** 给界面推事件。窗口没了就算了。 */
function sendToUi(channel: string, message: unknown) {
  const contents = mainWindow?.webContents;
  if (contents && !contents.isDestroyed()) contents.send(channel, message);
}

/** 用量事件同时推给主窗口和菜单栏 Popover。 */
function sendUsageEvent(event: UsageEvent) {
  sendToUi(channels.usageEvent, event);
  const trayContents = usageTray.webContents;
  if (trayContents) trayContents.send(channels.usageEvent, event);
}

/** 截屏快捷键等设置变动时同步到主窗口与菜单栏 Popover。 */
function sendScreenshotSettingsChanged(settings: ScreenshotSettings) {
  sendToUi(channels.screenshotSettingsChanged, settings);
  const trayContents = usageTray.webContents;
  if (trayContents) trayContents.send(channels.screenshotSettingsChanged, settings);
}

/** 唤起或打开主窗口，并跳转到指定站内路由。 */
function openMainRoute(path: string) {
  usageTray.hide();
  const existed = Boolean(mainWindow);
  if (!mainWindow) createWindow();
  const target = mainWindow;
  if (!target) return;
  if (process.platform === "darwin") app.show();
  if (target.isMinimized()) target.restore();
  target.show();
  target.focus();
  const go = () => sendToUi(channels.appNavigate, path);
  if (!existed || target.webContents.isLoading()) {
    target.webContents.once("did-finish-load", go);
  } else {
    go();
  }
}

const desktopNotifications = new DesktopNotificationManager({
  isSupported: () => Notification.isSupported(),
  createNotification: (options) => new Notification(options),
  isMainWindowForeground: () =>
    Boolean(
      mainWindow &&
        !mainWindow.isDestroyed() &&
        mainWindow.isVisible() &&
        !mainWindow.isMinimized() &&
        mainWindow.isFocused(),
    ),
  onActivate: (event) => {
    usageTray.hide();
    const existed = Boolean(mainWindow);
    if (!mainWindow) createWindow();
    const target = mainWindow;
    if (!target) return;
    if (process.platform === "darwin") app.show();
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
    if (event.sessionId || event.tag) {
      const dispatch = () => sendToUi(channels.notificationsClick, event);
      if (!existed || target.webContents.isLoading()) {
        target.webContents.once("did-finish-load", dispatch);
      } else {
        dispatch();
      }
    }
  },
});

function attachAgentUi() {
  unsubscribeAgentUi?.();
  agentBatcher.clear();
  unsubscribeAgentUi = agentCenter.subscribe((event) => {
    if (event.kind === "permissionResolved") {
      desktopNotifications.dismiss({ tag: `perm:${event.requestId}` });
    }
    agentBatcher.push(event);
  });
}

async function runAgentOutcome<T>(op: () => Promise<T>): Promise<AgentRequestOutcome<T>> {
  try {
    return { ok: true, result: await op() };
  } catch (error) {
    return { ok: false, error: serializeAgentError(error) };
  } finally {
    // 确保 session/load 重放的 session/update 等通知先送到界面，再返回 RPC 结果。
    agentBatcher.flush();
  }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: "SoloLab",
    show: false,
    // 隐藏系统标题栏，红绿灯放在界面自己画的标题栏里（高 43px，按钮竖直居中）。
    titleBarStyle: "hidden",
    // 12px 红绿灯放在 (16, 21)，圆心落在 y = 27px，与顶部 6px 留白 + 40px 卡片顶栏严格同一水平线
    trafficLightPosition: { x: 16, y: 21 },
    ...(process.platform === "darwin"
      ? {
          vibrancy: "under-window" as const,
          visualEffectState: "active" as const,
          transparent: true,
          backgroundColor: "#00000000",
        }
      : {}),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // 关闭 Chromium 原生拼写检查，避免笔记和输入框里的代码、英文词被画红波浪线。
      spellcheck: false,
    },
  });
  mainWindow = window;
  window.once("ready-to-show", () => window.show());

  // 界面只在自己的地址里跳转；别的链接一律交给系统浏览器。
  window.webContents.setWindowOpenHandler(({ url }) => {
    void openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      void openExternal(url);
    }
  });

  // Mac 习惯：点红色按钮只是把窗口藏起来，App 继续在 Dock 里，再点图标回来。
  window.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on("closed", () => {
    notesAIJobs.cancelAll();
    voiceStreams.cancelAll();
    fileWatchers.closeAll();
    mainWindow = undefined;
  });
  window.webContents.on("render-process-gone", () => {
    notesAIJobs.cancelAll();
    voiceStreams.cancelAll();
    fileWatchers.closeAll();
  });
  window.webContents.on("did-start-navigation", (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) {
      notesAIJobs.cancelAll();
      voiceStreams.cancelAll();
      fileWatchers.closeAll();
    }
  });

  void window.loadURL(rendererUrl ?? APP_URL);
}

function isAppUrl(url: string): boolean {
  if (rendererUrl) return new URL(url).origin === new URL(rendererUrl).origin;
  return isAppProtocolUrl(url);
}

async function openExternal(url: string) {
  const { protocol } = new URL(url);
  if (protocol !== "https:" && protocol !== "http:") throw new Error("只能打开 http 和 https 链接");
  await shell.openExternal(url);
}

const PREFERRED_CLIPBOARD_IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const RESIZE_COMPRESSION_SCALES = [0.75, 0.55, 0.4, 0.3, 0.2];

/** 借助 Electron nativeImage 对超大截屏或非直出格式（TIFF/BMP 等）执行格式转换与等比压缩。 */
const normalizePastedImageWithElectron: NormalizePastedImage = (
  bytes,
  { maxBytes, requireConvert },
) => {
  const image = nativeImage.createFromBuffer(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  );
  if (image.isEmpty()) {
    throw new Error("粘贴的图片数据无效或格式不受支持。");
  }

  if (requireConvert) {
    const png = image.toPNG();
    if (png.byteLength > 0 && png.byteLength <= maxBytes) {
      return { bytes: new Uint8Array(png), ext: ".png" };
    }
  }

  for (const quality of [88, 80]) {
    const jpeg = image.toJPEG(quality);
    if (jpeg.byteLength > 0 && jpeg.byteLength <= maxBytes) {
      return { bytes: new Uint8Array(jpeg), ext: ".jpg" };
    }
  }

  const size = image.getSize();
  if (size.width > 0 && size.height > 0) {
    for (const scale of RESIZE_COMPRESSION_SCALES) {
      const resized = image.resize({
        width: Math.max(1, Math.round(size.width * scale)),
        quality: "good",
      });
      const jpeg = resized.toJPEG(80);
      if (jpeg.byteLength > 0 && jpeg.byteLength <= maxBytes) {
        return { bytes: new Uint8Array(jpeg), ext: ".jpg" };
      }
    }
  }

  throw new Error("图片体积超过 5 MB，自动压缩后仍超出限制。");
};

/** Electron 异步系统剪贴板兜底读取，兼容剪贴板事件未暴露 File 对象的场景。 */
async function pasteClipboardImagesFromSystem(dir: string) {
  const clipboardItems = await clipboard.read().catch(() => []);
  const collected: { bytes: Uint8Array; mimeType: string }[] = [];

  for (const item of clipboardItems) {
    const lowerTypes = item.types.map((type) => type.toLowerCase());
    const preferred = PREFERRED_CLIPBOARD_IMAGE_MIMES.find((mime) => lowerTypes.includes(mime));
    const fallbackIndex = lowerTypes.findIndex(
      (type) => type.startsWith("image/") && type !== "image/svg+xml",
    );
    const selectedType = preferred ?? (fallbackIndex >= 0 ? item.types[fallbackIndex] : undefined);
    if (!selectedType) continue;

    const payload = await item.getType(selectedType).catch(() => null);
    if (!payload || !("arrayBuffer" in payload) || typeof payload.arrayBuffer !== "function") {
      continue;
    }
    const arrayBuffer = await payload.arrayBuffer();
    if (arrayBuffer.byteLength === 0) continue;
    collected.push({
      bytes: new Uint8Array(arrayBuffer),
      mimeType: selectedType,
    });
  }

  if (collected.length === 0) return [];
  return resolvePastedAttachments(collected, {
    dir,
    normalizeImage: normalizePastedImageWithElectron,
  });
}

/** 只认主窗口和菜单栏 Popover 发来的请求，别的（比如内置浏览器）一律拒绝。 */
function handle<A extends unknown[], R>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: A) => R,
) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    const isMain = Boolean(mainWindow && event.sender === mainWindow.webContents);
    const isTray = Boolean(usageTray.webContents && event.sender === usageTray.webContents);
    if (
      (!isMain && !isTray) ||
      !frame ||
      frame !== event.sender.mainFrame ||
      !isAppUrl(frame.url)
    ) {
      throw new Error("拒绝来自未知页面的请求");
    }
    return handler(event, ...(args as A));
  });
}

/** 仅限活动中的截屏覆盖窗口（以及主窗口）调用的会话级截屏通道。 */
function handleScreenshot<A extends unknown[], R>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: A) => R,
) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    const isMain = Boolean(mainWindow && event.sender === mainWindow.webContents);
    const isTray = Boolean(usageTray.webContents && event.sender === usageTray.webContents);
    const isScreenshot = screenshotManager.hasWebContents(event.sender);
    if (
      (!isMain && !isTray && !isScreenshot) ||
      !frame ||
      frame !== event.sender.mainFrame ||
      !isAppUrl(frame.url)
    ) {
      throw new Error("拒绝来自未知页面的请求");
    }
    return handler(event, ...(args as A));
  });
}

async function runAITest(feature: AITestFeature): Promise<void> {
  if (testingAiFeatures.has(feature)) throw new Error("连接测试正在进行");
  testingAiFeatures.add(feature);
  try {
    if (feature === "notes") {
      await checkNotesAI(createAIMessageModel(await aiSettings.resolveNotesCredentials()));
    } else if (feature === "voice") {
      await testVoiceConnection(await aiSettings.resolveVoiceCredentials());
    } else {
      await testScreenshotTranslateConnection(
        await aiSettings.resolveScreenshotTranslateCredentials(),
      );
    }
  } finally {
    testingAiFeatures.delete(feature);
  }
}

function registerIpc() {
  const pickProjectDialog = async (): Promise<string | null> => {
    const window = mainWindow;
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: mt("dialog.pickProject"),
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  };
  const pickFolderDialog = async (title: unknown): Promise<string | null> => {
    const window = mainWindow;
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: typeof title === "string" ? title : undefined,
      properties: ["openDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  };
  const pickAttachmentsDialog = async () => {
    const window = mainWindow;
    if (!window) return [];
    const result = await dialog.showOpenDialog(window, {
      properties: ["openFile", "openDirectory", "multiSelections"],
    });
    if (result.canceled) return [];
    return resolveAttachments(result.filePaths);
  };

  // ---- ACP Agent ----
  handle(channels.agentConnect, (_event, presetId: unknown) => {
    attachAgentUi();
    return runAgentOutcome(() => agentCenter.connect(optionalPresetId(presetId)));
  });
  handle(channels.agentStatus, () => runAgentOutcome(() => agentCenter.status()));
  handle(channels.agentRestart, (_event, presetId: unknown) => {
    attachAgentUi();
    return runAgentOutcome(() => agentCenter.restart(optionalPresetId(presetId)));
  });
  handle(channels.agentStderr, (_event, presetId: unknown) =>
    agentCenter.stderr(optionalPresetId(presetId)),
  );
  handle(channels.agentListSessions, (_event, params: unknown) => {
    const obj = optionalRecord(params);
    return runAgentOutcome(() =>
      agentCenter.listSessions({
        cwd: optionalString(obj.cwd),
        cursor: optionalString(obj.cursor),
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentNewSession, (_event, params: unknown) => {
    const obj = optionalRecord(params);
    return runAgentOutcome(() =>
      agentCenter.newSession(
        {
          cwd: optionalString(obj.cwd),
          additionalDirectories: optionalStringArray(obj.additionalDirectories),
          presetId: optionalPresetId(obj.presetId),
        },
        "user",
      ),
    );
  });
  handle(channels.agentLoadSession, (_event, params: unknown) => {
    const obj = record(params, "加载会话参数不对");
    return runAgentOutcome(() =>
      agentCenter.loadSession({
        sessionId: string(obj.sessionId),
        cwd: string(obj.cwd),
        additionalDirectories: optionalStringArray(obj.additionalDirectories),
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentForkSession, (_event, params: unknown) => {
    const obj = record(params, "分叉会话参数不对");
    return runAgentOutcome(() =>
      agentCenter.forkSession(
        {
          sessionId: string(obj.sessionId),
          cwd: string(obj.cwd),
          additionalDirectories: optionalStringArray(obj.additionalDirectories),
          presetId: optionalPresetId(obj.presetId),
        },
        "user",
      ),
    );
  });
  handle(channels.agentCloseSession, (_event, params: unknown) => {
    const obj = record(params, "关闭会话参数不对");
    return runAgentOutcome(() =>
      agentCenter.closeSession({
        sessionId: string(obj.sessionId),
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentListArchivedSessions, () =>
    runAgentOutcome(() => agentCenter.listArchivedSessions()),
  );
  handle(channels.agentArchiveSession, (_event, params: unknown) => {
    const obj = record(params, "归档会话参数不对");
    return runAgentOutcome(() =>
      agentCenter.archiveSession({
        sessionId: string(obj.sessionId),
        presetId: optionalPresetId(obj.presetId),
        title:
          obj.title === undefined || obj.title === null
            ? (obj.title as null | undefined)
            : string(obj.title),
        cwd: obj.cwd === undefined ? undefined : string(obj.cwd),
        updatedAt:
          obj.updatedAt === undefined || obj.updatedAt === null
            ? (obj.updatedAt as null | undefined)
            : string(obj.updatedAt),
      }),
    );
  });
  handle(channels.agentUnarchiveSession, (_event, params: unknown) => {
    const obj = record(params, "恢复会话参数不对");
    return runAgentOutcome(() =>
      agentCenter.unarchiveSession({
        sessionId: string(obj.sessionId),
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentDeleteSession, (_event, params: unknown) => {
    const obj = record(params, "删除会话参数不对");
    return runAgentOutcome(() =>
      agentCenter.deleteSession({
        sessionId: string(obj.sessionId),
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentListDeletedSessions, () =>
    runAgentOutcome(() => agentCenter.listDeletedSessions()),
  );
  handle(channels.agentPurgeDeletedSessions, () =>
    runAgentOutcome(() => agentCenter.purgeDeletedSessions()),
  );
  handle(channels.agentPrompt, (_event, params: unknown) => {
    const obj = record(params, "发送消息参数不对");
    if (!Array.isArray(obj.prompt)) throw new Error("prompt 必须是内容块数组");
    return runAgentOutcome(() =>
      agentCenter.prompt({
        sessionId: string(obj.sessionId),
        prompt: obj.prompt as AgentPromptInput[],
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentCancel, (_event, params: unknown) => {
    const obj = record(params, "取消会话参数不对");
    return runAgentOutcome(() =>
      agentCenter.cancel({
        sessionId: string(obj.sessionId),
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentSetConfigOption, (_event, params: unknown) => {
    const obj = record(params, "配置项参数不对");
    const value = obj.value;
    if (typeof value !== "string" && typeof value !== "boolean") {
      throw new Error("配置项值必须是字符串或布尔值");
    }
    return runAgentOutcome(() =>
      agentCenter.setConfigOption({
        sessionId: string(obj.sessionId),
        configId: string(obj.configId),
        value,
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentSetMode, (_event, params: unknown) => {
    const obj = record(params, "模式参数不对");
    return runAgentOutcome(() =>
      agentCenter.setMode({
        sessionId: string(obj.sessionId),
        modeId: string(obj.modeId),
        presetId: optionalPresetId(obj.presetId),
      }),
    );
  });
  handle(channels.agentRespondPermission, (_event, requestId: unknown, outcome: unknown) => {
    agentCenter.respondPermission(string(requestId), permissionOutcome(outcome));
  });
  handle(channels.agentListProjects, () => agentProjects.list());
  handle(channels.agentAddProject, (_event, path: unknown) => agentProjects.add(string(path)));
  handle(channels.agentRemoveProject, (_event, path: unknown) =>
    agentProjects.remove(string(path)),
  );
  handle(channels.agentDeleteProject, (_event, params: unknown) => {
    const obj = record(params, "删除项目参数不对");
    const targetPath = string(obj.path);
    const sessionsList = Array.isArray(obj.sessions)
      ? obj.sessions
          .filter(
            (item): item is { sessionId: string; presetId?: unknown } =>
              typeof item === "object" &&
              item !== null &&
              typeof (item as { sessionId?: unknown }).sessionId === "string",
          )
          .map((item) => ({
            sessionId: item.sessionId,
            presetId: optionalPresetId(item.presetId),
          }))
      : [];
    const canonicalizePath = (raw: string): string => {
      let decoded = raw.trim();
      try {
        decoded = decodeURIComponent(decoded);
      } catch {
        // 原样兜底
      }
      if (!decoded) return "";
      return resolve(decoded);
    };
    const canonicalKey = canonicalizePath(targetPath);
    return runAgentOutcome(async () => {
      const counts = await agentCenter.deleteProjectSessions({
        canonicalProjectPath: canonicalKey,
        canonicalize: canonicalizePath,
        sessions: sessionsList,
      });
      const snapshot = await agentProjects.remove(targetPath);
      return {
        snapshot,
        deletedActiveCount: counts.deletedActiveCount,
        deletedArchivedCount: counts.deletedArchivedCount,
      };
    });
  });
  handle(channels.agentPinProject, (_event, path: unknown, pinned: unknown) => {
    if (typeof pinned !== "boolean") throw new Error("置顶状态必须是布尔值");
    return agentProjects.setPinned(string(path), pinned);
  });
  handle(channels.agentReorderProjects, (_event, paths: unknown) => {
    if (!Array.isArray(paths) || paths.some((item) => typeof item !== "string")) {
      throw new Error("项目排序列表必须是路径数组");
    }
    return agentProjects.setManualOrder(paths as string[]);
  });
  handle(channels.agentListSessionMeta, () => runAgentOutcome(() => agentCenter.listSessionMeta()));
  handle(channels.agentUpdateSessionMeta, (_event, params: unknown) => {
    const obj = record(params, "更新会话元数据参数不对");
    let customTitle: string | null | undefined;
    if ("customTitle" in obj) {
      if (
        obj.customTitle !== null &&
        obj.customTitle !== undefined &&
        typeof obj.customTitle !== "string"
      ) {
        throw new Error("会话标题必须是字符串或 null");
      }
      customTitle = obj.customTitle as string | null | undefined;
    }
    let pinned: boolean | undefined;
    if (obj.pinned !== undefined) {
      if (typeof obj.pinned !== "boolean") throw new Error("置顶状态必须是布尔值");
      pinned = obj.pinned;
    }
    return runAgentOutcome(() =>
      agentCenter.updateSessionMeta({
        sessionId: string(obj.sessionId),
        presetId: optionalPresetId(obj.presetId),
        customTitle,
        pinned,
        lastPromptAt: optionalString(obj.lastPromptAt),
      }),
    );
  });
  handle(channels.agentProjectGitMeta, (_event, paths: unknown) => {
    if (!Array.isArray(paths) || paths.some((item) => typeof item !== "string")) {
      throw new Error("项目路径列表必须是字符串数组");
    }
    return getProjectsGitMeta(paths as string[]);
  });
  handle(channels.agentPickProject, () => pickProjectDialog());
  handle(channels.agentPickFolder, (_event, title: unknown) => pickFolderDialog(title));
  handle(channels.agentPickAttachments, () => pickAttachmentsDialog());
  handle(channels.agentDroppedAttachments, (_event, paths: unknown) => resolveAttachments(paths));
  handle(channels.agentPastedAttachments, (_event, items: unknown) =>
    resolvePastedAttachments(items, {
      dir: join(app.getPath("userData"), "pasted-images"),
      normalizeImage: normalizePastedImageWithElectron,
    }),
  );
  handle(channels.agentPasteClipboardImages, () =>
    pasteClipboardImagesFromSystem(join(app.getPath("userData"), "pasted-images")),
  );
  handle(channels.agentGetConfig, () => runAgentOutcome(() => agentCenter.getConfig()));
  handle(channels.agentSaveConfig, (_event, input: unknown) =>
    runAgentOutcome(async () => {
      const saved = await agentCenter.saveConfig(input);
      mcpManager.notifyChanged();
      if (usageStore.getSettings().menuBarEnabled) {
        void usageQuota.refresh();
      }
      return saved;
    }),
  );
  handle(channels.agentProbe, (_event, presetId: unknown) =>
    runAgentOutcome(() => agentCenter.probeAgent(optionalPresetId(presetId))),
  );

  // ---- 统一 AI 模型配置 ----
  handle(channels.aiSettings, () => aiSettings.load());
  handle(channels.aiSaveSettings, async (_event, input: unknown) => {
    const saved = await aiSettings.save(input);
    const obj = optionalRecord(input);
    const singleProvider = optionalRecord(obj.provider);
    const providersMap = optionalRecord(obj.providers);
    if (singleProvider.id === "deepseek" || providersMap.deepseek !== undefined) {
      void usageQuota.refresh();
    }
    return saved;
  });
  handle(channels.aiClearProviderKey, async (_event, provider: unknown) => {
    const id = aiProviderId(provider);
    const saved = await aiSettings.clearProviderKey(id);
    if (id === "deepseek") {
      void usageQuota.refresh();
    }
    return saved;
  });
  handle(channels.aiTest, (_event, feature: unknown) => runAITest(aiTestFeature(feature)));

  // ---- 截屏与图内翻译 ----
  handle(channels.screenshotSettings, () => screenshotManager.getSettings());
  handle(channels.screenshotSaveSettings, (_event, input: unknown) =>
    screenshotManager.saveSettings(input),
  );
  handle(channels.screenshotPermissionStatus, () => screenshotManager.permissionStatus());
  handle(channels.screenshotOpenPermissionSettings, () =>
    screenshotManager.openPermissionSettings(),
  );
  handle(channels.screenshotStart, (_event, options: unknown) => {
    const obj = optionalRecord(options);
    return screenshotManager.startCapture({
      hideTray: obj.hideTray === true,
      trigger: obj.hideTray === true ? "tray" : "ui",
    });
  });
  handleScreenshot(
    channels.screenshotGetSession,
    (_event, captureId: unknown, displayId: unknown) =>
      screenshotManager.getSession(string(captureId), string(displayId)),
  );
  handleScreenshot(channels.screenshotReady, (_event, captureId: unknown, displayId: unknown) =>
    screenshotManager.ready(string(captureId), string(displayId)),
  );
  handleScreenshot(
    channels.screenshotClaimDisplay,
    (_event, captureId: unknown, displayId: unknown) =>
      screenshotManager.claimDisplay(string(captureId), string(displayId)),
  );
  handleScreenshot(
    channels.screenshotCopyAndClose,
    async (_event, captureId: unknown, pngBytes: unknown) => {
      if (!(pngBytes instanceof Uint8Array)) throw new Error("截图数据格式不正确");
      await screenshotManager.copyAndClose(string(captureId), pngBytes);
    },
  );
  handleScreenshot(
    channels.screenshotSaveImage,
    (_event, captureId: unknown, pngBytes: unknown) => {
      if (!(pngBytes instanceof Uint8Array)) throw new Error("截图数据格式不正确");
      return screenshotManager.saveImage(string(captureId), pngBytes);
    },
  );
  handleScreenshot(channels.screenshotCancel, (_event, captureId: unknown) =>
    screenshotManager.cancel(optionalString(captureId)),
  );
  handleScreenshot(
    channels.screenshotTranslate,
    async (_event, captureId: unknown, request: unknown) => {
      const id = string(captureId);
      const obj = record(request, "截图翻译参数不对");
      if (!(obj.pngBytes instanceof Uint8Array)) throw new Error("截图图片数据格式不正确");
      const targetLanguage = optionalTargetLanguage(obj.targetLanguage);
      const credentials = await aiSettings.resolveScreenshotTranslateCredentials();
      const controller = screenshotTranslateJobs.startController(id);
      try {
        return await translateScreenshot(
          credentials,
          {
            pngBytes: obj.pngBytes,
            ...(targetLanguage ? { targetLanguage } : {}),
          },
          { signal: controller.signal },
        );
      } finally {
        screenshotTranslateJobs.finishController(id, controller);
      }
    },
  );
  handleScreenshot(channels.screenshotCancelTranslate, (_event, captureId: unknown) =>
    screenshotTranslateJobs.cancel(string(captureId)),
  );
  handleScreenshot(channels.screenshotOpenSettings, (_event, captureId: unknown, path: unknown) => {
    const rawPath = optionalString(path);
    const safePath = rawPath === "/settings/screenshot" ? rawPath : "/settings/ai";
    screenshotManager.openSettings(optionalString(captureId), safePath);
  });

  handle(channels.notesAITest, () => runAITest("notes"));
  handle(channels.notesAIStart, (event, id: string, request: NotesAIRequest) => {
    notesAIJobs.start(id, request, (value) => {
      if (!event.sender.isDestroyed())
        event.sender.send(channels.notesAIEvent, { id, event: value });
    });
  });
  handle(channels.notesAICancel, (_event, id: string) => notesAIJobs.cancel(id));
  handle(channels.notesAISettings, () => aiSettings.loadNotesCompat());
  handle(channels.notesAISaveSettings, async (_event, input: unknown) => {
    const obj = record(input, "笔记 AI 参数不对");
    const provider = optionalString(obj.provider);
    if (
      provider !== "openai" &&
      provider !== "google" &&
      provider !== "xai" &&
      provider !== "deepseek"
    ) {
      throw new Error("未知笔记 AI 服务商");
    }
    await aiSettings.save({
      provider: {
        id: provider,
        baseURL: string(obj.baseURL),
        ...(optionalString(obj.apiKey) ? { apiKey: string(obj.apiKey) } : {}),
      },
      notes: { provider, model: string(obj.model) },
    });
    if (provider === "deepseek") {
      void usageQuota.refresh();
    }
    return aiSettings.loadNotesCompat();
  });

  // ---- 语音输入 ----
  handle(channels.voiceSettings, () => aiSettings.loadVoiceCompat());
  handle(channels.voiceSaveSettings, async (_event, input: unknown) => {
    const obj = record(input, "语音输入参数不对");
    await aiSettings.save({
      provider: {
        id: "dashscope",
        baseURL: string(obj.baseURL),
        ...(optionalString(obj.apiKey) ? { apiKey: string(obj.apiKey) } : {}),
      },
      voice: {
        polishEnabled: obj.polishEnabled === true,
      },
    });
    return aiSettings.loadVoiceCompat();
  });
  handle(channels.voiceTest, () => runAITest("voice"));
  handle(channels.voiceRequestMic, async () => {
    if (process.platform !== "darwin") return true;
    const status = systemPreferences.getMediaAccessStatus("microphone");
    if (status === "granted") return true;
    if (status === "not-determined") {
      return systemPreferences.askForMediaAccess("microphone");
    }
    return false;
  });
  handle(channels.voiceStreamStart, (event, id: unknown) =>
    voiceStreams.start(string(id), (value) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send(channels.voiceStreamEvent, { id, event: value });
      }
    }),
  );
  handle(channels.voiceStreamAudio, (_event, id: unknown, data: unknown) => {
    if (!(data instanceof Uint8Array)) throw new Error("音频数据格式不正确");
    voiceStreams.pushAudio(string(id), data);
  });
  handle(channels.voiceStreamFinish, (_event, id: unknown) => voiceStreams.finish(string(id)));
  handle(channels.voiceStreamCancel, (_event, id: unknown) => voiceStreams.cancel(string(id)));
  // ---- 终端 ----
  handle(
    channels.terminalStart,
    (_event, id: unknown, cwd: unknown, cols: unknown, rows: unknown) => {
      terminals.start(string(id), string(cwd), number(cols), number(rows), (event) =>
        sendToUi(channels.terminalEvent, { id, event }),
      );
    },
  );
  handle(channels.terminalWrite, (_event, id: unknown, data: unknown) =>
    terminals.write(string(id), data instanceof Uint8Array ? data : string(data)),
  );
  handle(channels.terminalResize, (_event, id: unknown, cols: unknown, rows: unknown) =>
    terminals.resize(string(id), number(cols), number(rows)),
  );
  handle(channels.terminalStop, (_event, id: unknown) => terminals.stop(string(id)));

  // ---- 内置浏览器 ----
  handle(channels.browserOpen, (_event, id: unknown, url: unknown, rect: unknown) => {
    browsers.open(string(id), string(url), browserRect(rect), (event) =>
      sendToUi(channels.browserEvent, { id, event }),
    );
  });
  handle(channels.browserSetBounds, (_event, id: unknown, rect: unknown) =>
    browsers.setBounds(string(id), browserRect(rect)),
  );
  handle(channels.browserSetVisible, (_event, id: unknown, visible: unknown) =>
    browsers.setVisible(string(id), visible === true),
  );
  handle(channels.browserCaptureSnapshot, (_event, id: unknown) =>
    browsers.captureBackdrop(string(id)),
  );
  handle(channels.browserNavigate, (_event, id: unknown, url: unknown) =>
    browsers.navigate(string(id), string(url)),
  );
  handle(channels.browserGo, (_event, id: unknown, delta: unknown) =>
    browsers.go(string(id), number(delta)),
  );
  handle(channels.browserReload, (_event, id: unknown, ignoreCache: unknown) =>
    browsers.reload(string(id), ignoreCache === true),
  );
  handle(channels.browserStop, (_event, id: unknown) => browsers.stop(string(id)));
  handle(channels.browserSetZoom, (_event, id: unknown, factor: unknown) =>
    browsers.setZoom(string(id), number(factor)),
  );
  handle(channels.browserSetEmulation, (_event, id: unknown, input: unknown) => {
    const obj = optionalRecord(input);
    return browsers.setEmulation(string(id), {
      ...(obj.width === null || typeof obj.width === "number" ? { width: obj.width } : {}),
      ...(obj.height === null || typeof obj.height === "number" ? { height: obj.height } : {}),
      ...(typeof obj.fitScale === "number" ? { fitScale: obj.fitScale } : {}),
      ...(typeof obj.mobile === "boolean" ? { mobile: obj.mobile } : {}),
      ...(obj.colorScheme === "auto" || obj.colorScheme === "light" || obj.colorScheme === "dark"
        ? { colorScheme: obj.colorScheme }
        : {}),
      ...(obj.reducedMotion === "auto" ||
      obj.reducedMotion === "reduce" ||
      obj.reducedMotion === "no-preference"
        ? { reducedMotion: obj.reducedMotion }
        : {}),
    });
  });
  handle(channels.browserToggleDevTools, (_event, id: unknown) =>
    browsers.toggleDevTools(string(id)),
  );
  handle(channels.browserPickElement, (_event, id: unknown) => browsers.pickElement(string(id)));
  handle(channels.browserCancelPickElement, (_event, id: unknown) =>
    browsers.cancelPickElement(string(id)),
  );
  handle(channels.browserCaptureForChat, (_event, id: unknown) =>
    browsers.captureForChat(string(id)),
  );
  handle(channels.browserClose, (_event, id: unknown) => browsers.close(string(id)));
  handle(channels.browserClearData, (_event, origin: unknown) =>
    browsers.clearData(typeof origin === "string" && origin.trim() ? origin : undefined),
  );
  handle(channels.browserPortOpen, (_event, port: unknown) => portOpen(number(port)));
  handle(channels.browserOpenInChrome, (_event, url: unknown) => openInChrome(string(url)));

  // ---- 文件 ----
  handle(channels.filesOpenWithApps, () => openWithApps());
  handle(channels.filesOpenWith, (_event, path: unknown, app: unknown) =>
    openWith(string(path), app === null ? null : string(app)),
  );
  handle(channels.filesReveal, (_event, path: unknown) => reveal(string(path)));
  handle(channels.filesReadDirectory, (_event, path: unknown) => readDirectory(string(path)));
  handle(channels.filesReadFile, (_event, path: unknown) => readWorkspaceFile(string(path)));
  handle(
    channels.filesWriteFile,
    (_event, path: unknown, dataBase64: unknown, options: unknown) => {
      const opts = optionalRecord(options);
      return writeWorkspaceFile(string(path), string(dataBase64), {
        mkdirp: opts.mkdirp === true,
      });
    },
  );
  handle(channels.filesCreateDirectory, (_event, path: unknown) =>
    createWorkspaceDirectory(string(path)),
  );
  handle(channels.filesWatch, (_event, watchId: unknown, path: unknown) => {
    fileWatchers.watch(string(watchId), string(path), (event) =>
      sendToUi(channels.filesChanged, event),
    );
  });
  handle(channels.filesUnwatch, (_event, watchId: unknown) =>
    fileWatchers.unwatch(string(watchId)),
  );
  handle(channels.filesSearch, (_event, root: unknown, query: unknown) =>
    searchWorkspaceFiles(string(root), string(query)),
  );
  handle(channels.filesGitExec, (_event, cwd: unknown, args: unknown) => {
    if (!Array.isArray(args)) throw new Error("Git 参数必须是数组");
    return gitExec(string(cwd), args as string[]);
  });
  handle(channels.filesGitListBranches, (_event, cwd: unknown) => gitListBranches(string(cwd)));
  handle(channels.filesGitSwitchBranch, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "切换分支参数不对");
    if (obj.kind === "remote") {
      return gitSwitchBranch(string(cwd), { kind: "remote", ref: string(obj.ref) });
    }
    if (obj.kind !== undefined && obj.kind !== "local") {
      throw new Error("未知的切换分支类型");
    }
    return gitSwitchBranch(string(cwd), { kind: "local", name: string(obj.name) });
  });
  handle(channels.filesGitCreateBranch, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "新建分支参数不对");
    const startPoint = optionalString(obj.startPoint);
    const checkout = optionalBoolean(obj.checkout);
    return gitCreateBranch(string(cwd), {
      name: string(obj.name),
      ...(startPoint !== undefined ? { startPoint } : {}),
      ...(checkout !== undefined ? { checkout } : {}),
    });
  });
  handle(channels.filesGitOverview, (_event, cwd: unknown) => gitOverview(string(cwd)));
  handle(channels.filesGitLog, (_event, cwd: unknown, query: unknown) => {
    const obj = optionalRecord(query);
    const ref = optionalString(obj.ref);
    const search = optionalString(obj.search);
    const limit = typeof obj.limit === "number" ? obj.limit : undefined;
    const skip = typeof obj.skip === "number" ? obj.skip : undefined;
    return gitLog(string(cwd), {
      ...(ref !== undefined ? { ref } : {}),
      ...(search !== undefined ? { search } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(skip !== undefined ? { skip } : {}),
    });
  });
  handle(channels.filesGitCommitDetail, (_event, cwd: unknown, sha: unknown) =>
    gitCommitDetail(string(cwd), string(sha)),
  );
  handle(channels.filesGitUncommittedFiles, (_event, cwd: unknown) =>
    gitUncommittedFiles(string(cwd)),
  );
  handle(channels.filesGitFileDiff, (_event, cwd: unknown, target: unknown) => {
    const obj = record(target, "文件 Diff 参数不对");
    const kind = string(obj.kind);
    const path = string(obj.path);
    const oldPath = optionalString(obj.oldPath);
    const ignoreWhitespace = obj.ignoreWhitespace === true;
    if (kind === "commit") {
      return gitFileDiff(string(cwd), {
        kind: "commit",
        sha: string(obj.sha),
        path,
        ...(oldPath !== undefined ? { oldPath } : {}),
        ...(ignoreWhitespace ? { ignoreWhitespace: true } : {}),
      });
    }
    if (kind === "uncommitted") {
      const status = optionalString(obj.status);
      const scopeRaw = optionalString(obj.scope);
      const scope =
        scopeRaw === "all" || scopeRaw === "staged" || scopeRaw === "unstaged"
          ? scopeRaw
          : undefined;
      if (scopeRaw !== undefined && scope === undefined) {
        throw new Error("未知的未提交 Diff 范围");
      }
      return gitFileDiff(string(cwd), {
        kind: "uncommitted",
        path,
        ...(oldPath !== undefined ? { oldPath } : {}),
        ...(status !== undefined
          ? { status: status as import("../shared/api.ts").GitChangedFileStatus }
          : {}),
        ...(ignoreWhitespace ? { ignoreWhitespace: true } : {}),
        ...(scope !== undefined ? { scope } : {}),
      });
    }
    throw new Error("未知的 Diff 目标类型");
  });
  handle(channels.filesGitFetch, (_event, cwd: unknown, input: unknown) => {
    const obj = optionalRecord(input);
    const remote = optionalString(obj.remote);
    const prune = optionalBoolean(obj.prune);
    return gitFetch(string(cwd), {
      ...(remote !== undefined ? { remote } : {}),
      ...(prune !== undefined ? { prune } : {}),
    });
  });
  handle(channels.filesGitPull, (_event, cwd: unknown, input: unknown) => {
    const obj = optionalRecord(input);
    const modeRaw = optionalString(obj.mode);
    const mode =
      modeRaw === "merge" || modeRaw === "rebase" || modeRaw === "ff-only" ? modeRaw : undefined;
    if (modeRaw !== undefined && !mode) throw new Error("未知的拉取模式");
    const remote = optionalString(obj.remote);
    const branch = optionalString(obj.branch);
    return gitPull(string(cwd), {
      ...(mode !== undefined ? { mode } : {}),
      ...(remote !== undefined ? { remote } : {}),
      ...(branch !== undefined ? { branch } : {}),
    });
  });
  handle(channels.filesGitPush, (_event, cwd: unknown, input: unknown) => {
    const obj = optionalRecord(input);
    const remote = optionalString(obj.remote);
    const branch = optionalString(obj.branch);
    const setUpstream = optionalBoolean(obj.setUpstream);
    const forceWithLease = optionalBoolean(obj.forceWithLease);
    const tags = optionalBoolean(obj.tags);
    return gitPush(string(cwd), {
      ...(remote !== undefined ? { remote } : {}),
      ...(branch !== undefined ? { branch } : {}),
      ...(setUpstream !== undefined ? { setUpstream } : {}),
      ...(forceWithLease !== undefined ? { forceWithLease } : {}),
      ...(tags !== undefined ? { tags } : {}),
    });
  });
  handle(channels.filesGitUpdateBranch, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "更新分支参数不对");
    const modeRaw = optionalString(obj.mode);
    const mode =
      modeRaw === "merge" || modeRaw === "rebase" || modeRaw === "ff-only" ? modeRaw : undefined;
    if (modeRaw !== undefined && !mode) throw new Error("未知的更新模式");
    return gitUpdateBranch(string(cwd), {
      name: string(obj.name),
      ...(mode !== undefined ? { mode } : {}),
    });
  });
  handle(channels.filesGitDeleteBranch, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "删除分支参数不对");
    const kind = string(obj.kind);
    if (kind !== "local" && kind !== "remote") throw new Error("未知的分支类型");
    const force = optionalBoolean(obj.force);
    const deleteRemote = optionalBoolean(obj.deleteRemote);
    const remote = optionalString(obj.remote);
    return gitDeleteBranch(string(cwd), {
      kind,
      name: string(obj.name),
      ...(force !== undefined ? { force } : {}),
      ...(deleteRemote !== undefined ? { deleteRemote } : {}),
      ...(remote !== undefined ? { remote } : {}),
    });
  });
  handle(channels.filesGitRenameBranch, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "重命名分支参数不对");
    return gitRenameBranch(string(cwd), {
      oldName: string(obj.oldName),
      newName: string(obj.newName),
    });
  });
  handle(channels.filesGitMerge, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "合并参数不对");
    const noFf = optionalBoolean(obj.noFf);
    return gitMerge(string(cwd), {
      ref: string(obj.ref),
      ...(noFf !== undefined ? { noFf } : {}),
    });
  });
  handle(channels.filesGitRebase, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "变基参数不对");
    return gitRebase(string(cwd), { onto: string(obj.onto) });
  });
  handle(channels.filesGitOperation, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "操作状态参数不对");
    const action = string(obj.action);
    if (action !== "continue" && action !== "abort" && action !== "skip") {
      throw new Error("未知的操作控制动作");
    }
    return gitOperation(string(cwd), { action });
  });
  handle(channels.filesGitStage, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "暂存参数不对");
    const paths = optionalStringArray(obj.paths);
    const all = optionalBoolean(obj.all);
    return gitStage(string(cwd), {
      ...(paths !== undefined ? { paths } : {}),
      ...(all !== undefined ? { all } : {}),
    });
  });
  handle(channels.filesGitUnstage, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "取消暂存参数不对");
    const paths = optionalStringArray(obj.paths);
    const all = optionalBoolean(obj.all);
    return gitUnstage(string(cwd), {
      ...(paths !== undefined ? { paths } : {}),
      ...(all !== undefined ? { all } : {}),
    });
  });
  handle(channels.filesGitDiscard, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "丢弃改动参数不对");
    const paths = optionalStringArray(obj.paths);
    const all = optionalBoolean(obj.all);
    const includeUntracked = optionalBoolean(obj.includeUntracked);
    return gitDiscard(string(cwd), {
      ...(paths !== undefined ? { paths } : {}),
      ...(all !== undefined ? { all } : {}),
      ...(includeUntracked !== undefined ? { includeUntracked } : {}),
    });
  });
  handle(channels.filesGitCommit, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "提交参数不对");
    const amend = optionalBoolean(obj.amend);
    const stageAll = optionalBoolean(obj.stageAll);
    const push = optionalBoolean(obj.push);
    return gitCommit(string(cwd), {
      message: string(obj.message),
      ...(amend !== undefined ? { amend } : {}),
      ...(stageAll !== undefined ? { stageAll } : {}),
      ...(push !== undefined ? { push } : {}),
    });
  });
  handle(channels.filesGitCommitAction, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "提交操作参数不对");
    const action = string(obj.action);
    const sha = string(obj.sha);
    if (action === "checkout" || action === "cherry-pick" || action === "revert") {
      return gitCommitAction(string(cwd), { action, sha });
    }
    if (action === "reset") {
      const mode = string(obj.mode);
      if (mode !== "soft" && mode !== "mixed" && mode !== "hard") {
        throw new Error("未知的 Reset 模式");
      }
      return gitCommitAction(string(cwd), { action: "reset", sha, mode });
    }
    throw new Error("未知的提交操作类型");
  });
  handle(channels.filesGitTagAction, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "标签操作参数不对");
    const action = string(obj.action);
    const name = string(obj.name);
    if (action === "create") {
      const target = optionalString(obj.target);
      const message = optionalString(obj.message);
      const push = optionalBoolean(obj.push);
      return gitTagAction(string(cwd), {
        action: "create",
        name,
        ...(target !== undefined ? { target } : {}),
        ...(message !== undefined ? { message } : {}),
        ...(push !== undefined ? { push } : {}),
      });
    }
    if (action === "delete") {
      const deleteRemote = optionalBoolean(obj.deleteRemote);
      const remote = optionalString(obj.remote);
      return gitTagAction(string(cwd), {
        action: "delete",
        name,
        ...(deleteRemote !== undefined ? { deleteRemote } : {}),
        ...(remote !== undefined ? { remote } : {}),
      });
    }
    if (action === "push") {
      const remote = optionalString(obj.remote);
      return gitTagAction(string(cwd), {
        action: "push",
        name,
        ...(remote !== undefined ? { remote } : {}),
      });
    }
    throw new Error("未知的标签操作类型");
  });
  handle(channels.filesGitStashAction, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "储藏操作参数不对");
    const action = string(obj.action);
    if (action === "save") {
      const message = optionalString(obj.message);
      const includeUntracked = optionalBoolean(obj.includeUntracked);
      return gitStashAction(string(cwd), {
        action: "save",
        ...(message !== undefined ? { message } : {}),
        ...(includeUntracked !== undefined ? { includeUntracked } : {}),
      });
    }
    if (action === "apply" || action === "pop" || action === "drop") {
      return gitStashAction(string(cwd), { action, ref: string(obj.ref) });
    }
    if (action === "branch") {
      return gitStashAction(string(cwd), {
        action: "branch",
        ref: string(obj.ref),
        branchName: string(obj.branchName),
      });
    }
    throw new Error("未知的储藏操作类型");
  });
  handle(channels.filesGitCreateWorktree, (_event, cwd: unknown, input: unknown) => {
    const obj = record(input, "新建工作树参数不对");
    const createBranch = optionalBoolean(obj.createBranch);
    const startPoint = optionalString(obj.startPoint);
    return gitCreateWorktree(string(cwd), {
      path: string(obj.path),
      branch: string(obj.branch),
      ...(createBranch !== undefined ? { createBranch } : {}),
      ...(startPoint !== undefined ? { startPoint } : {}),
    });
  });

  // ---- 笔记 ----
  const parent = (value: unknown) => (value === null || value === undefined ? null : string(value));
  handle(channels.pagesTree, () => pages.tree());
  handle(channels.pagesSetIcon, (_event, id: unknown, icon: unknown) =>
    pages.setIcon(string(id), icon),
  );
  handle(channels.pagesReadExportImage, (_event, url: unknown) => readNoteExportImage(url));
  handle(
    channels.pagesExportFile,
    async (_event, title: unknown, format: unknown, content: unknown, assets: unknown) => {
      if (!mainWindow) throw new Error("窗口尚未就绪");
      return saveNoteExport(mainWindow, title, format, content, assets);
    },
  );
  handle(channels.pagesRead, (_event, id: unknown) => {
    const page = pages.read(string(id));
    // 界面打开一页时，顺手把它已经没人引用的附件清掉。清不成不影响打开。
    void pages.cleanAssets(page.id).catch(() => {});
    return page;
  });
  handle(channels.pagesCreate, (_event, input: unknown) => {
    const { parentId, title } = (input ?? {}) as { parentId?: unknown; title?: unknown };
    return pages.create({
      parentId: parent(parentId),
      title: title === undefined ? undefined : string(title),
    });
  });
  handle(channels.pagesSave, (_event, id: unknown, blocks: unknown) => {
    if (!Array.isArray(blocks)) throw new Error("笔记内容格式不对");
    return pages.save(string(id), blocks as NoteBlock[]);
  });
  handle(channels.pagesRename, (_event, id: unknown, title: unknown) => {
    if (typeof title !== "string") throw new Error("标题必须是字符串");
    return pages.rename(string(id), title);
  });
  handle(channels.pagesMove, (_event, id: unknown, parentId: unknown, index: unknown) =>
    pages.move(string(id), parent(parentId), typeof index === "number" ? index : undefined),
  );
  handle(channels.pagesRemove, (_event, id: unknown) => pages.remove(string(id)));
  handle(channels.pagesTrash, () => pages.trash());
  handle(channels.pagesRestore, (_event, id: unknown) => pages.restore(string(id)));
  handle(channels.pagesPurge, (_event, id: unknown) => pages.purge(string(id)));
  handle(channels.pagesSearch, (_event, query: unknown) => pages.search(string(query)));
  handle(channels.pagesBacklinks, (_event, id: unknown) => pages.backlinks(string(id)));
  handle(channels.pagesSaveAsset, (_event, id: unknown, fileName: unknown, bytes: unknown) => {
    if (!(bytes instanceof Uint8Array)) throw new Error("附件内容格式不对");
    return pages.saveAsset(string(id), string(fileName), bytes);
  });
  handle(channels.pagesReadAsset, (_event, id: unknown, fileName: unknown) =>
    pages.readAsset(string(id), string(fileName)),
  );

  // ---- 个人记忆 ----
  handle(channels.memoriesList, () => memories.list());
  handle(channels.memoriesSearch, (_event, query: unknown) => memories.search(string(query)));
  handle(channels.memoriesCreate, (_event, input: unknown) =>
    memories.create(parseMemoryCreateInput(input)),
  );
  handle(channels.memoriesUpdate, (_event, id: unknown, input: unknown) =>
    memories.update(string(id), parseMemoryUpdateInput(input)),
  );
  handle(channels.memoriesRemove, (_event, id: unknown) => memories.remove(string(id)));
  handle(channels.memoriesClear, () => memories.clear());
  handle(channels.memoriesGetSettings, () => memories.getSettings());
  handle(channels.memoriesSaveSettings, (_event, input: unknown) =>
    memories.saveSettings(parseMemorySettingsInput(input)),
  );

  // ---- 内置 Excalidraw 画布 ----
  handle(channels.canvasList, () => canvases.list());
  handle(channels.canvasRead, (_event, id: unknown) => canvases.read(string(id)));
  handle(channels.canvasCreate, (_event, title: unknown) =>
    canvases.create({ title: optionalString(title) }, "user"),
  );
  handle(channels.canvasSave, (_event, id: unknown, input: unknown) => {
    const obj = record(input, "画布保存参数格式不对");
    return canvases.save(
      string(id),
      {
        title: optionalString(obj.title),
        elements: Array.isArray(obj.elements) ? (obj.elements as Record<string, unknown>[]) : [],
        appState:
          obj.appState && typeof obj.appState === "object" && !Array.isArray(obj.appState)
            ? (obj.appState as Record<string, unknown>)
            : undefined,
        files:
          obj.files && typeof obj.files === "object" && !Array.isArray(obj.files)
            ? (obj.files as Record<string, unknown>)
            : undefined,
      },
      "user",
    );
  });
  handle(channels.canvasRename, (_event, id: unknown, title: unknown) =>
    canvases.rename(string(id), string(title), "user"),
  );
  handle(channels.canvasRemove, (_event, id: unknown) => canvases.remove(string(id)));

  handle(channels.usageGetQuota, () => {
    void usageQuota.refreshIfStale();
    return usageQuota.snapshot();
  });
  handle(channels.usageRefreshQuota, () => usageQuota.refresh());
  handle(channels.usageSummary, (_event, range: unknown, filter: unknown) => {
    const valid = usageRange(range);
    const obj = optionalRecord(filter);
    return usageStore.summary(valid, usageTracker.activeTasks(), {
      presetId: optionalString(obj.presetId),
      modelId: optionalString(obj.modelId),
    });
  });
  handle(channels.usageLogs, (_event, query: unknown) => {
    const obj = optionalRecord(query);
    return usageStore.recentTurns({
      range: obj.range === undefined ? "all" : usageRange(obj.range),
      presetId: optionalString(obj.presetId),
      modelId: optionalString(obj.modelId),
      limit: typeof obj.limit === "number" && Number.isFinite(obj.limit) ? obj.limit : undefined,
      offset:
        typeof obj.offset === "number" && Number.isFinite(obj.offset) ? obj.offset : undefined,
    });
  });
  handle(channels.usagePricing, () => listModelPrices());
  handle(channels.usageGetSettings, () => usageStore.getSettings());
  handle(channels.usageSaveSettings, (_event, input: unknown) => {
    const obj = record(input, "用量设置必须是对象");
    const saved = usageStore.saveSettings(obj);
    usageTray.setEnabled(saved.menuBarEnabled);
    if (saved.menuBarEnabled) usageQuota.startPolling();
    else usageQuota.stopPolling();
    return saved;
  });
  handle(channels.usageResizeTray, (_event, height: unknown) => {
    usageTray.setContentHeight(number(height));
  });
  handle(channels.usageOpenDetails, () => openMainRoute("/settings/coding/usage"));

  handle(channels.appOpenExternal, (_event, url: unknown) => {
    if (typeof url !== "string") throw new Error("链接必须是字符串");
    return openExternal(url);
  });
  handle(channels.appShowEmojiPanel, () => {
    if (process.platform !== "darwin" || !app.isEmojiPanelSupported()) {
      throw new Error("当前系统不支持 macOS 表情面板");
    }
    app.showEmojiPanel();
  });
  handle(channels.appSetTheme, (_event, theme: unknown) => {
    if (theme !== "system" && theme !== "light" && theme !== "dark") throw new Error("未知主题");
    nativeTheme.themeSource = theme satisfies ThemeSource;
  });
  handle(channels.appSetLocale, (_event, locale: unknown) => {
    if (!isLocalePreference(locale)) throw new Error("未知语言偏好");
    mainLocale.setPreference(locale);
  });
  handle(channels.notificationsShow, (_event, input: unknown) =>
    desktopNotifications.show(notificationInput(input)),
  );
  handle(channels.notificationsDismiss, (_event, target: unknown) => {
    const obj = optionalRecord(target);
    desktopNotifications.dismiss({
      tag: optionalString(obj.tag),
      sessionId: optionalString(obj.sessionId),
    });
  });
  handle(channels.notificationsOpenSettings, async () => {
    if (process.platform === "darwin") {
      await shell.openExternal(
        "x-apple.systempreferences:com.apple.Notifications-Settings.extension",
      );
    }
  });
  handle(channels.updaterState, () => appUpdater.getState());
  handle(channels.updaterCheck, () => appUpdater.check());
  handle(channels.updaterQuitAndInstall, () => appUpdater.quitAndInstall());

  // ---- 插件与 MCP ----
  handle(channels.mcpSnapshot, (_event, projectPath: unknown) =>
    mcpManager.snapshot(
      typeof projectPath === "string" && projectPath.trim() ? projectPath : undefined,
    ),
  );
  handle(channels.mcpSetBuiltinEnabled, (_event, id: unknown, enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("enabled 必须是布尔值");
    return mcpManager.setBuiltinEnabled(builtinMcpId(id), enabled);
  });
  handle(channels.mcpRestartBuiltin, (_event, id: unknown) =>
    mcpManager.restartBuiltin(builtinMcpId(id)),
  );
  handle(channels.mcpProbeBuiltin, (_event, id: unknown) =>
    mcpManager.probeBuiltin(builtinMcpId(id)),
  );
  handle(channels.mcpAddExternal, (_event, input: unknown) => mcpManager.addExternal(input));
  handle(channels.mcpUpdateExternal, (_event, id: unknown, input: unknown) =>
    mcpManager.updateExternal(string(id), input),
  );
  handle(channels.mcpSetExternalEnabled, (_event, id: unknown, enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("enabled 必须是布尔值");
    return mcpManager.setExternalEnabled(string(id), enabled);
  });
  handle(channels.mcpRemoveExternal, (_event, id: unknown) =>
    mcpManager.removeExternal(string(id)),
  );
  handle(channels.mcpImportExternals, (_event, inputs: unknown) => {
    if (!Array.isArray(inputs)) throw new Error("导入参数必须是数组");
    return mcpManager.importExternals(inputs);
  });
  handle(channels.mcpProbeExternal, (_event, id: unknown) => mcpManager.probeExternal(string(id)));
  handle(channels.mcpProbeCli, (_event, id: unknown, projectPath: unknown) =>
    mcpManager.probeCli(
      string(id),
      typeof projectPath === "string" && projectPath.trim() ? projectPath : undefined,
    ),
  );
  handle(channels.mcpProbeInput, (_event, input: unknown) => mcpManager.probeInput(input));
  handle(channels.mcpAuthorizeRemote, (_event, input: unknown) =>
    mcpManager.authorizeRemote(input),
  );
  handle(channels.mcpCancelAuthorize, (_event, url: unknown) => {
    mcpManager.cancelAuthorize(typeof url === "string" && url.trim() ? url : undefined);
  });
  handle(channels.mcpRevokeRemoteAuth, (_event, url: unknown) =>
    mcpManager.revokeRemoteAuth(string(url)),
  );

  // ---- Skills (~/.agents/skills/) ----
  handle(channels.skillsSnapshot, () => skillManager.snapshot());
  handle(channels.skillsRead, (_event, id: unknown) => skillManager.read(string(id)));
  handle(channels.skillsSetEnabled, (_event, id: unknown, enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("enabled 必须是布尔值");
    return skillManager.setEnabled(string(id), enabled);
  });
  handle(channels.skillsCreate, (_event, input: unknown) => skillManager.create(input));
  handle(channels.skillsPickImportSource, () => pickFolderDialog(mt("dialog.pickSkillFolder")));
  handle(channels.skillsInspectImportSource, (_event, sourcePath: unknown) =>
    skillManager.inspectImportSource(string(sourcePath)),
  );
  handle(channels.skillsImport, (_event, input: unknown) => skillManager.importSkill(input));
  handle(channels.skillsRemove, (_event, id: unknown) => skillManager.remove(string(id)));

  // ---- 上下文占用统计 ----
  handle(channels.contextBudgetSnapshot, (_event, projectPath: unknown) =>
    contextBudget.snapshot(optionalString(projectPath)),
  );

  // ---- 远程操控（127.0.0.1 网关 + cloudflared 隧道 + 防自动休眠） ----
  handle(channels.remoteSnapshot, () => remoteControl.snapshot());
  handle(channels.remoteProbeCloudflared, () => remoteControl.probeCloudflared());
  handle(channels.remoteSaveSettings, (_event, input: unknown) => {
    const obj = record(input, "远程操控配置参数不对");
    const apnsObj =
      obj.apns && typeof obj.apns === "object" && !Array.isArray(obj.apns)
        ? (obj.apns as Record<string, unknown>)
        : undefined;
    return remoteControl.saveSettings({
      ...(obj.enabled !== undefined ? { enabled: Boolean(obj.enabled) } : {}),
      ...(obj.preventSleep !== undefined ? { preventSleep: Boolean(obj.preventSleep) } : {}),
      ...(obj.port !== undefined ? { port: number(obj.port) } : {}),
      ...(obj.tunnelMode === "quick" || obj.tunnelMode === "named"
        ? { tunnelMode: obj.tunnelMode }
        : {}),
      ...(obj.namedTunnelHostname !== undefined
        ? { namedTunnelHostname: string(obj.namedTunnelHostname) }
        : {}),
      ...(obj.namedTunnelToken !== undefined
        ? { namedTunnelToken: string(obj.namedTunnelToken) }
        : {}),
      ...(apnsObj
        ? {
            apns: {
              ...(apnsObj.mode === "disabled" ||
              apnsObj.mode === "direct" ||
              apnsObj.mode === "relay"
                ? { mode: apnsObj.mode }
                : {}),
              ...(apnsObj.environment === "sandbox" || apnsObj.environment === "production"
                ? { environment: apnsObj.environment }
                : {}),
              ...(apnsObj.bundleId !== undefined ? { bundleId: string(apnsObj.bundleId) } : {}),
              ...(apnsObj.teamId !== undefined ? { teamId: string(apnsObj.teamId) } : {}),
              ...(apnsObj.keyId !== undefined ? { keyId: string(apnsObj.keyId) } : {}),
              ...(apnsObj.p8Key !== undefined ? { p8Key: string(apnsObj.p8Key) } : {}),
              ...(apnsObj.relayUrl !== undefined ? { relayUrl: string(apnsObj.relayUrl) } : {}),
              ...(apnsObj.relayToken !== undefined
                ? { relayToken: string(apnsObj.relayToken) }
                : {}),
              ...(apnsObj.notifyOnPermission !== undefined
                ? { notifyOnPermission: Boolean(apnsObj.notifyOnPermission) }
                : {}),
              ...(apnsObj.notifyOnTurnFinish !== undefined
                ? { notifyOnTurnFinish: Boolean(apnsObj.notifyOnTurnFinish) }
                : {}),
              ...(apnsObj.liveActivitiesEnabled !== undefined
                ? { liveActivitiesEnabled: Boolean(apnsObj.liveActivitiesEnabled) }
                : {}),
            },
          }
        : {}),
    });
  });
  handle(channels.remoteCreatePairingTicket, () => remoteControl.createPairingTicket());
  handle(channels.remoteRevokeDevice, (_event, deviceId: unknown) =>
    remoteControl.revokeDevice(string(deviceId)),
  );
  handle(channels.remoteTestPush, () => remoteControl.sendTestPush());
}

// 界面传来的参数都要检查类型，别信它。
function string(value: unknown): string {
  if (typeof value !== "string") throw new Error("参数必须是字符串");
  return value;
}

function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("参数必须是数字");
  return value;
}

function record(value: unknown, message = "参数必须是对象"): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(message);
  return value as Record<string, unknown>;
}

function optionalRecord(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  return record(value);
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  return string(value);
}

function optionalStringArray(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error("参数必须是字符串数组");
  }
  return value as string[];
}

function optionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new Error("参数必须是布尔值");
  return value;
}

function notificationKind(value: unknown): DesktopNotificationKind {
  if (
    value === "completed" ||
    value === "failed" ||
    value === "permission" ||
    value === "decision" ||
    value === "test"
  ) {
    return value;
  }
  throw new Error(`未知通知类型：${String(value)}`);
}

function notificationInput(value: unknown): DesktopNotificationInput {
  const obj = record(value, "通知参数必须是对象");
  const tag = optionalString(obj.tag);
  const subtitle = optionalString(obj.subtitle);
  const sessionId = optionalString(obj.sessionId);
  const isSessionActiveInUi = optionalBoolean(obj.isSessionActiveInUi);
  const silent = optionalBoolean(obj.silent);
  const force = optionalBoolean(obj.force);
  const oncePerTag = optionalBoolean(obj.oncePerTag);
  return {
    ...(tag !== undefined ? { tag } : {}),
    kind: notificationKind(obj.kind),
    title: string(obj.title),
    ...(subtitle !== undefined ? { subtitle } : {}),
    body: string(obj.body),
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(isSessionActiveInUi !== undefined ? { isSessionActiveInUi } : {}),
    ...(silent !== undefined ? { silent } : {}),
    ...(force !== undefined ? { force } : {}),
    ...(oncePerTag !== undefined ? { oncePerTag } : {}),
  };
}

function builtinMcpId(value: unknown): BuiltinMcpId {
  const id = string(value);
  if ((BUILTIN_MCP_IDS as readonly string[]).includes(id)) {
    return id as BuiltinMcpId;
  }
  throw new Error(`未知内置 MCP：${id}`);
}

function optionalPresetId(value: unknown): AgentPresetId | undefined {
  if (value === undefined || value === null) return undefined;
  const id = string(value);
  if (
    id !== "agy" &&
    id !== "grok" &&
    id !== "codex" &&
    id !== "claude" &&
    id !== "pi" &&
    id !== "custom"
  ) {
    throw new Error(`未知 Agent 预设：${id}`);
  }
  return id;
}

function permissionOutcome(value: unknown): RequestPermissionOutcome {
  const obj = record(value, "权限回复格式不对");
  if (obj.outcome === "cancelled") return { outcome: "cancelled" };
  if (obj.outcome === "selected" && typeof obj.optionId === "string" && obj.optionId.trim()) {
    return { outcome: "selected", optionId: obj.optionId };
  }
  throw new Error("权限回复必须是 selected 或 cancelled");
}

function aiTestFeature(value: unknown): AITestFeature {
  if (value === "notes" || value === "voice" || value === "screenshotTranslate") return value;
  throw new Error(`未知 AI 测试功能：${String(value)}`);
}

function aiProviderId(value: unknown): AIProviderId {
  if (typeof value === "string" && (AI_PROVIDER_IDS as readonly string[]).includes(value)) {
    return value as AIProviderId;
  }
  throw new Error(`未知 AI 服务商：${String(value)}`);
}

function optionalTargetLanguage(value: unknown): "auto" | "zh-CN" | "en" | "ja" | "ko" | undefined {
  if (value === undefined || value === null) return undefined;
  if (value === "auto" || value === "zh-CN" || value === "en" || value === "ja" || value === "ko") {
    return value;
  }
  throw new Error(`未知翻译目标语言：${String(value)}`);
}

function usageRange(value: unknown): UsageRange {
  if (value === "today" || value === "7d" || value === "30d" || value === "all") return value;
  throw new Error(`未知统计范围：${String(value)}`);
}

function browserRect(value: unknown): BrowserRect {
  const rect = value as Partial<BrowserRect> | null;
  if (typeof rect !== "object" || rect === null) throw new Error("位置参数不对");
  return {
    x: number(rect.x),
    y: number(rect.y),
    width: number(rect.width),
    height: number(rect.height),
  };
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  void app.whenReady().then(async () => {
    const refreshAppMenu = () => {
      Menu.setApplicationMenu(
        Menu.buildFromTemplate(
          buildAppMenuTemplate({
            appName: app.name,
            isMac: process.platform === "darwin",
            locale: mainLocale.getLocale(),
            onOpenSettings: () => openMainRoute("/settings/general"),
          }),
        ),
      );
    };
    refreshAppMenu();
    usageTray.setLocale(mainLocale.getLocale());
    mainLocale.subscribe((nextLocale) => {
      refreshAppMenu();
      usageTray.setLocale(nextLocale);
    });
    if (!rendererUrl) handleAppProtocol(rendererRoot);
    // 从 Finder 打开时没有 Homebrew 这些 PATH，先从登录 shell 读一次，Codex 和终端才找得到命令。
    if (app.isPackaged) await loadShellPath();
    // 主窗口允许复制文本和麦克风音频采集；剪贴板读取、摄像头、定位等权限仍拒绝。
    session.defaultSession.setPermissionRequestHandler(
      (contents, permission, callback, details) => {
        if (contents !== mainWindow?.webContents) {
          callback(false);
          return;
        }
        if (permission === "clipboard-sanitized-write") {
          callback(true);
          return;
        }
        if (permission === "media") {
          const mediaTypes =
            "mediaTypes" in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
          callback(mediaTypes.length > 0 && mediaTypes.every((type) => type === "audio"));
          return;
        }
        callback(false);
      },
    );
    session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => {
      if (contents !== mainWindow?.webContents) return false;
      if (permission === "clipboard-sanitized-write") return true;
      if (permission === "media") {
        const mediaType = "mediaType" in details ? details.mediaType : undefined;
        return mediaType === "audio" || mediaType === "unknown";
      }
      return false;
    });
    registerIpc();
    await screenshotManager.init();
    appUpdater.subscribe((state) => sendToUi(channels.updaterEvent, state));
    appUpdater.start();
    pages.subscribe((event) => sendToUi(channels.pagesEvent, event));
    memories.subscribe((event) => sendToUi(channels.memoriesEvent, event));
    canvases.subscribe((event) => sendToUi(channels.canvasEvent, event));
    usageStore.subscribe((event) => sendUsageEvent(event));
    usageTracker.subscribe((tasks) => sendUsageEvent({ kind: "activeTasksChanged", tasks }));
    usageQuota.subscribe((quota) => sendUsageEvent({ kind: "quotaUpdated", quota }));
    const initialUsageSettings = usageStore.getSettings();
    usageTray.setEnabled(initialUsageSettings.menuBarEnabled);
    if (initialUsageSettings.menuBarEnabled) {
      usageQuota.startPolling();
    }
    // 进废纸篓满 30 天的，启动时清掉。清不成不影响用。
    void pages.purgeExpired().catch((error) => console.error("清理笔记废纸篓失败：", error));
    mcpManager.subscribe((event) => sendToUi(channels.mcpEvent, event));
    skillManager.subscribe((event) => sendToUi(channels.skillsEvent, event));
    remoteControl.subscribe((event) => sendToUi(channels.remoteEvent, event));
    void mcpManager.startEnabledBuiltins();
    void remoteControl.startIfEnabled().catch((error) => {
      console.error("自动启动远程操控网关失败：", error);
    });
    // 与窗口加载并行预热 ACP Agent，减少打开 Coding 工作台时的握手等待。
    void agentCenter.connect().catch(() => {});
    createWindow();
  });

  app.on("activate", () => {
    if (mainWindow) mainWindow.show();
    else createWindow();
  });

  // macOS 下不能让最后一个窗口关闭或销毁时自动退出：
  // 自动更新安装阶段会先隐藏/销毁窗口再交给 Squirrel.Mac，如果没拦住 window-all-closed，
  // Electron 会抢在 Squirrel.Mac 拉完本地更新包前直接 app.quit()，导致重启更新失效。
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  // 退出前先把子进程停干净，再真正退出。
  app.on("before-quit", (event) => {
    if (cleanedUp) return;
    event.preventDefault();
    void prepareForQuit().finally(() => app.quit());
  });
}

const appUpdater = new AppUpdater({
  enabled: app.isPackaged && existsSync(join(process.resourcesPath, "app-update.yml")),
  currentVersion: app.getVersion(),
  disabledReason: () =>
    app.isPackaged ? mt("updater.disabledLocalBuild") : mt("updater.disabledDev"),
  prepareForInstall: async () => {
    await prepareForQuit();
  },
});

const QUIT_CLEANUP_TIMEOUT_MS = 1_500;

function prepareForQuit(): Promise<void> {
  quitting = true;
  if (!cleanupPromise) {
    cleanupPromise = (async () => {
      // 先同步收起窗口和菜单栏托盘图标，让 Cmd+Q / 菜单退出立刻响应，不再出现托盘先消失、窗口僵住几秒的割裂感。
      browsers.closeAll();
      for (const win of BrowserWindow.getAllWindows()) {
        if (win.isDestroyed()) continue;
        if (win.isFullScreen()) win.destroy();
        else win.hide();
      }
      usageTray.destroy();

      appUpdater.stop();
      notesAIJobs.cancelAll();
      voiceStreams.cancelAll();
      screenshotTranslateJobs.cancelAll();
      screenshotManager.destroy();
      globalShortcut.unregisterAll();
      desktopNotifications.closeAll();
      terminals.stopAll();
      fileWatchers.closeAll();
      usageQuota.stopPolling();
      usageStore.close();
      pages.close();
      memories.close();
      canvases.close();

      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          Promise.allSettled([
            mcpManager.stopAllBuiltins(),
            agentCenter.shutdown(),
            remoteControl.shutdown(),
          ]),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, QUIT_CLEANUP_TIMEOUT_MS);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      cleanedUp = true;
    })();
  }
  return cleanupPromise;
}
