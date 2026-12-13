import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const windows: MockBrowserWindow[] = [];
  const trays: MockTray[] = [];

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
    setPosition = vi.fn();
    setContentSize = vi.fn();
    setAlwaysOnTop = vi.fn();
    setVisibleOnAllWorkspaces = vi.fn();
    getBounds = vi.fn(() => ({ x: 1000, y: 30, width: 320, height: 230 }));
    loadURL = vi.fn(async () => {});
    loading = false;
    webContents = {
      isDestroyed: () => this.#destroyed,
      isLoading: () => this.loading,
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

    once = (event: string, listener: () => void) => {
      const wrapped = () => {
        const list = this.#listeners.get(event) ?? [];
        this.#listeners.set(
          event,
          list.filter((fn) => fn !== wrapped),
        );
        listener();
      };
      this.on(event, wrapped);
    };

    emit(event: string): void {
      for (const listener of [...(this.#listeners.get(event) ?? [])]) {
        listener();
      }
    }
  }

  class MockTray {
    setToolTip = vi.fn();
    setIgnoreDoubleClickEvents = vi.fn();
    getBounds = vi.fn(() => ({ x: 1180, y: 0, width: 28, height: 24 }));
    destroy = vi.fn(() => {
      this.#destroyed = true;
    });
    #destroyed = false;
    #listeners = new Map<string, Array<() => void>>();

    constructor() {
      trays.push(this);
    }

    isDestroyed = () => this.#destroyed;

    on = (event: string, listener: () => void) => {
      const list = this.#listeners.get(event) ?? [];
      list.push(listener);
      this.#listeners.set(event, list);
    };

    emit(event: string): void {
      for (const listener of [...(this.#listeners.get(event) ?? [])]) {
        listener();
      }
    }
  }

  const nativeImageMock = {
    createFromBuffer: vi.fn(() => ({ setTemplateImage: vi.fn() })),
  };

  const screenMock = {
    getDisplayNearestPoint: vi.fn(() => ({
      workArea: { x: 0, y: 24, width: 1440, height: 876 },
    })),
    getDisplayMatching: vi.fn(() => ({
      workArea: { x: 0, y: 24, width: 1440, height: 876 },
    })),
    getPrimaryDisplay: vi.fn(() => ({
      workArea: { x: 0, y: 24, width: 1440, height: 876 },
    })),
  };

  const reset = () => {
    windows.length = 0;
    trays.length = 0;
    nativeImageMock.createFromBuffer.mockClear();
    screenMock.getDisplayNearestPoint.mockClear();
  };

  return {
    windows,
    trays,
    MockBrowserWindow,
    MockTray,
    nativeImageMock,
    screenMock,
    reset,
  };
});

vi.mock("electron", () => ({
  BrowserWindow: hoisted.MockBrowserWindow,
  Tray: hoisted.MockTray,
  nativeImage: hoisted.nativeImageMock,
  screen: hoisted.screenMock,
}));

const { UsageTrayController } = await import("../src/main/usage-tray.ts");

describe("UsageTrayController（macOS 全屏不切桌面）", () => {
  const originalPlatform = process.platform;

  beforeEach(() => {
    hoisted.reset();
    Object.defineProperty(process, "platform", {
      value: "darwin",
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(process, "platform", {
      value: originalPlatform,
      configurable: true,
    });
  });

  it("使用非激活 panel 窗口与 pop-up-menu 层级，点击托盘用 showInactive 而非 show 避免切回桌面", () => {
    const onOpen = vi.fn();
    const trayController = new UsageTrayController({
      getUrl: () => "app://sololab/tray/usage",
      onOpen,
    });

    trayController.setEnabled(true);
    expect(hoisted.trays).toHaveLength(1);
    expect(hoisted.windows).toHaveLength(1);

    const tray = hoisted.trays[0];
    const win = hoisted.windows[0];
    if (!tray || !win) throw new Error("expected tray and popover window");

    expect(win.options.type).toBe("panel");
    expect(win.options.hiddenInMissionControl).toBe(true);
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, "pop-up-menu");
    expect(win.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });

    // 点击托盘弹出：走 showInactive + focus，不能调用 show() 激活主应用。
    tray.emit("click");
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(win.show).not.toHaveBeenCalled();
    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(1);
    expect(win.isVisible()).toBe(true);

    // 失焦后自动隐藏。
    win.emit("blur");
    expect(win.hide).toHaveBeenCalledTimes(1);
    expect(win.isVisible()).toBe(false);

    trayController.destroy();
  });

  it("页面尚未加载完时，等待 ready-to-show 后仍用 showInactive 弹出", () => {
    const trayController = new UsageTrayController({
      getUrl: () => "app://sololab/tray/usage",
    });

    trayController.setEnabled(true);
    const tray = hoisted.trays[0];
    const win = hoisted.windows[0];
    if (!tray || !win) throw new Error("expected tray and popover window");
    win.loading = true;

    tray.emit("click");
    expect(win.show).not.toHaveBeenCalled();
    expect(win.showInactive).not.toHaveBeenCalled();

    win.loading = false;
    win.emit("ready-to-show");
    expect(win.show).not.toHaveBeenCalled();
    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(1);

    trayController.destroy();
  });
});
