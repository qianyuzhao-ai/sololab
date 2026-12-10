import type { BrowserRect } from "@sololab/desktop/api";

export type BrowserBackdrop = {
  dataUrl: string;
  width: number;
  height: number;
  responsive: boolean;
};

export type BrowserVisibilityTarget =
  | { mode: "live"; rect: BrowserRect; responsive: boolean }
  | { mode: "occluded"; rect: BrowserRect; responsive: boolean }
  | { mode: "hidden" };

export type BrowserVisibilityHooks = {
  setBounds(rect: BrowserRect): Promise<void>;
  setVisible(visible: boolean): Promise<void>;
  captureSnapshot(): Promise<string | null>;
  setBackdrop(backdrop: BrowserBackdrop | null): void;
  decodeImage?(dataUrl: string): Promise<void>;
  waitForBackdropPaint?(): Promise<void>;
  waitForRestorePaint?(): Promise<void>;
};

function boundsKey(rect: BrowserRect): string {
  return `${rect.x},${rect.y},${rect.width},${rect.height}`;
}

function defaultDecodeImage(dataUrl: string): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  const image = new Image();
  image.src = dataUrl;
  if (typeof image.decode === "function") {
    return image.decode().catch(() => {});
  }
  return Promise.resolve();
}

function defaultWaitForTwoFrames(): Promise<void> {
  if (typeof requestAnimationFrame === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function defaultWaitForOneFrame(): Promise<void> {
  if (typeof requestAnimationFrame === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/**
 * 协调原生 WebContentsView 的显隐与定格底图：
 * - 被菜单、弹窗或图片预览遮住时（occluded），先截一张当前画面垫在下方，等底图画上屏再藏原生视图，不白屏；
 * - 遮挡撤掉回到可见时（live），先把原生视图显示出来，等合成一帧后再撤掉底图，关弹窗也不闪白；
 * - 切走标签页、收起右侧栏或进入报错页时（hidden），立刻藏原生视图并清掉底图；
 * - 用递增序号（seq）淘汰过期异步回调，快速反复开关弹窗不会把视图状态弄乱。
 */
export class BrowserVisibilityController {
  readonly #hooks: BrowserVisibilityHooks;
  readonly #decodeImage: (dataUrl: string) => Promise<void>;
  readonly #waitForBackdropPaint: () => Promise<void>;
  readonly #waitForRestorePaint: () => Promise<void>;

  #mode: BrowserVisibilityTarget["mode"] = "hidden";
  #nativeVisible = false;
  #lastBoundsKey?: string;
  #seq = 0;
  #disposed = false;

  constructor(hooks: BrowserVisibilityHooks) {
    this.#hooks = hooks;
    this.#decodeImage = hooks.decodeImage ?? defaultDecodeImage;
    this.#waitForBackdropPaint = hooks.waitForBackdropPaint ?? defaultWaitForTwoFrames;
    this.#waitForRestorePaint = hooks.waitForRestorePaint ?? defaultWaitForOneFrame;
  }

  /** 原生视图刚 open 完默认就是可见状态，这里同步一下初始位置和状态。 */
  markOpened(rect: BrowserRect): void {
    if (this.#disposed) return;
    this.#seq += 1;
    this.#mode = "live";
    this.#nativeVisible = true;
    this.#lastBoundsKey = boundsKey(rect);
    this.#hooks.setBackdrop(null);
  }

  /** 切标签或重置实例时清空内部记录。 */
  reset(): void {
    this.#seq += 1;
    this.#mode = "hidden";
    this.#nativeVisible = false;
    this.#lastBoundsKey = undefined;
    this.#hooks.setBackdrop(null);
  }

  /** 卸载时阻止后续异步回调再改 UI 或发 IPC。 */
  dispose(): void {
    this.#disposed = true;
    this.#seq += 1;
  }

  sync(target: BrowserVisibilityTarget): void {
    if (this.#disposed) return;

    if (target.mode === "hidden") {
      if (this.#mode === "hidden" && !this.#nativeVisible) return;
      this.#mode = "hidden";
      this.#seq += 1;
      this.#hooks.setBackdrop(null);
      if (this.#nativeVisible) {
        this.#nativeVisible = false;
        void this.#hooks.setVisible(false).catch(() => {});
      }
      return;
    }

    if (target.mode === "live") {
      const key = boundsKey(target.rect);
      if (this.#mode === "live") {
        if (this.#lastBoundsKey !== key) {
          this.#lastBoundsKey = key;
          void this.#hooks.setBounds(target.rect).catch(() => {});
        }
        return;
      }

      const wasOccluded = this.#mode === "occluded";
      this.#mode = "live";
      const seq = ++this.#seq;
      const boundsChanged = this.#lastBoundsKey !== key;
      this.#lastBoundsKey = key;
      const needShow = !this.#nativeVisible;
      this.#nativeVisible = true;

      void (async () => {
        if (boundsChanged) {
          await this.#hooks.setBounds(target.rect).catch(() => {});
        }
        if (needShow) {
          await this.#hooks.setVisible(true).catch(() => {});
        }
        if (this.#disposed || this.#seq !== seq) return;
        if (wasOccluded) {
          await this.#waitForRestorePaint();
          if (this.#disposed || this.#seq !== seq) return;
        }
        this.#hooks.setBackdrop(null);
      })();
      return;
    }

    // target.mode === "occluded"
    if (this.#mode === "occluded") return;
    this.#mode = "occluded";
    const seq = ++this.#seq;

    void (async () => {
      const dataUrl = await this.#hooks.captureSnapshot().catch(() => null);
      if (this.#disposed || this.#seq !== seq) return;
      if (dataUrl) {
        await this.#decodeImage(dataUrl).catch(() => {});
        if (this.#disposed || this.#seq !== seq) return;
        this.#hooks.setBackdrop({
          dataUrl,
          width: target.rect.width,
          height: target.rect.height,
          responsive: target.responsive,
        });
        await this.#waitForBackdropPaint();
        if (this.#disposed || this.#seq !== seq) return;
      }
      if (this.#nativeVisible) {
        this.#nativeVisible = false;
        await this.#hooks.setVisible(false).catch(() => {});
      }
    })();
  }
}
