/**
 * 预加载脚本：在界面加载前运行，把白名单里的方法挂到 `window.sololab`。
 * 窗口开了 sandbox 和 contextIsolation，界面拿不到 ipcRenderer，只能调这里给的方法。
 */

import { contextBridge, type IpcRendererEvent, ipcRenderer, webUtils } from "electron";
import {
  type AgentEvent,
  type AgentPastedImageInput,
  type AgentRequestOutcome,
  type BrowserControlEvent,
  type BrowserEvent,
  type CanvasEvent,
  channels,
  type DesktopApi,
  type DesktopNotificationClickEvent,
  type FileWatchEvent,
  type McpEvent,
  type MemoryEvent,
  type NotesAIEvent,
  type PagesEvent,
  type RemoteControlEvent,
  type ScreenshotSettings,
  type SkillEvent,
  type TerminalEvent,
  type UpdateState,
  type UsageEvent,
  unwrapAgentOutcome,
  type VoiceStreamEvent,
} from "../shared/api.ts";

/**
 * 调主进程。Electron 会把主进程抛的错包成「Error invoking remote method 'xxx': Error: 原因」，
 * 这里只留原因，界面直接显示就行。
 */
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    throw new Error(text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""));
  }
}

/** 调主进程 ACP 通道，使用 AgentRequestOutcome 保留结构化错误（如 -32000 认证错误）。 */
async function invokeAgent<T>(channel: string, ...args: unknown[]): Promise<T> {
  const outcome = await invoke<AgentRequestOutcome<T>>(channel, ...args);
  return unwrapAgentOutcome(outcome);
}

/** 订阅主进程推过来的事件，返回取消订阅的函数。 */
function on<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

/** 终端、浏览器标签各自的事件：主进程按 id 推过来，这里按 id 分给对应的回调。 */
function onFor<T>(channel: string, id: string, listener: (event: T) => void): () => void {
  return on<{ id: string; event: T }>(channel, (message) => {
    if (message.id === id) listener(message.event);
  });
}

/** 终端标签 id → 取消订阅。shell 退出或 stop 以后就不再收它的事件。 */
const terminals = new Map<string, () => void>();
const browsers = new Map<string, () => void>();
const noteAIListeners = new Map<string, () => void>();
const voiceStreamListeners = new Map<string, () => void>();

const api: DesktopApi = {
  ai: {
    settings: () => invoke(channels.aiSettings),
    saveSettings: (input) => invoke(channels.aiSaveSettings, input),
    clearProviderKey: (provider) => invoke(channels.aiClearProviderKey, provider),
    testConnection: (feature) => invoke(channels.aiTest, feature),
  },
  screenshot: {
    settings: () => invoke(channels.screenshotSettings),
    saveSettings: (input) => invoke(channels.screenshotSaveSettings, input),
    permissionStatus: () => invoke(channels.screenshotPermissionStatus),
    openPermissionSettings: () => invoke(channels.screenshotOpenPermissionSettings),
    start: (options) => invoke(channels.screenshotStart, options),
    getSession: (captureId, displayId) =>
      invoke(channels.screenshotGetSession, captureId, displayId),
    ready: (captureId, displayId) => invoke(channels.screenshotReady, captureId, displayId),
    claimDisplay: (captureId, displayId) =>
      invoke(channels.screenshotClaimDisplay, captureId, displayId),
    copyAndClose: (captureId, pngBytes) =>
      invoke(channels.screenshotCopyAndClose, captureId, pngBytes),
    saveImage: (captureId, pngBytes) => invoke(channels.screenshotSaveImage, captureId, pngBytes),
    cancel: (captureId) => invoke(channels.screenshotCancel, captureId),
    translate: (captureId, request) => invoke(channels.screenshotTranslate, captureId, request),
    cancelTranslate: (captureId) => invoke(channels.screenshotCancelTranslate, captureId),
    openSettings: (captureId, path) => invoke(channels.screenshotOpenSettings, captureId, path),
    onSettingsChanged: (listener) =>
      on<ScreenshotSettings>(channels.screenshotSettingsChanged, listener),
  },
  agent: {
    connect: (presetId) => invokeAgent(channels.agentConnect, presetId),
    status: () => invokeAgent(channels.agentStatus),
    restart: (presetId) => invokeAgent(channels.agentRestart, presetId),
    stderr: (presetId) => invoke(channels.agentStderr, presetId),
    listSessions: (params) => invokeAgent(channels.agentListSessions, params),
    newSession: (params) => invokeAgent(channels.agentNewSession, params),
    loadSession: (params) => invokeAgent(channels.agentLoadSession, params),
    forkSession: (params) => invokeAgent(channels.agentForkSession, params),
    closeSession: (params) => invokeAgent(channels.agentCloseSession, params),
    listArchivedSessions: () => invokeAgent(channels.agentListArchivedSessions),
    archiveSession: (params) => invokeAgent(channels.agentArchiveSession, params),
    unarchiveSession: (params) => invokeAgent(channels.agentUnarchiveSession, params),
    deleteSession: (params) => invokeAgent(channels.agentDeleteSession, params),
    listDeletedSessions: () => invokeAgent(channels.agentListDeletedSessions),
    purgeDeletedSessions: () => invokeAgent(channels.agentPurgeDeletedSessions),
    prompt: (params) => invokeAgent(channels.agentPrompt, params),
    cancel: (params) => invokeAgent(channels.agentCancel, params),
    setConfigOption: (params) => invokeAgent(channels.agentSetConfigOption, params),
    setMode: (params) => invokeAgent(channels.agentSetMode, params),
    respondPermission: (requestId, outcome) =>
      invoke(channels.agentRespondPermission, requestId, outcome),
    onEvents: (listener) => on<AgentEvent[]>(channels.agentEvents, listener),
    listSessionMeta: () => invokeAgent(channels.agentListSessionMeta),
    updateSessionMeta: (params) => invokeAgent(channels.agentUpdateSessionMeta, params),
    listProjects: () => invoke(channels.agentListProjects),
    addProject: (path) => invoke(channels.agentAddProject, path),
    removeProject: (path) => invoke(channels.agentRemoveProject, path),
    deleteProject: (params) => invokeAgent(channels.agentDeleteProject, params),
    pinProject: (path, pinned) => invoke(channels.agentPinProject, path, pinned),
    reorderProjects: (paths) => invoke(channels.agentReorderProjects, paths),
    projectGitMeta: (paths) => invoke(channels.agentProjectGitMeta, paths),
    pickProject: () => invoke(channels.agentPickProject),
    pickFolder: (title) => invoke(channels.agentPickFolder, title),
    pickAttachments: () => invoke(channels.agentPickAttachments),
    droppedAttachments: (files) =>
      invoke(
        channels.agentDroppedAttachments,
        files.map((file) => webUtils.getPathForFile(file)),
      ),
    pastedAttachments: async (files) => {
      if (files.length === 0) return [];
      const items: AgentPastedImageInput[] = await Promise.all(
        files.map(async (file): Promise<AgentPastedImageInput> => {
          let filePath = "";
          try {
            filePath = webUtils.getPathForFile(file);
          } catch {
            filePath = "";
          }
          if (filePath) {
            return { path: filePath, mimeType: file.type, name: file.name };
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          return { bytes, mimeType: file.type, name: file.name };
        }),
      );
      return invoke(channels.agentPastedAttachments, items);
    },
    pasteClipboardImages: () => invoke(channels.agentPasteClipboardImages),
    getConfig: () => invokeAgent(channels.agentGetConfig),
    saveConfig: (input) => invokeAgent(channels.agentSaveConfig, input),
    probeAgent: (presetId) => invokeAgent(channels.agentProbe, presetId),
  },
  notesAI: {
    async start(id, request, listener) {
      const off = onFor<NotesAIEvent>(channels.notesAIEvent, id, (event) => {
        listener(event);
        if (event.type === "end" || event.type === "error") {
          off();
          noteAIListeners.delete(id);
        }
      });
      noteAIListeners.set(id, off);
      try {
        await invoke(channels.notesAIStart, id, request);
      } catch (error) {
        off();
        noteAIListeners.delete(id);
        throw error;
      }
    },
    async cancel(id) {
      noteAIListeners.get(id)?.();
      noteAIListeners.delete(id);
      await invoke(channels.notesAICancel, id);
    },
    settings: () => invoke(channels.notesAISettings),
    testConnection: () => invoke(channels.notesAITest),
    saveSettings: (input) => invoke(channels.notesAISaveSettings, input),
  },
  terminal: {
    async start(id, cwd, cols, rows, onEvent) {
      terminals.get(id)?.();
      const off = onFor<TerminalEvent>(channels.terminalEvent, id, (event) => {
        if (event.type === "closed") {
          terminals.get(id)?.();
          terminals.delete(id);
        }
        onEvent(event);
      });
      terminals.set(id, off);
      try {
        await invoke(channels.terminalStart, id, cwd, cols, rows);
      } catch (error) {
        off();
        terminals.delete(id);
        throw error;
      }
    },
    write: (id, data) => invoke(channels.terminalWrite, id, data),
    resize: (id, cols, rows) => invoke(channels.terminalResize, id, cols, rows),
    async stop(id) {
      terminals.get(id)?.();
      terminals.delete(id);
      await invoke(channels.terminalStop, id);
    },
  },
  browser: {
    async open(id, url, rect, onEvent) {
      browsers.get(id)?.();
      const off = onFor<BrowserEvent>(channels.browserEvent, id, onEvent);
      browsers.set(id, off);
      try {
        await invoke(channels.browserOpen, id, url, rect);
      } catch (error) {
        off();
        browsers.delete(id);
        throw error;
      }
    },
    setBounds: (id, rect) => invoke(channels.browserSetBounds, id, rect),
    setVisible: (id, visible) => invoke(channels.browserSetVisible, id, visible),
    captureSnapshot: (id) => invoke(channels.browserCaptureSnapshot, id),
    navigate: (id, url) => invoke(channels.browserNavigate, id, url),
    go: (id, delta) => invoke(channels.browserGo, id, delta),
    reload: (id, ignoreCache) => invoke(channels.browserReload, id, ignoreCache === true),
    stop: (id) => invoke(channels.browserStop, id),
    setZoom: (id, factor) => invoke(channels.browserSetZoom, id, factor),
    setEmulation: (id, input) => invoke(channels.browserSetEmulation, id, input),
    toggleDevTools: (id) => invoke(channels.browserToggleDevTools, id),
    pickElement: (id) => invoke(channels.browserPickElement, id),
    cancelPickElement: (id) => invoke(channels.browserCancelPickElement, id),
    captureForChat: (id) => invoke(channels.browserCaptureForChat, id),
    async close(id) {
      browsers.get(id)?.();
      browsers.delete(id);
      await invoke(channels.browserClose, id);
    },
    clearData: (origin) => invoke(channels.browserClearData, origin),
    portOpen: (port) => invoke(channels.browserPortOpen, port),
    openInChrome: (url) => invoke(channels.browserOpenInChrome, url),
    onControl: (listener) => on<BrowserControlEvent>(channels.browserControl, listener),
  },
  files: {
    openWithApps: () => invoke(channels.filesOpenWithApps),
    openWith: (path, app) => invoke(channels.filesOpenWith, path, app),
    reveal: (path) => invoke(channels.filesReveal, path),
    readDirectory: (path) => invoke(channels.filesReadDirectory, path),
    readFile: (path) => invoke(channels.filesReadFile, path),
    writeFile: (path, dataBase64, options) =>
      invoke(channels.filesWriteFile, path, dataBase64, options),
    createDirectory: (path) => invoke(channels.filesCreateDirectory, path),
    watch: (watchId, path) => invoke(channels.filesWatch, watchId, path),
    unwatch: (watchId) => invoke(channels.filesUnwatch, watchId),
    onChanged: (listener) => on<FileWatchEvent>(channels.filesChanged, listener),
    searchFiles: (root, query) => invoke(channels.filesSearch, root, query),
    gitExec: (cwd, args) => invoke(channels.filesGitExec, cwd, args),
    gitListBranches: (cwd) => invoke(channels.filesGitListBranches, cwd),
    gitSwitchBranch: (cwd, input) => invoke(channels.filesGitSwitchBranch, cwd, input),
    gitCreateBranch: (cwd, input) => invoke(channels.filesGitCreateBranch, cwd, input),
    gitOverview: (cwd) => invoke(channels.filesGitOverview, cwd),
    gitLog: (cwd, query) => invoke(channels.filesGitLog, cwd, query),
    gitCommitDetail: (cwd, sha) => invoke(channels.filesGitCommitDetail, cwd, sha),
    gitUncommittedFiles: (cwd) => invoke(channels.filesGitUncommittedFiles, cwd),
    gitFileDiff: (cwd, target) => invoke(channels.filesGitFileDiff, cwd, target),
    gitFetch: (cwd, input) => invoke(channels.filesGitFetch, cwd, input),
    gitPull: (cwd, input) => invoke(channels.filesGitPull, cwd, input),
    gitPush: (cwd, input) => invoke(channels.filesGitPush, cwd, input),
    gitUpdateBranch: (cwd, input) => invoke(channels.filesGitUpdateBranch, cwd, input),
    gitDeleteBranch: (cwd, input) => invoke(channels.filesGitDeleteBranch, cwd, input),
    gitRenameBranch: (cwd, input) => invoke(channels.filesGitRenameBranch, cwd, input),
    gitMerge: (cwd, input) => invoke(channels.filesGitMerge, cwd, input),
    gitRebase: (cwd, input) => invoke(channels.filesGitRebase, cwd, input),
    gitOperation: (cwd, input) => invoke(channels.filesGitOperation, cwd, input),
    gitStage: (cwd, input) => invoke(channels.filesGitStage, cwd, input),
    gitUnstage: (cwd, input) => invoke(channels.filesGitUnstage, cwd, input),
    gitDiscard: (cwd, input) => invoke(channels.filesGitDiscard, cwd, input),
    gitCommit: (cwd, input) => invoke(channels.filesGitCommit, cwd, input),
    gitCommitAction: (cwd, input) => invoke(channels.filesGitCommitAction, cwd, input),
    gitTagAction: (cwd, input) => invoke(channels.filesGitTagAction, cwd, input),
    gitStashAction: (cwd, input) => invoke(channels.filesGitStashAction, cwd, input),
    gitCreateWorktree: (cwd, input) => invoke(channels.filesGitCreateWorktree, cwd, input),
  },
  pages: {
    tree: () => invoke(channels.pagesTree),
    read: (id) => invoke(channels.pagesRead, id),
    create: (input) => invoke(channels.pagesCreate, input),
    save: (id, blocks) => invoke(channels.pagesSave, id, blocks),
    rename: (id, title) => invoke(channels.pagesRename, id, title),
    setIcon: (id, icon) => invoke(channels.pagesSetIcon, id, icon),
    move: (id, parentId, index) => invoke(channels.pagesMove, id, parentId, index),
    remove: (id) => invoke(channels.pagesRemove, id),
    trash: () => invoke(channels.pagesTrash),
    restore: (id) => invoke(channels.pagesRestore, id),
    purge: (id) => invoke(channels.pagesPurge, id),
    search: (query) => invoke(channels.pagesSearch, query),
    backlinks: (id) => invoke(channels.pagesBacklinks, id),
    saveAsset: (id, fileName, bytes) => invoke(channels.pagesSaveAsset, id, fileName, bytes),
    readAsset: (id, fileName) => invoke(channels.pagesReadAsset, id, fileName),
    readExportImage: (url) => invoke(channels.pagesReadExportImage, url),
    exportFile: (title, format, content, assets) =>
      invoke(channels.pagesExportFile, title, format, content, assets),
    onEvent: (listener) => on<PagesEvent>(channels.pagesEvent, listener),
  },
  memories: {
    list: () => invoke(channels.memoriesList),
    search: (query) => invoke(channels.memoriesSearch, query),
    create: (input) => invoke(channels.memoriesCreate, input),
    update: (id, input) => invoke(channels.memoriesUpdate, id, input),
    remove: (id) => invoke(channels.memoriesRemove, id),
    clear: () => invoke(channels.memoriesClear),
    settings: () => invoke(channels.memoriesGetSettings),
    saveSettings: (input) => invoke(channels.memoriesSaveSettings, input),
    onEvent: (listener) => on<MemoryEvent>(channels.memoriesEvent, listener),
  },
  canvas: {
    list: () => invoke(channels.canvasList),
    read: (id) => invoke(channels.canvasRead, id),
    create: (title) => invoke(channels.canvasCreate, title),
    save: (id, input) => invoke(channels.canvasSave, id, input),
    rename: (id, title) => invoke(channels.canvasRename, id, title),
    remove: (id) => invoke(channels.canvasRemove, id),
    onEvent: (listener) => on<CanvasEvent>(channels.canvasEvent, listener),
  },
  usage: {
    getQuota: () => invoke(channels.usageGetQuota),
    refreshQuota: () => invoke(channels.usageRefreshQuota),
    summary: (range, filter) => invoke(channels.usageSummary, range, filter),
    logs: (query) => invoke(channels.usageLogs, query),
    pricing: () => invoke(channels.usagePricing),
    settings: () => invoke(channels.usageGetSettings),
    saveSettings: (input) => invoke(channels.usageSaveSettings, input),
    openDetails: () => invoke(channels.usageOpenDetails),
    resizeTray: (height) => invoke(channels.usageResizeTray, height),
    onEvent: (listener) => on<UsageEvent>(channels.usageEvent, listener),
  },
  voice: {
    settings: () => invoke(channels.voiceSettings),
    saveSettings: (input) => invoke(channels.voiceSaveSettings, input),
    testConnection: () => invoke(channels.voiceTest),
    requestMicrophonePermission: () => invoke(channels.voiceRequestMic),
    async startStream(id, listener) {
      voiceStreamListeners.get(id)?.();
      const off = onFor<VoiceStreamEvent>(channels.voiceStreamEvent, id, (event) => {
        listener(event);
        if (event.type === "session-done" || event.type === "error") {
          off();
          voiceStreamListeners.delete(id);
        }
      });
      voiceStreamListeners.set(id, off);
      try {
        await invoke(channels.voiceStreamStart, id);
      } catch (error) {
        off();
        voiceStreamListeners.delete(id);
        throw error;
      }
    },
    pushStreamAudio: (id, pcm16) => invoke(channels.voiceStreamAudio, id, pcm16),
    finishStream: (id) => invoke(channels.voiceStreamFinish, id),
    async cancelStream(id) {
      voiceStreamListeners.get(id)?.();
      voiceStreamListeners.delete(id);
      await invoke(channels.voiceStreamCancel, id);
    },
  },
  app: {
    showEmojiPanel: () => invoke(channels.appShowEmojiPanel),
    openExternal: (url) => invoke(channels.appOpenExternal, url),
    setTheme: (theme) => invoke(channels.appSetTheme, theme),
    setLocale: (locale) => invoke(channels.appSetLocale, locale),
    onNavigate: (listener) => on<string>(channels.appNavigate, listener),
  },
  notifications: {
    show: (input) => invoke(channels.notificationsShow, input),
    dismiss: (target) => invoke(channels.notificationsDismiss, target),
    openSettings: () => invoke(channels.notificationsOpenSettings),
    onClick: (listener) => on<DesktopNotificationClickEvent>(channels.notificationsClick, listener),
  },
  updater: {
    state: () => invoke(channels.updaterState),
    check: () => invoke(channels.updaterCheck),
    quitAndInstall: () => invoke(channels.updaterQuitAndInstall),
    onEvent: (listener) => on<UpdateState>(channels.updaterEvent, listener),
  },
  mcp: {
    snapshot: (projectPath) => invoke(channels.mcpSnapshot, projectPath),
    setBuiltinEnabled: (id, enabled) => invoke(channels.mcpSetBuiltinEnabled, id, enabled),
    restartBuiltin: (id) => invoke(channels.mcpRestartBuiltin, id),
    probeBuiltin: (id) => invoke(channels.mcpProbeBuiltin, id),
    addExternal: (input) => invoke(channels.mcpAddExternal, input),
    updateExternal: (id, input) => invoke(channels.mcpUpdateExternal, id, input),
    setExternalEnabled: (id, enabled) => invoke(channels.mcpSetExternalEnabled, id, enabled),
    removeExternal: (id) => invoke(channels.mcpRemoveExternal, id),
    importExternals: (inputs) => invoke(channels.mcpImportExternals, inputs),
    probeExternal: (id) => invoke(channels.mcpProbeExternal, id),
    probeCli: (id, projectPath) => invoke(channels.mcpProbeCli, id, projectPath),
    probeInput: (input) => invoke(channels.mcpProbeInput, input),
    authorizeRemote: (input) => invoke(channels.mcpAuthorizeRemote, input),
    cancelAuthorize: (url) => invoke(channels.mcpCancelAuthorize, url),
    revokeRemoteAuth: (url) => invoke(channels.mcpRevokeRemoteAuth, url),
    onEvent: (listener) => on<McpEvent>(channels.mcpEvent, listener),
  },
  skills: {
    snapshot: () => invoke(channels.skillsSnapshot),
    read: (id) => invoke(channels.skillsRead, id),
    setEnabled: (id, enabled) => invoke(channels.skillsSetEnabled, id, enabled),
    create: (input) => invoke(channels.skillsCreate, input),
    pickImportSource: () => invoke(channels.skillsPickImportSource),
    inspectImportSource: (sourcePath) => invoke(channels.skillsInspectImportSource, sourcePath),
    importSkill: (input) => invoke(channels.skillsImport, input),
    remove: (id) => invoke(channels.skillsRemove, id),
    onEvent: (listener) => on<SkillEvent>(channels.skillsEvent, listener),
  },
  contextBudget: {
    snapshot: (projectPath) => invoke(channels.contextBudgetSnapshot, projectPath),
  },
  remote: {
    snapshot: () => invoke(channels.remoteSnapshot),
    probeCloudflared: () => invoke(channels.remoteProbeCloudflared),
    saveSettings: (input) => invoke(channels.remoteSaveSettings, input),
    createPairingTicket: () => invoke(channels.remoteCreatePairingTicket),
    revokeDevice: (deviceId) => invoke(channels.remoteRevokeDevice, deviceId),
    testPush: () => invoke(channels.remoteTestPush),
    onEvent: (listener) => on<RemoteControlEvent>(channels.remoteEvent, listener),
  },
};

contextBridge.exposeInMainWorld("sololab", api);
