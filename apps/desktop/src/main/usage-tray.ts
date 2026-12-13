/**
 * macOS 菜单栏用量 Popover（Electron Tray + 无边框透明弹窗）。
 *
 * - 图标使用由 `resources/sololab-logo.icon/Assets/Avatar.svg` 栅格化的 @2x Retina Template PNG（36×36，逻辑 18×18），自动适配深浅色菜单栏；
 * - 点击图标在正下方弹出精简配额面板（订阅等级、5 小时 / 本周剩余百分比、重置倒计时）；
 * - 失焦自动收起，不抢 Dock 焦点；
 * - 支持在设置里实时开关，不需要重启应用。
 */
import { join } from "node:path";
import { BrowserWindow, nativeImage, screen, Tray } from "electron";
import type { AppLocale } from "../shared/locale.ts";

const POPOVER_WIDTH = 320;
const INITIAL_POPOVER_HEIGHT = 230;
const MIN_POPOVER_HEIGHT = 120;

/**
 * 由 `resources/sololab-logo.icon/Assets/Avatar.svg` 生成的 36×36（@2x，逻辑 18×18）单色抗锯齿 Template PNG。
 * macOS 会按像素 alpha 自动渲染为浅色/深色菜单栏图标。
 */
const TRAY_AVATAR_TEMPLATE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAACQAAAAkCAYAAADhAJiYAAAAAXNSR0IArs4c6QAAADhlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAqACAAQAAAABAAAAJKADAAQAAAABAAAAJAAAAAAJxsHGAAACWUlEQVRYCe2XT0hVQRTGX7mQShBNwlBXrhQUSygo2gStdCchLlon6CZw476dq3AftCmiRdCmhYvgrcKICpRCXKhUFqVYlJZF9vuoibnHuX9evnlQeOBj5sx8c+a7c+fMnVsq7ds/tgIH9qi3nvFt4Dg4Cg6BLfAaPAefQVRrIvoIuAHmwDewk4LvtM+CSSDBVbXTRLsFsgSkCVP7F3ANNII9WSujb4KsySrpe0Wss3+r6AQD31RRjBOu1RqsVNRJBnyMIMaJ2iS25ihkypRF4AbHKpWFytJcuwIjlggbdzxXDYRnNRS0kCdIh5t9ijQ/7QhYIsYQmC4Yqxdeqp2hJ02Aa/8B5wI4DG4H+Jdoc3aHihuXVo46cqg8XyCATl9nDVTeA3+yHtdJWeQBpzx+6aDvUP9g/JD71mv8RP2e56uq1+7siatklM1+nxW04nem1DtN+7LxBzy/SFonPvBW0DuC6amzrIvOUx6hw6urOgbcRh02fSE390agA8vfE6H6CzgS1g/0AJajSR6A7UCf5U7AyTRtWjsopq+M/WP2lalD6Vwr053pYd5koVcQa4XKVoxdoWMQjlhSRP++jW0FtVhCZH/GxreCvlpCRF9zPbXxraCXEJSqtTBdZ7WpE2YFSfXjBCOeo9vCLrOCRLi+ixWnIfENy5pC3595ECvVXVwdL4WtD+YGcINjlI8Kq/lN1F/BSkRRFysVJL4Oyaugmv9nWvnLIGiJu0iQ8auxjuIc0KrpP13jdFNcAvplUrkOlCTtQLdGXVG6gTav0nsVlMFdsAb27f9YgZ/XiczlcAsZIgAAAABJRU5ErkJggg==";

function createTrayTemplateIcon() {
  const image = nativeImage.createFromBuffer(
    Buffer.from(TRAY_AVATAR_TEMPLATE_PNG_BASE64, "base64"),
    { scaleFactor: 2 },
  );
  image.setTemplateImage(true);
  return image;
}

export type UsageTrayOptions = {
  /** 返回 Popover 页面地址（例如 `http://localhost:5173/tray/usage` 或 `app://sololab/tray/usage`）。 */
  getUrl: () => string;
  /** 点击打开 Popover 时触发（用于按需刷新配额）。 */
  onOpen?: () => void;
  /** 初始界面语言（用于菜单栏图标悬停提示）。 */
  locale?: AppLocale;
};

function trayTooltip(locale: AppLocale): string {
  return locale === "en" ? "SoloLab · Coding Usage" : "SoloLab · Coding 用量";
}

export class UsageTrayController {
  readonly #options: UsageTrayOptions;
  #tray: Tray | undefined;
  #window: BrowserWindow | undefined;
  #contentHeight = INITIAL_POPOVER_HEIGHT;
  #lastBlurAt = 0;
  #locale: AppLocale;

  constructor(options: UsageTrayOptions) {
    this.#options = options;
    this.#locale = options.locale ?? "zh-CN";
  }

  setLocale(locale: AppLocale): void {
    this.#locale = locale;
    if (this.#tray && !this.#tray.isDestroyed()) {
      this.#tray.setToolTip(trayTooltip(locale));
    }
  }

  get webContents() {
    const contents = this.#window?.webContents;
    return contents && !contents.isDestroyed() ? contents : undefined;
  }

  setEnabled(enabled: boolean): void {
    if (process.platform !== "darwin") return;
    if (enabled) {
      if (!this.#tray) this.#createTray();
    } else {
      this.destroy();
    }
  }

  hide(): void {
    if (this.#window && !this.#window.isDestroyed() && this.#window.isVisible()) {
      this.#window.hide();
    }
  }

  /** 根据渲染内容的实际高度直接撑开 Popover 窗口，避免出现内部滚动条。 */
  setContentHeight(height: number): void {
    if (!Number.isFinite(height) || height <= 0) return;
    const window = this.#window;
    const display =
      window && !window.isDestroyed()
        ? screen.getDisplayMatching(window.getBounds())
        : screen.getPrimaryDisplay();
    const maxHeight = Math.max(MIN_POPOVER_HEIGHT, display.workArea.height - 24);
    const nextHeight = Math.min(maxHeight, Math.max(MIN_POPOVER_HEIGHT, Math.ceil(height)));
    if (nextHeight === this.#contentHeight) return;
    this.#contentHeight = nextHeight;
    if (window && !window.isDestroyed()) {
      window.setContentSize(POPOVER_WIDTH, nextHeight, false);
    }
  }

  destroy(): void {
    if (this.#window && !this.#window.isDestroyed()) {
      this.#window.destroy();
    }
    this.#window = undefined;
    if (this.#tray && !this.#tray.isDestroyed()) {
      this.#tray.destroy();
    }
    this.#tray = undefined;
  }

  #createTray(): void {
    const tray = new Tray(createTrayTemplateIcon());
    tray.setToolTip(trayTooltip(this.#locale));
    tray.setIgnoreDoubleClickEvents(true);
    tray.on("click", () => this.#togglePopover());
    this.#tray = tray;
    // 预热隐藏的 Popover 窗口，避免首次点击托盘图标时出现冷启动或短暂空白闪烁。
    this.#ensureWindow();
  }

  #ensureWindow(): BrowserWindow {
    if (this.#window && !this.#window.isDestroyed()) return this.#window;
    const window = new BrowserWindow({
      width: POPOVER_WIDTH,
      height: this.#contentHeight,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // macOS 用非激活 panel 窗口，在全屏应用里点菜单栏弹窗时只显示面板而不激活 SoloLab 主应用，
      // 避免触发系统把当前全屏 Space 切回主窗口所在的桌面；同时不在 Mission Control 里露面。
      ...(process.platform === "darwin" ? { type: "panel", hiddenInMissionControl: true } : {}),
      vibrancy: "popover",
      visualEffectState: "active",
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: true,
      webPreferences: {
        preload: join(import.meta.dirname, "../preload/index.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    // 置顶层级设为 pop-up-menu，确保全屏应用下也能稳定浮在最上层（低于截屏的 screen-saver 层）。
    window.setAlwaysOnTop(true, "pop-up-menu");
    // macOS 下调用 setVisibleOnAllWorkspaces 默认会把整个进程切换为 UIElementApplication，
    // 导致主窗口激活时顶栏仍停留在上一个 App 的菜单、SoloLab 菜单栏和 Dock 行为异常；
    // 传入 skipTransformProcessType: true 保持正常前台应用进程类型。
    window.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    window.on("blur", () => {
      this.#lastBlurAt = Date.now();
      if (!window.isDestroyed()) window.hide();
    });
    window.on("closed", () => {
      if (this.#window === window) this.#window = undefined;
    });
    void window.loadURL(this.#options.getUrl());
    this.#window = window;
    return window;
  }

  #showPopoverWindow(window: BrowserWindow): void {
    if (window.isDestroyed()) return;
    // 用 showInactive() 而不是 show()，配合 type: "panel" 窗口在全屏 Space 上原位浮出而不激活主应用；
    // 随后 focus() 只让 panel 本身成为 key window，以保证点击外部仍能触发 blur 自动收起。
    window.showInactive();
    window.focus();
  }

  #togglePopover(): void {
    if (!this.#tray || this.#tray.isDestroyed()) return;
    // 点击托盘图标关闭弹窗时，macOS 会先触发 blur 再触发 tray click；200ms 内防抖避免刚关又弹。
    if (this.#window && !this.#window.isDestroyed() && this.#window.isVisible()) {
      this.#window.hide();
      return;
    }
    if (Date.now() - this.#lastBlurAt < 200) return;

    const window = this.#ensureWindow();
    const trayBounds = this.#tray.getBounds();
    const display = screen.getDisplayNearestPoint({ x: trayBounds.x, y: trayBounds.y });
    const workArea = display.workArea;

    const x = Math.round(
      Math.min(
        Math.max(trayBounds.x + trayBounds.width / 2 - POPOVER_WIDTH / 2, workArea.x + 8),
        workArea.x + workArea.width - POPOVER_WIDTH - 8,
      ),
    );
    const y = Math.round(Math.max(trayBounds.y + trayBounds.height + 6, workArea.y + 4));

    window.setPosition(x, y, false);
    this.#options.onOpen?.();
    if (window.webContents.isLoading()) {
      window.once("ready-to-show", () => {
        this.#showPopoverWindow(window);
      });
    } else {
      this.#showPopoverWindow(window);
    }
  }
}
