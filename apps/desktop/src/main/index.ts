/**
 * SoloLab 的 Mac App（Electron 版）主进程。
 *
 * 界面就是 apps/web 的 React 页面。主进程负责窗口和本机能力：
 * Codex 中心（codex-center.ts）在这里，界面经 IPC 用它；
 * 终端、内置浏览器、文件操作在第 4 块从 Tauri 版搬过来。
 */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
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
import { type AttachmentKind, channels, type ThemeSource } from "../shared/api.ts";
import { CodexCenter } from "./codex-center.ts";
import { CodexRuntime } from "./codex-runtime.ts";
import { EventBatcher } from "./event-batcher.ts";
import { ThreadOrigins } from "./thread-origins.ts";

/** 开发时界面由 apps/web 的 Vite 提供（pnpm dev:electron 会设这个变量）。 */
const rendererUrl = process.env.SOLOLAB_RENDERER_URL;

let mainWindow: BrowserWindow | undefined;
let quitting = false;

const runtime = new CodexRuntime(join(app.getPath("appData"), "app.sololab.desktop", "codex"));
const codex = new CodexCenter({
  launch: () => runtime.launch(),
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
    mainWindow = undefined;
  });

  if (rendererUrl) void window.loadURL(rendererUrl);
  else void window.loadFile(join(import.meta.dirname, "../renderer/index.html"));
}

function isAppUrl(url: string): boolean {
  if (rendererUrl) return new URL(url).origin === new URL(rendererUrl).origin;
  return url.startsWith("file://");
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
  handle(channels.appOpenExternal, (_event, url: unknown) => {
    if (typeof url !== "string") throw new Error("链接必须是字符串");
    return openExternal(url);
  });
  handle(channels.appSetTheme, (_event, theme: unknown) => {
    if (theme !== "system" && theme !== "light" && theme !== "dark") throw new Error("未知主题");
    nativeTheme.themeSource = theme satisfies ThemeSource;
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName("SoloLab");
  app.on("second-instance", () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  void app.whenReady().then(() => {
    // 应用自己的页面不需要摄像头、定位、通知这些权限，一律拒绝。
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
      callback(false),
    );
    registerIpc();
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
    void codex.shutdown().finally(() => app.quit());
  });
}
