/**
 * SoloLab 的 Mac App（Electron 版）主进程。
 *
 * 界面就是 apps/web 的 React 页面。主进程负责窗口和本机能力：
 * Codex 中心（codex-center.ts）在这里，界面经 IPC 用它；
 * 终端（terminal.ts）、内置浏览器（browser.ts）、文件操作（files.ts）、笔记（notes-vault.ts）也在这里。
 */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { type RequestId, type ServerReply, serializeError } from "@sololab/codex-protocol";
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  nativeTheme,
  session,
  shell,
} from "electron";
import {
  type AttachmentKind,
  type BrowserRect,
  channels,
  type NoteBlock,
  type ThemeSource,
} from "../shared/api.ts";
import type { NotesAIRequest } from "../shared/notes-ai.ts";
import { setAppIdentity } from "./app-identity.ts";
import { Browsers, openInChrome, portOpen } from "./browser.ts";
import { CodexCenter } from "./codex-center.ts";
import { CodexRuntime } from "./codex-runtime.ts";
import { EventBatcher } from "./event-batcher.ts";
import { openWith, openWithApps, reveal } from "./files.ts";
import { checkNotesAI } from "./notes-ai-check.ts";
import { NotesAIJobs } from "./notes-ai-jobs.ts";
import { NotesAIKeychain } from "./notes-ai-keychain.ts";
import { notesAIModel } from "./notes-ai-model.ts";
import { NotesAISettingsStore } from "./notes-ai-settings.ts";
import { NotesMcp, withNotesMcp } from "./notes-mcp.ts";
import { NotesVault } from "./notes-vault.ts";
import {
  APP_URL,
  handleAppProtocol,
  isAppProtocolUrl,
  registerAppScheme,
} from "./renderer-protocol.ts";
import { loadShellPath } from "./shell-path.ts";
import { Terminals } from "./terminal.ts";
import { ThreadOrigins } from "./thread-origins.ts";

// 先定名字和数据目录（开发版叫 SoloLab Dev），下面用到 userData 的地方才拿到对的路径。
setAppIdentity();
const notesAISettings = new NotesAISettingsStore(
  join(app.getPath("userData"), "notes-ai.json"),
  new NotesAIKeychain(`${app.getName()}.notes-ai`),
);
const notesAIJobs = new NotesAIJobs(async () => notesAIModel(await notesAISettings.credentials()));
let testingNotesAI = false;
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

/** 笔记库。删除一律移到废纸篓，删错了还能找回来。 */
const notes = new NotesVault(join(app.getPath("userData"), "notes.json"), {
  trash: (path) => shell.trashItem(path),
});
/** 给 agent 用的笔记服务（MCP）。开发版和正式版可能同时开着，各用各的端口。 */
const notesMcp = new NotesMcp(() => notes.center());
const NOTES_MCP_PORT = app.isPackaged ? 47821 : 47822;
/** 笔记服务的地址。app ready 以后才开始听；没起来就是 undefined，Codex 照常能用，只是没有笔记工具。 */
let notesMcpUrl: Promise<string | undefined> = Promise.resolve(undefined);

const runtime = new CodexRuntime(join(app.getPath("appData"), "app.sololab.desktop", "codex"));
const codex = new CodexCenter({
  launch: async () => withNotesMcp(await runtime.launch(), await notesMcpUrl),
  clientInfo: { name: "sololab", title: "SoloLab", version: app.getVersion() },
  origins: new ThreadOrigins(join(app.getPath("userData"), "codex-thread-origins.json")),
});

/** 中心的事件攒一帧再发给界面。 */
const batcher = new EventBatcher((events) => {
  const contents = mainWindow?.webContents;
  if (contents && !contents.isDestroyed()) contents.send(channels.codexEvents, events);
});
/** 界面这边的订阅。页面每次（重新）连接都换一个新的，中心会补发还没回答的审批。 */
let unsubscribeUi: (() => void) | undefined;

const terminals = new Terminals();
const browsers = new Browsers(() => mainWindow);
/** 给界面推事件。窗口没了就算了。 */
function sendToUi(channel: string, message: unknown) {
  const contents = mainWindow?.webContents;
  if (contents && !contents.isDestroyed()) contents.send(channel, message);
}

function attachUi() {
  unsubscribeUi?.();
  batcher.clear();
  unsubscribeUi = codex.subscribe((event) => batcher.push(event));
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
    trafficLightPosition: { x: 14, y: 15 },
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
    mainWindow = undefined;
  });
  window.webContents.on("render-process-gone", () => notesAIJobs.cancelAll());
  window.webContents.on("did-start-navigation", (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) notesAIJobs.cancelAll();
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

/** 只认主窗口自己的页面发来的请求，别的（比如以后的内置浏览器）一律拒绝。 */
function handle<A extends unknown[], R>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: A) => R,
) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    if (
      !mainWindow ||
      event.sender !== mainWindow.webContents ||
      !frame ||
      frame !== event.sender.mainFrame ||
      !isAppUrl(frame.url)
    ) {
      throw new Error("拒绝来自未知页面的请求");
    }
    return handler(event, ...(args as A));
  });
}

function registerIpc() {
  handle(channels.notesAITest, async () => {
    if (testingNotesAI) throw new Error("连接测试正在进行");
    testingNotesAI = true;
    try {
      await checkNotesAI(notesAIModel(await notesAISettings.credentials()));
    } finally {
      testingNotesAI = false;
    }
  });
  handle(channels.notesAIStart, (event, id: string, request: NotesAIRequest) => {
    notesAIJobs.start(id, request, (value) => {
      if (!event.sender.isDestroyed())
        event.sender.send(channels.notesAIEvent, { id, event: value });
    });
  });
  handle(channels.notesAICancel, (_event, id: string) => notesAIJobs.cancel(id));
  handle(channels.notesAISettings, () => notesAISettings.load());
  handle(channels.notesAISaveSettings, (_event, input: unknown) => notesAISettings.save(input));
  handle(channels.codexRuntimeStatus, () => runtime.status());
  handle(channels.codexInstallRuntime, (event) =>
    runtime.install((progress) => event.sender.send(channels.codexInstallProgress, progress)),
  );
  handle(channels.codexConnect, async () => {
    attachUi();
    return codex.ready();
  });
  handle(channels.codexRequest, async (_event, method: unknown, params: unknown) => {
    if (typeof method !== "string") throw new Error("Codex 方法名必须是字符串");
    try {
      const result = await codex.request(method, params, "user");
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: serializeError(error) };
    } finally {
      // 先把攒着的通知发出去，再回结果，界面看到的顺序跟 app-server 发的一样。
      batcher.flush();
    }
  });
  handle(channels.codexRespond, (_event, id: unknown, reply: unknown) => {
    if (typeof id !== "string" && typeof id !== "number") throw new Error("请求 id 不对");
    if (typeof reply !== "object" || reply === null) throw new Error("回复格式不对");
    codex.respond(id as RequestId, reply as ServerReply);
  });
  handle(channels.codexRestart, async () => {
    await codex.restart();
  });
  handle(channels.codexStderr, () => codex.stderr());
  handle(channels.codexPickProject, async () => {
    const window = mainWindow;
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: "选择 Coding 项目目录",
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  handle(channels.codexPickFolder, async (_event, title: unknown) => {
    const window = mainWindow;
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: typeof title === "string" ? title : undefined,
      properties: ["openDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  handle(channels.codexPickAttachments, async () => {
    const window = mainWindow;
    if (!window) return [];
    const result = await dialog.showOpenDialog(window, {
      properties: ["openFile", "openDirectory", "multiSelections"],
    });
    if (result.canceled) return [];
    const { stat } = await import("node:fs/promises");
    return Promise.all(
      result.filePaths.map(async (path): Promise<[string, AttachmentKind]> => {
        const info = await stat(path);
        if (info.isDirectory()) return [path, "folder"];
        return [path, /\.(png|jpe?g|webp|gif)$/i.test(path) ? "image" : "file"];
      }),
    );
  });
  handle(channels.codexProjectlessThreads, async () => {
    let raw: string;
    try {
      raw = await readFile(join(homedir(), ".codex", ".codex-global-state.json"), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new Error("无法读取本机 Codex 会话归属");
    }
    try {
      const ids = JSON.parse(raw)["projectless-thread-ids"] ?? [];
      return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
    } catch {
      throw new Error("无法解析本机 Codex 会话归属");
    }
  });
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
  handle(channels.browserNavigate, (_event, id: unknown, url: unknown) =>
    browsers.navigate(string(id), string(url)),
  );
  handle(channels.browserGo, (_event, id: unknown, delta: unknown) =>
    browsers.go(string(id), number(delta)),
  );
  handle(channels.browserReload, (_event, id: unknown) => browsers.reload(string(id)));
  handle(channels.browserClose, (_event, id: unknown) => browsers.close(string(id)));
  handle(channels.browserClearData, () => browsers.clearData());
  handle(channels.browserPortOpen, (_event, port: unknown) => portOpen(number(port)));
  handle(channels.browserOpenInChrome, (_event, url: unknown) => openInChrome(string(url)));

  // ---- 文件 ----
  handle(channels.filesOpenWithApps, () => openWithApps());
  handle(channels.filesOpenWith, (_event, path: unknown, app: unknown) =>
    openWith(string(path), app === null ? null : string(app)),
  );
  handle(channels.filesReveal, (_event, path: unknown) => reveal(string(path)));

  // ---- 笔记 ----
  handle(channels.notesVault, () => notes.root());
  handle(channels.notesPickVault, async () => {
    const window = mainWindow;
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: "选择笔记库文件夹",
      message: "笔记会存在这个文件夹里。可以选网盘里的文件夹，方便备份。",
      properties: ["openDirectory", "createDirectory"],
    });
    const root = result.canceled ? undefined : result.filePaths[0];
    if (!root) return null;
    await notes.open(root);
    return root;
  });
  handle(channels.notesTree, async () => (await notes.center()).tree());
  handle(channels.notesRead, async (_event, path: unknown) => {
    const center = await notes.center();
    const note = await center.read(string(path));
    // 界面打开一篇笔记时，顺手把它已经没人引用的附件清掉。清不成不影响打开。
    void center.cleanAssets(note.path).catch(() => {});
    return note;
  });
  handle(channels.notesCreate, async (_event, input: unknown) => {
    const { folder, title } = (input ?? {}) as { folder?: unknown; title?: unknown };
    return (await notes.center()).create({
      folder: folder === undefined ? undefined : string(folder),
      title: title === undefined ? undefined : string(title),
    });
  });
  handle(channels.notesSave, async (_event, path: unknown, blocks: unknown) => {
    if (!Array.isArray(blocks)) throw new Error("笔记内容格式不对");
    return (await notes.center()).save(string(path), blocks as NoteBlock[]);
  });
  handle(channels.notesRename, async (_event, path: unknown, title: unknown) =>
    (await notes.center()).rename(string(path), string(title)),
  );
  handle(channels.notesRemove, async (_event, path: unknown) =>
    (await notes.center()).remove(string(path)),
  );
  handle(channels.notesMove, async (_event, path: unknown, folder: unknown) =>
    (await notes.center()).move(string(path), string(folder)),
  );
  handle(channels.notesCreateFolder, async (_event, path: unknown) =>
    (await notes.center()).createFolder(string(path)),
  );
  handle(channels.notesRenameFolder, async (_event, path: unknown, name: unknown) =>
    (await notes.center()).renameFolder(string(path), string(name)),
  );
  handle(channels.notesMoveFolder, async (_event, path: unknown, folder: unknown) =>
    (await notes.center()).moveFolder(string(path), string(folder)),
  );
  handle(channels.notesRemoveFolder, async (_event, path: unknown) =>
    (await notes.center()).removeFolder(string(path)),
  );
  handle(channels.notesSearch, async (_event, query: unknown) =>
    (await notes.center()).search(string(query)),
  );
  handle(
    channels.notesSaveAsset,
    async (_event, path: unknown, fileName: unknown, bytes: unknown) => {
      if (!(bytes instanceof Uint8Array)) throw new Error("附件内容格式不对");
      return (await notes.center()).saveAsset(string(path), string(fileName), bytes);
    },
  );
  handle(channels.notesReadAsset, async (_event, path: unknown, fileName: unknown) =>
    (await notes.center()).readAsset(string(path), string(fileName)),
  );

  handle(channels.appOpenExternal, (_event, url: unknown) => {
    if (typeof url !== "string") throw new Error("链接必须是字符串");
    return openExternal(url);
  });
  handle(channels.appSetTheme, (_event, theme: unknown) => {
    if (theme !== "system" && theme !== "light" && theme !== "dark") throw new Error("未知主题");
    nativeTheme.themeSource = theme satisfies ThemeSource;
  });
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
    if (!rendererUrl) handleAppProtocol(rendererRoot);
    // 从 Finder 打开时没有 Homebrew 这些 PATH，先从登录 shell 读一次，Codex 和终端才找得到命令。
    if (app.isPackaged) await loadShellPath();
    // 主窗口允许复制文本；剪贴板读取、摄像头、定位等权限仍拒绝。
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) =>
      callback(contents === mainWindow?.webContents && permission === "clipboard-sanitized-write"),
    );
    session.defaultSession.setPermissionCheckHandler(
      (contents, permission) =>
        contents === mainWindow?.webContents && permission === "clipboard-sanitized-write",
    );
    registerIpc();
    notes.subscribe((event) => sendToUi(channels.notesEvent, event));
    notesMcpUrl = notesMcp.start(NOTES_MCP_PORT).catch((error) => {
      console.error("笔记的 MCP 服务没起来：", error);
      return undefined;
    });
    createWindow();
  });

  app.on("activate", () => {
    if (mainWindow) mainWindow.show();
    else createWindow();
  });

  // 退出前先把 Codex 停干净，再真正退出。
  app.on("before-quit", (event) => {
    if (quitting) return;
    quitting = true;
    event.preventDefault();
    terminals.stopAll();
    browsers.closeAll();
    void notesMcp.stop();
    notes.close();
    void codex.shutdown().finally(() => app.quit());
  });
}
