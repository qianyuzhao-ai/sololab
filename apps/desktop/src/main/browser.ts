/**
 * Coding 工作台的内置浏览器：每个标签页是一个 WebContentsView（原生视图），叠在界面里浏览器面板的位置上。
 * 界面负责算位置、大小，这里只管创建、移动、导航和回传事件。
 *
 * 跟原来 Tauri 版的 Rust 代码（已删，在 git 历史里能找到）的规矩一样：
 * - 所有标签共用一个独立的持久化分区 persist:browser，登录状态重启后还在，跟 App 自己的数据完全分开；
 * - 不加预加载脚本，开沙箱，网页碰不到 window.sololab；
 * - 只开 http 和 https；网页要开新窗口时，交给界面开成新标签；
 * - 摄像头、定位、通知这些权限一律拒绝，只允许写剪贴板；
 * - 页面的报错（控制台 error、没接住的异常、加载失败）推给界面，可以一键填进 Codex 的输入框。
 */
import { connect } from "node:net";
import { type BrowserWindow, type Rectangle, session, shell, WebContentsView } from "electron";
import type { BrowserEvent, BrowserRect } from "../shared/api.ts";

const PARTITION = "persist:browser";
const ID = /^[A-Za-z0-9-]{1,64}$/;
/** 页面里点链接、跳转时允许的协议。about:blank、blob、data 是网页自己会用到的。 */
const NAVIGABLE = new Set(["http:", "https:", "about:", "blob:", "data:"]);

/** 只开 http、https。别的协议（file、javascript、自定义协议）一律拒绝。 */
export function parseUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("网址无效");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("只支持 http 和 https 网址");
  }
  return parsed.toString();
}

function toBounds({ x, y, width, height }: BrowserRect): Rectangle {
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  };
}

let sessionReady = false;

/** 浏览器分区的权限设置，只做一次。 */
function browserSession() {
  const browser = session.fromPartition(PARTITION);
  if (!sessionReady) {
    sessionReady = true;
    browser.setPermissionRequestHandler((_contents, permission, callback) =>
      callback(permission === "clipboard-sanitized-write"),
    );
    browser.setPermissionCheckHandler(
      (_contents, permission) => permission === "clipboard-sanitized-write",
    );
  }
  return browser;
}

export class Browsers {
  readonly #window: () => BrowserWindow | undefined;
  readonly #views = new Map<string, WebContentsView>();

  constructor(window: () => BrowserWindow | undefined) {
    this.#window = window;
  }

  open(id: string, url: string, rect: BrowserRect, onEvent: (event: BrowserEvent) => void): void {
    if (!ID.test(id)) throw new Error("标签页 id 无效");
    if (this.#views.has(id)) throw new Error("标签页已经存在");
    const window = this.#window();
    if (!window) throw new Error("窗口已关闭");
    const target = parseUrl(url);

    const view = new WebContentsView({
      webPreferences: {
        session: browserSession(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const contents = view.webContents;
    const load = (loading: boolean) => onEvent({ type: "load", url: contents.getURL(), loading });
    contents.on("did-start-loading", () => load(true));
    contents.on("did-stop-loading", () => load(false));
    contents.on("did-navigate-in-page", () => load(contents.isLoading()));
    contents.on("page-title-updated", (_event, title) => onEvent({ type: "title", title }));
    // 报错：没接住的异常在 Chromium 里也是一条 error 级别的控制台消息。
    contents.on("console-message", (details) => {
      if (details.level !== "error") return;
      onEvent({
        type: "consoleError",
        error: {
          message: details.message,
          ...(details.sourceId && { source: details.sourceId }),
          ...(details.lineNumber > 0 && { line: details.lineNumber }),
          pageUrl: contents.getURL(),
          at: Date.now(),
        },
      });
    });
    contents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
      // -3 是「已取消」：用户点了停止、或者又跳到别的地址，不算报错。
      if (code === -3) return;
      onEvent({
        type: "consoleError",
        error: {
          message: `${isMainFrame ? "页面" : "页面里的子框架"}加载失败：${description}（${code}）`,
          pageUrl: url,
          at: Date.now(),
        },
      });
    });
    contents.on("did-start-navigation", (details) => {
      if (details.isMainFrame && !details.isSameDocument) onEvent({ type: "consoleCleared" });
    });
    contents.on("will-navigate", (event, next) => {
      if (!NAVIGABLE.has(new URL(next).protocol)) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url: next }) => {
      onEvent({ type: "newTab", url: next });
      return { action: "deny" };
    });

    this.#views.set(id, view);
    window.contentView.addChildView(view);
    view.setBounds(toBounds(rect));
    void contents.loadURL(target).catch(() => {
      // 加载失败（比如本机服务还没起来）由页面自己显示错误，这里不用管。
    });
  }

  setBounds(id: string, rect: BrowserRect): void {
    this.#view(id).setBounds(toBounds(rect));
  }

  setVisible(id: string, visible: boolean): void {
    this.#view(id).setVisible(visible);
  }

  navigate(id: string, url: string): void {
    void this.#view(id)
      .webContents.loadURL(parseUrl(url))
      .catch(() => {});
  }

  /** 后退（-1）、前进（1）。 */
  go(id: string, delta: number): void {
    const history = this.#view(id).webContents.navigationHistory;
    if (delta < 0 && history.canGoBack()) history.goBack();
    if (delta > 0 && history.canGoForward()) history.goForward();
  }

  reload(id: string): void {
    this.#view(id).webContents.reload();
  }

  close(id: string): void {
    const view = this.#views.get(id);
    if (!view) return;
    this.#views.delete(id);
    this.#window()?.contentView.removeChildView(view);
    view.webContents.close();
  }

  closeAll(): void {
    for (const id of [...this.#views.keys()]) this.close(id);
  }

  /** 清掉内置浏览器的 cookie、缓存和网站数据。只清 persist:browser，不碰 App 自己的。 */
  async clearData(): Promise<void> {
    const browser = browserSession();
    await browser.clearStorageData();
    await browser.clearCache();
  }

  #view(id: string): WebContentsView {
    const view = this.#views.get(id);
    if (!view) throw new Error("标签页不存在");
    return view;
  }
}

/** 本机这个端口有没有服务在听。启动服务后用它等端口就绪。 */
export function portOpen(port: number): Promise<boolean> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const done = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(300, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** 用 Google Chrome 打开；没装 Chrome 就用系统默认浏览器。 */
export async function openInChrome(url: string): Promise<void> {
  const target = parseUrl(url);
  const { execFile } = await import("node:child_process");
  const opened = await new Promise<boolean>((resolve) =>
    execFile("/usr/bin/open", ["-a", "Google Chrome", target], (error) => resolve(!error)),
  );
  if (!opened) await shell.openExternal(target);
}
