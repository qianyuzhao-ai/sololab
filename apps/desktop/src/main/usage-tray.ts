/**
 * macOS 菜单栏用量 Popover（Electron Tray + 无边框透明弹窗）。
 *
 * - 图标使用纯代码生成的 @2x Retina Template PNG（四角星），自动适配深浅色菜单栏；
 * - 点击图标在正下方弹出精简配额面板（订阅等级、5 小时 / 本周剩余百分比、重置倒计时）；
 * - 失焦自动收起，不抢 Dock 焦点；
 * - 支持在设置里实时开关，不需要重启应用。
 */
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { BrowserWindow, nativeImage, screen, Tray } from "electron";

const POPOVER_WIDTH = 308;
const POPOVER_HEIGHT = 296;

/** 计算 PNG 标准 CRC32。 */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] ?? 0;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 4, "ascii");
  const body = Buffer.concat([header.subarray(4), data]);
  const footer = Buffer.alloc(4);
  footer.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([header, data, footer]);
}

/**
 * 生成 36×36（@2x，逻辑 18×18）单色抗锯齿四角星 Template PNG。
 * macOS 会按像素 alpha 自动渲染为浅色/深色菜单栏图标。
 */
function createTrayTemplateIcon() {
  const size = 36;
  const center = (size - 1) / 2;
  const radius = 13.5;
  const raw = Buffer.alloc(size * (1 + size * 4));

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * (1 + size * 4);
    raw[rowOffset] = 0; // filter: None
    for (let x = 0; x < size; x += 1) {
      // 4 点星形隐式方程（超椭圆 |dx|^0.55 + |dy|^0.55 <= r^0.55），边缘平滑抗锯齿。
      const dx = Math.abs(x - center) / radius;
      const dy = Math.abs(y - center) / radius;
      const dist = dx ** 0.58 + dy ** 0.58;
      const alpha = Math.max(0, Math.min(1, (1.0 - dist) / 0.14));
      const pixel = rowOffset + 1 + x * 4;
      raw[pixel] = 0;
      raw[pixel + 1] = 0;
      raw[pixel + 2] = 0;
      raw[pixel + 3] = Math.round(alpha * 255);
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const png = Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  const image = nativeImage.createFromBuffer(png, { scaleFactor: 2 });
  image.setTemplateImage(true);
  return image;
}

export type UsageTrayOptions = {
  /** 返回 Popover 页面地址（例如 `http://localhost:5173/tray/usage` 或 `app://sololab/tray/usage`）。 */
  getUrl: () => string;
  /** 点击打开 Popover 时触发（用于按需刷新配额）。 */
  onOpen?: () => void;
};

export class UsageTrayController {
  readonly #options: UsageTrayOptions;
  #tray: Tray | undefined;
  #window: BrowserWindow | undefined;
  #lastBlurAt = 0;

  constructor(options: UsageTrayOptions) {
    this.#options = options;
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
    tray.setToolTip("SoloLab · Antigravity 用量");
    tray.setIgnoreDoubleClickEvents(true);
    tray.on("click", () => this.#togglePopover());
    this.#tray = tray;
  }

  #ensureWindow(): BrowserWindow {
    if (this.#window && !this.#window.isDestroyed()) return this.#window;
    const window = new BrowserWindow({
      width: POPOVER_WIDTH,
      height: POPOVER_HEIGHT,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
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
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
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
        if (!window.isDestroyed()) {
          window.show();
          window.focus();
        }
      });
    } else {
      window.show();
      window.focus();
    }
  }
}
