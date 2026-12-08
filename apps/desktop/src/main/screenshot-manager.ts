import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import {
  app,
  BrowserWindow,
  ClipboardItem,
  clipboard,
  type Display,
  desktopCapturer,
  dialog,
  globalShortcut,
  nativeImage,
  screen,
  shell,
  systemPreferences,
  type WebContents,
} from "electron";
import type {
  ScreenshotCapturePayload,
  ScreenshotPermissionStatus,
  ScreenshotSaveResult,
  ScreenshotSettings,
  ScreenshotStartOptions,
  ScreenshotStartResult,
} from "../shared/screenshot.ts";
import type { AISettingsStore } from "./ai-settings.ts";
import { mt } from "./i18n/index.ts";
import type { ScreenshotSettingsStore } from "./screenshot-settings.ts";

const execFileAsync = promisify(execFile);

const MAX_EXPORT_BYTES = 50 * 1024 * 1024;
const READY_SHOW_FALLBACK_MS = 1500;
const TRAY_HIDE_DELAY_MS = 90;

const JXA_GET_FRONTMOST_PID_SCRIPT = `
ObjC.import("AppKit");
const app = $.NSWorkspace.sharedWorkspace.frontmostApplication;
app ? String(app.processIdentifier) : "";
`.trim();

const JXA_RESTORE_APP_FOCUS_SCRIPT = `
ObjC.import("AppKit");
function run(argv) {
  const pid = parseInt(argv[0] || "", 10);
  if (!pid || pid <= 0) return;
  const ws = $.NSWorkspace.sharedWorkspace;
  const front = ws.frontmostApplication;
  if (front && Number(front.processIdentifier) === pid) return;
  const target = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
  if (!target) return;
  // 只激活目标应用本身，不带 bit 1（allWindows），免得把目标 App 的其他最小化或后台窗口一起拉出来。
  if (!target.activateWithOptions(2)) {
    target.activateWithOptions(0);
  }
}
`.trim();

async function getFrontmostAppPidMacOS(): Promise<number | undefined> {
  if (process.platform !== "darwin") return undefined;
  try {
    const { stdout } = await execFileAsync(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", JXA_GET_FRONTMOST_PID_SCRIPT],
      { timeout: 2000 },
    );
    const pid = Number.parseInt(stdout.trim(), 10);
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

async function restoreAppFocusMacOS(pid: number): Promise<void> {
  if (process.platform !== "darwin" || !Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
    return;
  }
  try {
    await execFileAsync(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", JXA_RESTORE_APP_FOCUS_SCRIPT, "--", String(pid)],
      { timeout: 2000 },
    );
  } catch {
    // 原应用可能已经退出，忽略恢复焦点失败。
  }
}

type ActiveDisplayEntry = {
  displayId: string;
  display: Display;
  window: BrowserWindow;
  pngBytes: Uint8Array;
  isCursorDisplay: boolean;
  initialCursor?: { x: number; y: number };
  shown: boolean;
  readyTimer?: ReturnType<typeof setTimeout>;
};

type ActiveCaptureSession = {
  captureId: string;
  displays: Map<string, ActiveDisplayEntry>;
  defaultTargetLanguage: ScreenshotCapturePayload["defaultTargetLanguage"];
  hasTranslateAiKey: boolean;
  previousAppPid?: number;
  closing: boolean;
};

export type ScreenshotManagerOptions = {
  getUrl: (captureId: string, displayId: string) => string;
  settingsStore: ScreenshotSettingsStore;
  aiSettingsStore: AISettingsStore;
  onHideTray?: () => void;
  onSettingsChanged?: (settings: ScreenshotSettings) => void;
  onOpenSettings?: (path: string) => void;
  onAbortTranslations?: (captureId?: string) => void;
  /** 测试用：读取截屏前系统里正在使用的应用 PID。 */
  getFrontmostAppPid?: () => Promise<number | undefined>;
  /** 测试用：截屏结束后把系统焦点还给原来的应用。 */
  restoreAppFocus?: (pid: number) => Promise<void>;
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatTimestampForFilename(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

async function captureDisplayViaScreencapture(display: Display): Promise<Uint8Array | null> {
  if (process.platform !== "darwin") return null;
  const dir = await mkdtemp(join(tmpdir(), "sololab-cap-"));
  const filePath = join(dir, "capture.png");
  try {
    const b = display.bounds;
    // -R 与坐标粘连成单个参数，避免副屏负坐标（如 -1920）被 getopt 当作命令行选项。
    await execFileAsync(
      "/usr/sbin/screencapture",
      [
        "-x",
        "-t",
        "png",
        `-R${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.width)},${Math.round(b.height)}`,
        filePath,
      ],
      { timeout: 10_000 },
    );
    const buf = await readFile(filePath);
    return buf.byteLength > 0 ? new Uint8Array(buf) : null;
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function captureDisplayMap(displays: Display[]): Promise<Map<string, Uint8Array>> {
  const results = new Map<string, Uint8Array>();

  // 优先并行走 macOS 原生 screencapture（保留 Retina 原始像素与系统窗口合成，性能最好）。
  await Promise.all(
    displays.map(async (display) => {
      const bytes = await captureDisplayViaScreencapture(display);
      if (bytes) {
        results.set(String(display.id), bytes);
      }
    }),
  );

  // 未命中的屏幕使用 Electron desktopCapturer 兜底。
  const missing = displays.filter((display) => !results.has(String(display.id)));
  if (missing.length > 0) {
    const maxW = Math.max(...missing.map((d) => Math.round(d.bounds.width * (d.scaleFactor || 1))));
    const maxH = Math.max(
      ...missing.map((d) => Math.round(d.bounds.height * (d.scaleFactor || 1))),
    );
    const sources = await desktopCapturer
      .getSources({
        types: ["screen"],
        thumbnailSize: { width: Math.max(1, maxW), height: Math.max(1, maxH) },
      })
      .catch(() => []);

    for (const display of missing) {
      const idStr = String(display.id);
      const matched =
        sources.find((source) => source.display_id === idStr) ??
        (displays.length === 1 ? sources[0] : undefined);
      if (matched && !matched.thumbnail.isEmpty()) {
        const png = matched.thumbnail.toPNG();
        if (png.byteLength > 0) {
          results.set(idStr, new Uint8Array(png));
        }
      }
    }
  }

  return results;
}

/**
 * 管理截屏全局快捷键、录屏权限检查、多屏透明置顶覆盖窗、复制进剪贴板与下载保存。
 */
export class ScreenshotManager {
  readonly #options: ScreenshotManagerOptions;
  readonly #getFrontmostAppPid: () => Promise<number | undefined>;
  readonly #restoreAppFocus: (pid: number) => Promise<void>;
  #registeredShortcut: string | undefined;
  #shortcutRegistered = false;
  #shortcutConflict: string | undefined;
  #capturing = false;
  #activeSession: ActiveCaptureSession | undefined;

  constructor(options: ScreenshotManagerOptions) {
    this.#options = options;
    this.#getFrontmostAppPid = options.getFrontmostAppPid ?? getFrontmostAppPidMacOS;
    this.#restoreAppFocus = options.restoreAppFocus ?? restoreAppFocusMacOS;
  }

  async init(): Promise<void> {
    const stored = await this.#options.settingsStore.load().catch(() => ({
      enabled: true,
      shortcut: "Alt+Command+A",
    }));
    this.#syncGlobalShortcut(stored.enabled, stored.shortcut);
  }

  async getSettings(): Promise<ScreenshotSettings> {
    const stored = await this.#options.settingsStore.load();
    return {
      ...stored,
      shortcutRegistered: this.#shortcutRegistered,
      ...(this.#shortcutConflict ? { shortcutConflict: this.#shortcutConflict } : {}),
    };
  }

  async saveSettings(input: unknown): Promise<ScreenshotSettings> {
    const saved = await this.#options.settingsStore.save(input);
    this.#syncGlobalShortcut(saved.enabled, saved.shortcut);
    const full: ScreenshotSettings = {
      ...saved,
      shortcutRegistered: this.#shortcutRegistered,
      ...(this.#shortcutConflict ? { shortcutConflict: this.#shortcutConflict } : {}),
    };
    this.#options.onSettingsChanged?.(full);
    return full;
  }

  permissionStatus(): ScreenshotPermissionStatus {
    if (process.platform !== "darwin") return "granted";
    const status = systemPreferences.getMediaAccessStatus("screen");
    if (
      status === "granted" ||
      status === "denied" ||
      status === "restricted" ||
      status === "not-determined"
    ) {
      return status;
    }
    return "unknown";
  }

  async openPermissionSettings(): Promise<void> {
    if (process.platform !== "darwin") return;
    await shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  }

  hasWebContents(contents: WebContents): boolean {
    if (!this.#activeSession) return false;
    for (const entry of this.#activeSession.displays.values()) {
      if (!entry.window.isDestroyed() && entry.window.webContents === contents) {
        return true;
      }
    }
    return false;
  }

  async startCapture(
    options: ScreenshotStartOptions & { trigger?: "shortcut" | "ui" | "tray" } = {},
  ): Promise<ScreenshotStartResult> {
    if (this.#activeSession) {
      this.#focusCursorDisplay();
      return { ok: false, reason: "busy", message: mt("screenshot.busy") };
    }
    if (this.#capturing) {
      return { ok: false, reason: "busy", message: mt("screenshot.preparing") };
    }

    const permission = this.permissionStatus();
    if (permission === "denied" || permission === "restricted") {
      const message = mt("screenshot.permissionDenied");
      if (options.trigger === "shortcut" || options.trigger === "tray") {
        void this.#promptPermissionDialog(message);
      }
      return { ok: false, reason: "permission-denied", message };
    }

    this.#capturing = true;
    try {
      if (options.hideTray) {
        this.#options.onHideTray?.();
        await delay(TRAY_HIDE_DELAY_MS);
      }

      const allDisplays = screen.getAllDisplays();
      if (allDisplays.length === 0) {
        return { ok: false, reason: "failed", message: mt("screenshot.noDisplay") };
      }
      const cursorPoint = screen.getCursorScreenPoint();
      const cursorDisplay = screen.getDisplayNearestPoint(cursorPoint);

      const [capturedMap, frontmostPid] = await Promise.all([
        captureDisplayMap(allDisplays),
        options.trigger === "ui" ? Promise.resolve(undefined) : this.#getFrontmostAppPid(),
      ]);
      const previousAppPid =
        frontmostPid &&
        Number.isInteger(frontmostPid) &&
        frontmostPid > 0 &&
        frontmostPid !== process.pid
          ? frontmostPid
          : undefined;
      if (capturedMap.size === 0) {
        const afterPermission = this.permissionStatus();
        if (afterPermission === "denied" || afterPermission === "restricted") {
          const message = mt("screenshot.permissionDenied");
          if (options.trigger === "shortcut" || options.trigger === "tray") {
            void this.#promptPermissionDialog(message);
          }
          return { ok: false, reason: "permission-denied", message };
        }
        return { ok: false, reason: "failed", message: mt("screenshot.captureFailed") };
      }

      const aiSettings = await this.#options.aiSettingsStore.load().catch(() => null);
      const defaultTargetLanguage = aiSettings?.screenshotTranslate.targetLanguage ?? "auto";
      const translateProvider = aiSettings?.screenshotTranslate.provider ?? "dashscope";
      const hasTranslateAiKey = aiSettings?.providers[translateProvider]?.hasKey ?? false;

      const captureId = randomUUID();
      const session: ActiveCaptureSession = {
        captureId,
        displays: new Map(),
        defaultTargetLanguage,
        hasTranslateAiKey,
        ...(previousAppPid ? { previousAppPid } : {}),
        closing: false,
      };
      this.#activeSession = session;

      for (const display of allDisplays) {
        const displayId = String(display.id);
        const pngBytes = capturedMap.get(displayId);
        if (!pngBytes) continue;

        const b = display.bounds;
        const window = new BrowserWindow({
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
          show: false,
          frame: false,
          transparent: true,
          backgroundColor: "#00000000",
          hasShadow: false,
          enableLargerThanScreen: true,
          resizable: false,
          movable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          // macOS 用非激活 panel 窗口叠加在最上层，点选框选和敲键盘都不会把 SoloLab 主窗口激活到前台。
          ...(process.platform === "darwin" ? { type: "panel", hiddenInMissionControl: true } : {}),
          webPreferences: {
            preload: join(import.meta.dirname, "../preload/index.cjs"),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
          },
        });
        window.setAlwaysOnTop(true, "screen-saver");
        // 必须带 skipTransformProcessType: true，防止 macOS 把主进程切走 Dock 与应用菜单栏。
        window.setVisibleOnAllWorkspaces(true, {
          visibleOnFullScreen: true,
          skipTransformProcessType: true,
        });
        window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        window.webContents.on("will-navigate", (event) => event.preventDefault());

        const isCursorDisplay = display.id === cursorDisplay.id;
        const initialCursor = isCursorDisplay
          ? {
              x: Math.max(
                0,
                Math.min(display.bounds.width, Math.round(cursorPoint.x - display.bounds.x)),
              ),
              y: Math.max(
                0,
                Math.min(display.bounds.height, Math.round(cursorPoint.y - display.bounds.y)),
              ),
            }
          : undefined;
        const entry: ActiveDisplayEntry = {
          displayId,
          display,
          window,
          pngBytes,
          isCursorDisplay,
          ...(initialCursor ? { initialCursor } : {}),
          shown: false,
        };
        entry.readyTimer = setTimeout(() => {
          this.#showEntryWindow(session, entry);
        }, READY_SHOW_FALLBACK_MS);

        window.on("closed", () => {
          if (entry.readyTimer) {
            clearTimeout(entry.readyTimer);
            entry.readyTimer = undefined;
          }
          if (this.#activeSession === session && !session.closing) {
            session.displays.delete(displayId);
            if (session.displays.size === 0) {
              this.#closeSession(captureId);
            }
          }
        });

        session.displays.set(displayId, entry);
        void window.loadURL(this.#options.getUrl(captureId, displayId));
      }

      if (session.displays.size === 0) {
        this.#closeSession(captureId);
        return { ok: false, reason: "failed", message: mt("screenshot.overlayFailed") };
      }

      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        reason: "failed",
        message: error instanceof Error ? error.message : mt("screenshot.startFailed"),
      };
    } finally {
      this.#capturing = false;
    }
  }

  getSession(captureId: string, displayId: string): ScreenshotCapturePayload {
    const session = this.#requireSession(captureId);
    const entry = session.displays.get(displayId);
    if (!entry) throw new Error(mt("screenshot.missingDisplayData"));
    return {
      captureId: session.captureId,
      displayId: entry.displayId,
      logicalWidth: entry.display.bounds.width,
      logicalHeight: entry.display.bounds.height,
      scaleFactor: entry.display.scaleFactor || 1,
      isCursorDisplay: entry.isCursorDisplay,
      ...(entry.initialCursor ? { initialCursor: entry.initialCursor } : {}),
      imageBytes: new Uint8Array(entry.pngBytes),
      defaultTargetLanguage: session.defaultTargetLanguage,
      hasTranslateAiKey: session.hasTranslateAiKey,
    };
  }

  ready(captureId: string, displayId: string): void {
    const session = this.#activeSession;
    if (!session || session.captureId !== captureId || session.closing) return;
    const entry = session.displays.get(displayId);
    if (!entry) return;
    this.#showEntryWindow(session, entry);
  }

  claimDisplay(captureId: string, displayId: string): void {
    const session = this.#activeSession;
    if (!session || session.captureId !== captureId || session.closing) return;
    for (const [otherId, entry] of [...session.displays.entries()]) {
      if (otherId === displayId) continue;
      if (entry.readyTimer) {
        clearTimeout(entry.readyTimer);
        entry.readyTimer = undefined;
      }
      session.displays.delete(otherId);
      if (!entry.window.isDestroyed()) {
        entry.window.destroy();
      }
    }
    const claimed = session.displays.get(displayId);
    if (claimed && !claimed.window.isDestroyed()) {
      claimed.window.showInactive();
      claimed.window.focus();
    }
  }

  async copyAndClose(captureId: string, pngBytes: Uint8Array): Promise<void> {
    this.#requireSession(captureId);
    const buffer = this.#validatePngBytes(pngBytes);
    const image = nativeImage.createFromBuffer(buffer);
    if (image.isEmpty()) {
      throw new Error(mt("screenshot.invalidClipboardImage"));
    }
    const item = new ClipboardItem({
      "image/png": new Blob([new Uint8Array(buffer)], { type: "image/png" }),
    });
    await clipboard.write([item]);
    this.#closeSession(captureId);
  }

  async saveImage(captureId: string, pngBytes: Uint8Array): Promise<ScreenshotSaveResult> {
    const session = this.#requireSession(captureId);
    const buffer = this.#validatePngBytes(pngBytes);

    // screen-saver 级别置顶窗口会遮挡原生保存对话框，弹窗前先隐藏。
    const hiddenEntries: ActiveDisplayEntry[] = [];
    for (const entry of session.displays.values()) {
      if (!entry.window.isDestroyed() && entry.window.isVisible()) {
        entry.window.hide();
        hiddenEntries.push(entry);
      }
    }

    try {
      if (process.platform === "darwin") {
        app.focus({ steal: true });
      }
      const stored = await this.#options.settingsStore.load().catch(() => null);
      const defaultDir = stored?.saveDir || app.getPath("desktop");
      const fileName = `${mt("screenshot.filePrefix")}${formatTimestampForFilename(new Date())}.png`;
      const result = await dialog.showSaveDialog({
        title: mt("screenshot.saveDialogTitle"),
        defaultPath: join(defaultDir, fileName),
        filters: [{ name: mt("screenshot.pngFilterName"), extensions: ["png"] }],
      });

      if (result.canceled || !result.filePath) {
        if (this.#activeSession === session && !session.closing) {
          for (const entry of hiddenEntries) {
            if (!entry.window.isDestroyed()) {
              entry.window.setBounds(entry.display.bounds);
              entry.window.showInactive();
              if (entry.isCursorDisplay || session.displays.size === 1) {
                entry.window.focus();
              }
            }
          }
        }
        return { saved: false };
      }

      const { writeFile } = await import("node:fs/promises");
      await writeFile(result.filePath, buffer);
      await this.#options.settingsStore.updateSaveDir(dirname(result.filePath)).catch(() => {});
      this.#closeSession(captureId);
      return { saved: true, filePath: result.filePath };
    } catch (error) {
      if (this.#activeSession === session && !session.closing) {
        for (const entry of hiddenEntries) {
          if (!entry.window.isDestroyed()) {
            entry.window.setBounds(entry.display.bounds);
            entry.window.showInactive();
            if (entry.isCursorDisplay || session.displays.size === 1) {
              entry.window.focus();
            }
          }
        }
      }
      throw error;
    }
  }

  cancel(captureId?: string): void {
    if (!this.#activeSession) return;
    if (captureId && this.#activeSession.captureId !== captureId) return;
    this.#closeSession(this.#activeSession.captureId);
  }

  openSettings(captureId?: string, path = "/settings/ai"): void {
    const targetId = captureId ?? this.#activeSession?.captureId;
    if (targetId && this.#activeSession?.captureId === targetId) {
      this.#closeSession(targetId, { restorePreviousApp: false });
    }
    this.#options.onOpenSettings?.(path);
  }

  destroy(): void {
    if (this.#registeredShortcut) {
      try {
        globalShortcut.unregister(this.#registeredShortcut);
      } catch {
        // 忽略退出阶段注销异常
      }
      this.#registeredShortcut = undefined;
    }
    this.#shortcutRegistered = false;
    if (this.#activeSession) {
      this.#closeSession(this.#activeSession.captureId, { restorePreviousApp: false });
    }
  }

  #syncGlobalShortcut(enabled: boolean, shortcut: string): void {
    if (this.#registeredShortcut) {
      try {
        globalShortcut.unregister(this.#registeredShortcut);
      } catch {
        // 忽略旧快捷键注销异常
      }
      this.#registeredShortcut = undefined;
    }
    this.#shortcutRegistered = false;
    this.#shortcutConflict = undefined;

    if (!enabled) return;
    try {
      const ok = globalShortcut.register(shortcut, () => {
        void this.startCapture({ trigger: "shortcut" });
      });
      if (ok) {
        this.#registeredShortcut = shortcut;
        this.#shortcutRegistered = true;
      } else {
        this.#shortcutConflict = mt("screenshot.shortcutOccupied", { shortcut });
      }
    } catch {
      this.#shortcutConflict = mt("screenshot.shortcutRegisterFailed", { shortcut });
    }
  }

  #showEntryWindow(session: ActiveCaptureSession, entry: ActiveDisplayEntry): void {
    if (this.#activeSession !== session || session.closing || entry.shown) return;
    if (entry.readyTimer) {
      clearTimeout(entry.readyTimer);
      entry.readyTimer = undefined;
    }
    if (entry.window.isDestroyed()) return;
    entry.shown = true;
    entry.window.setBounds(entry.display.bounds);
    // 不调用 app.focus({ steal: true }) 与 show()，避免激活 SoloLab 主应用；panel 窗口通过 focus 接收键盘即可。
    entry.window.showInactive();
    if (entry.isCursorDisplay || session.displays.size === 1) {
      entry.window.focus();
    }
  }

  #focusCursorDisplay(): void {
    if (!this.#activeSession) return;
    for (const entry of this.#activeSession.displays.values()) {
      if (
        !entry.window.isDestroyed() &&
        (entry.isCursorDisplay || this.#activeSession.displays.size === 1)
      ) {
        entry.window.showInactive();
        entry.window.focus();
        break;
      }
    }
  }

  #closeSession(captureId: string, options?: { restorePreviousApp?: boolean }): void {
    const session = this.#activeSession;
    if (!session || session.captureId !== captureId) return;
    session.closing = true;
    this.#activeSession = undefined;
    this.#options.onAbortTranslations?.(captureId);

    for (const entry of session.displays.values()) {
      if (entry.readyTimer) {
        clearTimeout(entry.readyTimer);
        entry.readyTimer = undefined;
      }
      if (!entry.window.isDestroyed()) {
        entry.window.hide();
        entry.window.destroy();
      }
    }
    session.displays.clear();

    if (options?.restorePreviousApp !== false && session.previousAppPid) {
      void this.#restoreAppFocus(session.previousAppPid);
    }
  }

  #requireSession(captureId: string): ActiveCaptureSession {
    if (
      !this.#activeSession ||
      this.#activeSession.captureId !== captureId ||
      this.#activeSession.closing
    ) {
      throw new Error(mt("screenshot.sessionExpired"));
    }
    return this.#activeSession;
  }

  #validatePngBytes(pngBytes: Uint8Array): Buffer {
    if (!(pngBytes instanceof Uint8Array) || pngBytes.byteLength === 0) {
      throw new Error(mt("screenshot.emptyImage"));
    }
    if (pngBytes.byteLength > MAX_EXPORT_BYTES) {
      throw new Error(mt("screenshot.imageTooLarge"));
    }
    return Buffer.from(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  }

  async #promptPermissionDialog(message: string): Promise<void> {
    if (process.platform === "darwin") {
      app.focus({ steal: true });
    }
    const res = await dialog.showMessageBox({
      type: "warning",
      title: mt("screenshot.permDialog.title"),
      message: mt("screenshot.permDialog.message"),
      detail: message,
      buttons: [mt("screenshot.permDialog.openSettings"), mt("screenshot.permDialog.cancel")],
      defaultId: 0,
      cancelId: 1,
    });
    if (res.response === 0) {
      await this.openPermissionSettings();
    }
  }
}
