/**
 * Coding 工作台用到的本机能力，都经 Mac App（Electron）预加载脚本挂的 `window.sololab` 调主进程。
 * 页面里统一调这里的函数，不直接碰 `window.sololab`。
 */
import type {
  AttachmentKind,
  BrowserEvent,
  BrowserRect,
  CodexRuntimeProgress,
  CodexRuntimeStatus,
  TerminalEvent,
} from "@sololab/desktop/api";
import { desktop } from "./platform.ts";
import type { Preferences } from "./preferences.ts";

// ---- Codex ----

export function codexRuntimeStatus(): Promise<CodexRuntimeStatus> {
  return desktop().codex.runtimeStatus();
}

export function installCodexRuntime(
  onProgress: (progress: CodexRuntimeProgress) => void,
): Promise<void> {
  return desktop().codex.installRuntime(onProgress);
}

export function pickProject(): Promise<string | null> {
  return desktop().codex.pickProject();
}

/** 选一个文件夹，取消时是 null。 */
export function pickFolder(title: string): Promise<string | null> {
  return desktop().codex.pickFolder(title);
}

export function pickAttachments(): Promise<[path: string, kind: AttachmentKind][]> {
  return desktop().codex.pickAttachments();
}

export function droppedAttachments(files: File[]): Promise<[path: string, kind: AttachmentKind][]> {
  return desktop().codex.droppedAttachments(files);
}

export function listProjectlessThreads(): Promise<string[]> {
  return desktop().codex.listProjectlessThreads();
}

// ---- 窗口和系统 ----

/** 用系统浏览器打开链接。 */
export function openExternal(url: string): Promise<void> {
  return desktop().app.openExternal(url);
}

/** 让窗口外观（红绿灯、标题栏）跟界面的深浅色一致。 */
export function syncWindowTheme(theme: Preferences["theme"]): Promise<void> {
  return desktop().app.setTheme(theme);
}

// ---- 终端 ----

export type { TerminalEvent };

export function terminalStart(
  id: string,
  cwd: string,
  cols: number,
  rows: number,
  onEvent: (event: TerminalEvent) => void,
): Promise<void> {
  return desktop().terminal.start(id, cwd, cols, rows, onEvent);
}

export function terminalWrite(id: string, data: string | Uint8Array): Promise<void> {
  return desktop().terminal.write(id, data);
}

export function terminalResize(id: string, cols: number, rows: number): Promise<void> {
  return desktop().terminal.resize(id, cols, rows);
}

export function terminalStop(id: string): Promise<void> {
  return desktop().terminal.stop(id);
}

// ---- 内置浏览器 ----

export function browserOpen(
  id: string,
  url: string,
  rect: BrowserRect,
  onEvent: (event: BrowserEvent) => void,
): Promise<void> {
  return desktop().browser.open(id, url, rect, onEvent);
}

export function browserSetBounds(id: string, rect: BrowserRect): Promise<void> {
  return desktop().browser.setBounds(id, rect);
}

export function browserSetVisible(id: string, visible: boolean): Promise<void> {
  return desktop().browser.setVisible(id, visible);
}

export function browserNavigate(id: string, url: string): Promise<void> {
  return desktop().browser.navigate(id, url);
}

export function browserGo(id: string, delta: -1 | 1): Promise<void> {
  return desktop().browser.go(id, delta);
}

export function browserReload(id: string): Promise<void> {
  return desktop().browser.reload(id);
}

export function browserClose(id: string): Promise<void> {
  return desktop().browser.close(id);
}

/** 清掉内置浏览器的 cookie 和网站数据（整个浏览器分区，不碰 App 自己的数据）。 */
export function browserClearData(): Promise<void> {
  return desktop().browser.clearData();
}

/** 本机这个端口有没有服务在听。查不了就当没有。 */
export function portOpen(port: number): Promise<boolean> {
  return desktop()
    .browser.portOpen(port)
    .catch(() => false);
}

export function openInChrome(url: string): Promise<void> {
  return desktop().browser.openInChrome(url);
}

// ---- 文件 ----

export function fileOpenWithApps(): Promise<string[]> {
  return desktop().files.openWithApps();
}

export function fileOpenWith(path: string, app: string | null): Promise<void> {
  return desktop().files.openWith(path, app);
}

export function fileReveal(path: string): Promise<void> {
  return desktop().files.reveal(path);
}
