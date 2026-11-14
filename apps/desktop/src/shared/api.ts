import type {
  CenterEvent,
  InitializeResponse,
  RequestId,
  RequestOutcome,
  ServerReply,
} from "@sololab/codex-protocol";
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
export { isPageIcon } from "./page-icon.ts";

/**
 * 预加载脚本挂在 `window.sololab` 上的接口。界面只能通过它用本机能力，碰不到 Node。
 *
 * 只放类型，主进程、预加载脚本和界面（apps/web）共用这一份。
 * 加新接口时，三处要一起改：这里的类型、preload/index.ts、main 里对应的 ipcMain.handle。
 */

/** 固定版本的 Codex 在本机装没装。 */
export type CodexRuntimeStatus = { installed: boolean; version: string; downloadBytes: number };

export type CodexRuntimeProgress =
  | { stage: "downloading"; bytes: number }
  | { stage: "verifying" | "extracting" };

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

/** 内置浏览器推给界面的事件。 */
export type BrowserEvent =
  | { type: "load"; url: string; loading: boolean }
  | { type: "title"; title: string }
  /** 网页要开新窗口（target=_blank、window.open），交给界面开成新标签。 */
  | { type: "newTab"; url: string }
  | { type: "consoleError"; error: ConsoleError }
  /** 页面跳走了（不是页内跳转），之前的报错清空。 */
  | { type: "consoleCleared" };

/** 浏览器视图在窗口里的位置和大小，单位是 CSS 像素。 */
export type BrowserRect = { x: number; y: number; width: number; height: number };

export interface DesktopApi {
  notesAI: NotesAIPort & {
    settings(): Promise<NotesAISettings>;
    saveSettings(input: NotesAISettingsInput): Promise<NotesAISettings>;
    testConnection(): Promise<void>;
  };
  codex: {
    runtimeStatus(): Promise<CodexRuntimeStatus>;
    /** 下载、校验、解压固定版本的 Codex。进度通过回调报给界面。 */
    installRuntime(onProgress: (progress: CodexRuntimeProgress) => void): Promise<void>;
    /**
     * 下面四个就是 Codex 中心的 CodexCenterPort（packages/codex-protocol/src/center.ts），
     * 界面拿它构造 RemoteCodexClient。真正的 CodexClient 在主进程的 Codex 中心里。
     */
    /** 确保 app-server 在跑、握过手。并且从现在起把中心的事件推给这个页面。 */
    connect(): Promise<InitializeResponse>;
    request(method: string, params: unknown): Promise<RequestOutcome>;
    respond(id: RequestId, reply: ServerReply): Promise<void>;
    /** 中心的事件，一批一批来（通知每 16ms 合并一次）。 */
    onEvents(listener: (events: CenterEvent[]) => void): () => void;
    /** 重启 app-server，比如登录状态变了要让它重新读。 */
    restart(): Promise<void>;
    /** app-server 最近的 stderr，排查问题用。 */
    stderr(): Promise<string[]>;
    pickProject(): Promise<string | null>;
    /** 选一个文件夹，比如导入 Skill。title 显示在系统对话框上。 */
    pickFolder(title: string): Promise<string | null>;
    pickAttachments(): Promise<[path: string, kind: AttachmentKind][]>;
    droppedAttachments(files: File[]): Promise<[path: string, kind: AttachmentKind][]>;
    /** Codex 桌面端记的「不属于任何项目」的会话 id。 */
    listProjectlessThreads(): Promise<string[]>;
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
    navigate(id: string, url: string): Promise<void>;
    /** 后退（-1）、前进（1）。 */
    go(id: string, delta: -1 | 1): Promise<void>;
    reload(id: string): Promise<void>;
    close(id: string): Promise<void>;
    /** 清掉内置浏览器的 cookie、缓存和网站数据。 */
    clearData(): Promise<void>;
    /** 本机这个端口有没有服务在听。 */
    portOpen(port: number): Promise<boolean>;
    /** 用 Chrome 打开，没装就用系统默认浏览器。 */
    openInChrome(url: string): Promise<void>;
  };
  files: {
    /** 本机装了的「打开方式」应用。 */
    openWithApps(): Promise<string[]>;
    /** 用指定应用打开，app 为 null 时用系统默认的。 */
    openWith(path: string, app: string | null): Promise<void>;
    /** 在 Finder 里选中。 */
    reveal(path: string): Promise<void>;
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
  app: {
    /** 打开系统表情面板，字符会插入界面当前聚焦的输入框。 */
    showEmojiPanel(): Promise<void>;
    /** 用系统浏览器打开链接，只接受 http 和 https。 */
    openExternal(url: string): Promise<void>;
    /** 让窗口外观（红绿灯等）跟界面的深浅色一致。 */
    setTheme(theme: ThemeSource): Promise<void>;
  };
}

/** IPC 频道名。只在主进程和预加载脚本里用。 */
export const channels = {
  notesAISettings: "notes-ai:settings",
  notesAITest: "notes-ai:test",
  notesAIStart: "notes-ai:start",
  notesAICancel: "notes-ai:cancel",
  notesAIEvent: "notes-ai:event",
  notesAISaveSettings: "notes-ai:save-settings",
  codexRuntimeStatus: "codex:runtime-status",
  codexInstallRuntime: "codex:install-runtime",
  codexInstallProgress: "codex:install-progress",
  codexConnect: "codex:connect",
  codexRequest: "codex:request",
  codexRespond: "codex:respond",
  codexEvents: "codex:events",
  codexRestart: "codex:restart",
  codexStderr: "codex:stderr",
  codexPickProject: "codex:pick-project",
  codexPickFolder: "codex:pick-folder",
  codexPickAttachments: "codex:pick-attachments",
  codexDroppedAttachments: "codex:dropped-attachments",
  codexProjectlessThreads: "codex:projectless-threads",
  terminalStart: "terminal:start",
  terminalWrite: "terminal:write",
  terminalResize: "terminal:resize",
  terminalStop: "terminal:stop",
  terminalEvent: "terminal:event",
  browserOpen: "browser:open",
  browserSetBounds: "browser:set-bounds",
  browserSetVisible: "browser:set-visible",
  browserNavigate: "browser:navigate",
  browserGo: "browser:go",
  browserReload: "browser:reload",
  browserClose: "browser:close",
  browserClearData: "browser:clear-data",
  browserPortOpen: "browser:port-open",
  browserOpenInChrome: "browser:open-in-chrome",
  browserEvent: "browser:event",
  filesOpenWithApps: "files:open-with-apps",
  filesOpenWith: "files:open-with",
  filesReveal: "files:reveal",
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
  appOpenExternal: "app:open-external",
  appShowEmojiPanel: "app:show-emoji-panel",
  appSetTheme: "app:set-theme",
} as const;
