import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AISettingsStore } from "../src/main/ai-settings.ts";
import type { ScreenshotSettingsStore } from "../src/main/screenshot-settings.ts";

const hoisted = vi.hoisted(() => {
  type CreatedWindow = {
    options: Record<string, unknown>;
    show: ReturnType<typeof vi.fn>;
    showInactive: ReturnType<typeof vi.fn>;
    focus: ReturnType<typeof vi.fn>;
    hide: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    setBounds: ReturnType<typeof vi.fn>;
    setAlwaysOnTop: ReturnType<typeof vi.fn>;
    setVisibleOnAllWorkspaces: ReturnType<typeof vi.fn>;
    loadURL: ReturnType<typeof vi.fn>;
    isDestroyed: () => boolean;
    isVisible: () => boolean;
    on: (event: string, listener: () => void) => void;
    webContents: {
      setWindowOpenHandler: ReturnType<typeof vi.fn>;
      on: ReturnType<typeof vi.fn>;
    };
  };

  const windows: CreatedWindow[] = [];
  const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]);

  const appMock = {
    focus: vi.fn(),
    getPath: vi.fn(() => "/tmp"),
  };

  const screenMock = {
    getAllDisplays: vi.fn(() => [
      { id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 }, scaleFactor: 2 },
    ]),
    getCursorScreenPoint: vi.fn(() => ({ x: 588, y: 640 })),
    getDisplayNearestPoint: vi.fn(() => ({
      id: 1,
      bounds: { x: 0, y: 0, width: 1440, height: 900 },
      scaleFactor: 2,
    })),
  };

  const clipboardMock = {
    write: vi.fn(async () => {}),
  };

  const nativeImageMock = {
    createFromBuffer: vi.fn(() => ({ isEmpty: () => false })),
  };

  const systemPreferencesMock = {
    getMediaAccessStatus: vi.fn(() => "granted"),
  };

  const desktopCapturerMock = {
    getSources: vi.fn(async () => [
      {
        display_id: "1",
        thumbnail: {
          isEmpty: () => false,
          toPNG: () => fakePng,
        },
      },
    ]),
  };

  const dialogMock = {
    showSaveDialog: vi.fn(async () => ({ canceled: true, filePath: undefined })),
    showMessageBox: vi.fn(async () => ({ response: 1 })),
  };

  const globalShortcutMock = {
    register: vi.fn(() => true),
    unregister: vi.fn(),
  };

  class MockBrowserWindow {
    options: Record<string, unknown>;
    show = vi.fn(() => {
      this.#visible = true;
    });
    showInactive = vi.fn(() => {
      this.#visible = true;
    });
    focus = vi.fn();
    hide = vi.fn(() => {
      this.#visible = false;
    });
    destroy = vi.fn(() => {
      this.#destroyed = true;
      this.#visible = false;
    });
    setBounds = vi.fn();
    setAlwaysOnTop = vi.fn();
    setVisibleOnAllWorkspaces = vi.fn();
    loadURL = vi.fn(async () => {});
    webContents = {
      setWindowOpenHandler: vi.fn(),
      on: vi.fn(),
    };
    #destroyed = false;
    #visible = false;
    #listeners = new Map<string, Array<() => void>>();

    constructor(options: Record<string, unknown>) {
      this.options = options;
      windows.push(this);
    }

    isDestroyed = () => this.#destroyed;
    isVisible = () => this.#visible;

    on = (event: string, listener: () => void) => {
      const list = this.#listeners.get(event) ?? [];
      list.push(listener);
      this.#listeners.set(event, list);
    };
  }

  class MockClipboardItem {
    items: Record<string, Blob>;
    constructor(items: Record<string, Blob>) {
      this.items = items;
    }
  }

  const reset = () => {
    windows.length = 0;
    appMock.focus.mockClear();
    clipboardMock.write.mockClear();
    desktopCapturerMock.getSources.mockClear();
    dialogMock.showSaveDialog.mockClear();
    dialogMock.showMessageBox.mockClear();
    globalShortcutMock.register.mockClear();
    globalShortcutMock.unregister.mockClear();
    screenMock.getAllDisplays.mockReturnValue([
      { id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 }, scaleFactor: 2 },
    ]);
    screenMock.getCursorScreenPoint.mockReturnValue({ x: 588, y: 640 });
    screenMock.getDisplayNearestPoint.mockReturnValue({
      id: 1,
      bounds: { x: 0, y: 0, width: 1440, height: 900 },
      scaleFactor: 2,
    });
  };

  return {
    windows,
    fakePng,
    appMock,
    screenMock,
    clipboardMock,
    nativeImageMock,
    systemPreferencesMock,
    desktopCapturerMock,
    dialogMock,
    globalShortcutMock,
    MockBrowserWindow,
    MockClipboardItem,
    reset,
  };
});

vi.mock("node:child_process", () => ({
  execFile: (
    _cmd: string,
    _args: string[],
    _opts: unknown,
    cb?: (err: Error | null, stdout: string, stderr: string) => void,
  ) => {
    const callback = typeof _opts === "function" ? _opts : cb;
    callback?.(new Error("skip screencapture in unit test"), "", "");
    return {};
  },
}));

vi.mock("electron", () => ({
  app: hoisted.appMock,
  BrowserWindow: hoisted.MockBrowserWindow,
  ClipboardItem: hoisted.MockClipboardItem,
  clipboard: hoisted.clipboardMock,
  desktopCapturer: hoisted.desktopCapturerMock,
  dialog: hoisted.dialogMock,
  globalShortcut: hoisted.globalShortcutMock,
  nativeImage: hoisted.nativeImageMock,
  screen: hoisted.screenMock,
  shell: { openExternal: vi.fn(async () => {}) },
  systemPreferences: hoisted.systemPreferencesMock,
}));

import { ScreenshotManager } from "../src/main/screenshot-manager.ts";

function createManager(overrides?: {
  frontmostPid?: number | undefined;
  restoreAppFocus?: (pid: number) => Promise<void>;
  onOpenSettings?: (path: string) => void;
}) {
  const settingsStore = {
    load: vi.fn(async () => ({ enabled: true, shortcut: "Alt+Command+A" })),
    save: vi.fn(),
    updateSaveDir: vi.fn(async () => {}),
  } as unknown as ScreenshotSettingsStore;

  const aiSettingsStore = {
    load: vi.fn(async () => ({
      screenshotTranslate: { targetLanguage: "auto", provider: "dashscope" },
      providers: { dashscope: { hasKey: false } },
    })),
  } as unknown as AISettingsStore;

  const getFrontmostAppPid = vi.fn(async () => overrides?.frontmostPid);
  const restoreAppFocus = overrides?.restoreAppFocus ?? vi.fn(async () => {});

  const manager = new ScreenshotManager({
    getUrl: (captureId, displayId) =>
      `app://sololab/screenshot?captureId=${captureId}&displayId=${displayId}`,
    settingsStore,
    aiSettingsStore,
    onOpenSettings: overrides?.onOpenSettings,
    getFrontmostAppPid,
    restoreAppFocus,
  });

  return { manager, getFrontmostAppPid, restoreAppFocus };
}

function extractCaptureId(url: string): string {
  return new URL(url).searchParams.get("captureId") ?? "";
}

describe("ScreenshotManager 窗口激活与焦点恢复", () => {
  beforeEach(() => {
    hoisted.reset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("显窗时使用非激活显示且不盗取 SoloLab 主应用焦点，macOS 上使用 panel 窗口", async () => {
    const restoreAppFocus = vi.fn(async () => {});
    const { manager } = createManager({ frontmostPid: 43210, restoreAppFocus });

    const res = await manager.startCapture({ trigger: "shortcut" });
    expect(res).toEqual({ ok: true });
    expect(hoisted.windows).toHaveLength(1);

    const win = hoisted.windows[0];
    expect(win).toBeDefined();
    if (process.platform === "darwin") {
      expect(win?.options.type).toBe("panel");
      expect(win?.options.hiddenInMissionControl).toBe(true);
    }

    const loadArg = win?.loadURL.mock.calls[0]?.[0] as string;
    const captureId = extractCaptureId(loadArg);
    manager.ready(captureId, "1");

    expect(hoisted.appMock.focus).not.toHaveBeenCalled();
    expect(win?.show).not.toHaveBeenCalled();
    expect(win?.showInactive).toHaveBeenCalledTimes(1);
    expect(win?.focus).toHaveBeenCalledTimes(1);

    manager.destroy();
  });

  it("在其他 App 中快捷键截屏后，复制或取消都会把焦点还给原 App", async () => {
    const restoreAppFocus = vi.fn(async () => {});
    const { manager } = createManager({ frontmostPid: 43210, restoreAppFocus });

    // 1. 完成截屏复制后归还焦点
    await manager.startCapture({ trigger: "shortcut" });
    const firstUrl = hoisted.windows[0]?.loadURL.mock.calls[0]?.[0] as string;
    const firstCaptureId = extractCaptureId(firstUrl);
    await manager.copyAndClose(firstCaptureId, new Uint8Array(hoisted.fakePng));
    expect(restoreAppFocus).toHaveBeenCalledTimes(1);
    expect(restoreAppFocus).toHaveBeenLastCalledWith(43210);

    // 2. 按 Esc / 右键取消后也归还焦点
    await manager.startCapture({ trigger: "shortcut" });
    const secondUrl = hoisted.windows[1]?.loadURL.mock.calls[0]?.[0] as string;
    const secondCaptureId = extractCaptureId(secondUrl);
    manager.cancel(secondCaptureId);
    expect(restoreAppFocus).toHaveBeenCalledTimes(2);
    expect(restoreAppFocus).toHaveBeenLastCalledWith(43210);
  });

  it("在 SoloLab 内触发、前台本就是 SoloLab 或打开设置时，不把焦点交回其他 App", async () => {
    const restoreAppFocus = vi.fn(async () => {});
    const onOpenSettings = vi.fn();

    // 场景 A：前台本就是 SoloLab 自己
    const selfManager = createManager({ frontmostPid: process.pid, restoreAppFocus });
    await selfManager.manager.startCapture({ trigger: "shortcut" });
    const urlA = hoisted.windows[0]?.loadURL.mock.calls[0]?.[0] as string;
    selfManager.manager.cancel(extractCaptureId(urlA));
    expect(restoreAppFocus).not.toHaveBeenCalled();

    // 场景 B：从 SoloLab UI 按钮点击触发
    const uiManager = createManager({ frontmostPid: 43210, restoreAppFocus });
    await uiManager.manager.startCapture({ trigger: "ui" });
    expect(uiManager.getFrontmostAppPid).not.toHaveBeenCalled();
    const urlB = hoisted.windows[1]?.loadURL.mock.calls[0]?.[0] as string;
    uiManager.manager.cancel(extractCaptureId(urlB));
    expect(restoreAppFocus).not.toHaveBeenCalled();

    // 场景 C：截屏期间点击「去 AI 设置」，关闭截屏后不应切走 SoloLab
    const settingsManager = createManager({
      frontmostPid: 43210,
      restoreAppFocus,
      onOpenSettings,
    });
    await settingsManager.manager.startCapture({ trigger: "shortcut" });
    const urlC = hoisted.windows[2]?.loadURL.mock.calls[0]?.[0] as string;
    settingsManager.manager.openSettings(extractCaptureId(urlC), "/settings/ai");
    expect(onOpenSettings).toHaveBeenCalledWith("/settings/ai");
    expect(restoreAppFocus).not.toHaveBeenCalled();
  });

  it("getSession 只给光标所在屏带上夹紧后的初始坐标，副屏不误显示放大镜", async () => {
    hoisted.screenMock.getAllDisplays.mockReturnValue([
      { id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 }, scaleFactor: 2 },
      { id: 2, bounds: { x: 1440, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    ]);
    hoisted.screenMock.getCursorScreenPoint.mockReturnValue({ x: 3500, y: -12 });
    hoisted.screenMock.getDisplayNearestPoint.mockReturnValue({
      id: 2,
      bounds: { x: 1440, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1,
    });
    hoisted.desktopCapturerMock.getSources.mockResolvedValue([
      { display_id: "1", thumbnail: { isEmpty: () => false, toPNG: () => hoisted.fakePng } },
      { display_id: "2", thumbnail: { isEmpty: () => false, toPNG: () => hoisted.fakePng } },
    ]);

    const { manager } = createManager({ frontmostPid: 43210 });
    await manager.startCapture({ trigger: "shortcut" });

    const url = hoisted.windows[0]?.loadURL.mock.calls[0]?.[0] as string;
    const captureId = extractCaptureId(url);

    const primarySession = manager.getSession(captureId, "1");
    expect(primarySession.isCursorDisplay).toBe(false);
    expect(primarySession.initialCursor).toBeUndefined();

    const secondarySession = manager.getSession(captureId, "2");
    expect(secondarySession.isCursorDisplay).toBe(true);
    expect(secondarySession.initialCursor).toEqual({ x: 1920, y: 0 });

    manager.destroy();
  });
});
