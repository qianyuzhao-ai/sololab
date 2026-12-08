/**
 * 内置浏览器焦点守卫：
 * Electron 的 WebContentsView 在刷新、跳转、热重载（HMR）、加载带 autofocus 的页面，
 * 或通过 MCP 临时聚焦操作页面时，容易把同一个主窗口里的键盘焦点从主界面（比如聊天输入框）抢走。
 *
 * 这里的原则很简单：
 * - 只有用户亲手点进右侧浏览器（收到非合成的 mouseDown / contextMenu / gestureTapDown），才把预期焦点交给该标签页；
 * - 只要用户预期焦点留在主界面，任何非用户点击引起的浏览器获焦或导航刷新失焦，都立刻把焦点还给主界面；
 * - 主窗口不在前台（切去别的 App）或用户正在操作 DevTools 时，绝不主动抢焦点。
 */

export type FocusNavigationDetails = {
  isMainFrame: boolean;
  isSameDocument: boolean;
};

export type FocusInputEvent = {
  type: string;
};

export type FocusableWebContents = {
  isDestroyed(): boolean;
  isFocused(): boolean;
  isDevToolsFocused(): boolean;
  focus(): void;
  on(event: "focus", listener: () => void): unknown;
  on(event: "blur", listener: () => void): unknown;
  on(
    event: "input-event",
    listener: (event: unknown, inputEvent: FocusInputEvent) => void,
  ): unknown;
  on(event: "did-start-navigation", listener: (details: FocusNavigationDetails) => void): unknown;
  on(event: "dom-ready", listener: () => void): unknown;
  on(event: "did-finish-load", listener: () => void): unknown;
  on(event: "did-stop-loading", listener: () => void): unknown;
  removeListener(event: "focus", listener: () => void): unknown;
  removeListener(event: "blur", listener: () => void): unknown;
  removeListener(
    event: "input-event",
    listener: (event: unknown, inputEvent: FocusInputEvent) => void,
  ): unknown;
  removeListener(
    event: "did-start-navigation",
    listener: (details: FocusNavigationDetails) => void,
  ): unknown;
  removeListener(event: "dom-ready", listener: () => void): unknown;
  removeListener(event: "did-finish-load", listener: () => void): unknown;
  removeListener(event: "did-stop-loading", listener: () => void): unknown;
};

export type HostWindowLike = {
  isDestroyed(): boolean;
  isFocused(): boolean;
  readonly webContents: FocusableWebContents;
};

type RestoreReason = "browser" | "mainBlur";

type TrackedTab = {
  id: string;
  contents: FocusableWebContents;
  syntheticInputDepth: number;
  cleanup: () => void;
};

const USER_FOCUS_INPUT_TYPES = new Set(["mouseDown", "contextMenu", "gestureTapDown"]);
const RESTORE_BURST_WINDOW_MS = 500;
const MAX_RESTORES_PER_WINDOW = 12;

export class BrowserFocusGuard {
  readonly #getWindow: () => HostWindowLike | undefined;
  readonly #tabs = new Map<string, TrackedTab>();
  #hostContents?: FocusableWebContents;
  #disposeHost?: () => void;
  #preferredFocus: "main" | string | null = null;
  #restoreTimer?: ReturnType<typeof setTimeout>;
  #pendingReason?: RestoreReason;
  #restoreWindowStart = 0;
  #restoreCountInWindow = 0;

  constructor(getWindow: () => HostWindowLike | undefined) {
    this.#getWindow = getWindow;
  }

  /**
   * 在浏览器打开、显示、刷新、导航前记录一次：
   * 如果此刻主窗口正在前台且焦点归主界面，就返回 true，后续操作结束后会把焦点守回主界面。
   */
  captureMainFocus(): boolean {
    const host = this.#ensureHostWindow();
    if (!host) return false;
    if (!host.window.isFocused()) return false;
    if (host.contents.isFocused()) {
      this.#preferredFocus = "main";
      return true;
    }
    return this.#preferredFocus === "main";
  }

  /** 绑定一个内置浏览器标签页，监听真实用户点击、意外获焦以及导航加载过程。 */
  trackTab(tabId: string, contents: FocusableWebContents): () => void {
    this.#ensureHostWindow();
    this.#tabs.get(tabId)?.cleanup();

    const state: TrackedTab = {
      id: tabId,
      contents,
      syntheticInputDepth: 0,
      cleanup: () => {},
    };

    const onInputEvent = (_event: unknown, inputEvent: FocusInputEvent) => {
      if (state.syntheticInputDepth > 0) return;
      if (!USER_FOCUS_INPUT_TYPES.has(inputEvent.type)) return;
      // 用户亲手点了右侧栏浏览器：把焦点归属权交给它，并取消任何待执行的归还动作。
      this.#preferredFocus = tabId;
      this.#cancelScheduledRestore();
    };

    const onFocus = () => {
      this.#ensureHostWindow();
      if (state.syntheticInputDepth > 0) return;
      if (this.#preferredFocus !== "main") return;
      // macOS AppKit 派发鼠标点击时，focus 和 input-event(mouseDown) 会在同一个原生事件调用栈里连续发出；
      // 放到下一个 tick 检查，用户真实点击会被紧随其后的 mouseDown 取消掉，而刷新/autofocus 抢焦会被立刻打回主界面。
      this.scheduleRestoreMainFocus("browser");
    };

    const onStartNavigation = (details: FocusNavigationDetails) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      this.#ensureHostWindow();
      if (this.#preferredFocus === "main" && state.syntheticInputDepth === 0) {
        this.scheduleRestoreMainFocus("browser");
      }
    };

    const onLoadLifecycle = () => {
      this.#ensureHostWindow();
      if (this.#preferredFocus === "main" && state.syntheticInputDepth === 0) {
        this.scheduleRestoreMainFocus("browser");
      }
    };

    contents.on("input-event", onInputEvent);
    contents.on("focus", onFocus);
    contents.on("did-start-navigation", onStartNavigation);
    contents.on("dom-ready", onLoadLifecycle);
    contents.on("did-finish-load", onLoadLifecycle);
    contents.on("did-stop-loading", onLoadLifecycle);

    const cleanup = () => {
      contents.removeListener("input-event", onInputEvent);
      contents.removeListener("focus", onFocus);
      contents.removeListener("did-start-navigation", onStartNavigation);
      contents.removeListener("dom-ready", onLoadLifecycle);
      contents.removeListener("did-finish-load", onLoadLifecycle);
      contents.removeListener("did-stop-loading", onLoadLifecycle);
      if (this.#tabs.get(tabId) === state) {
        this.#tabs.delete(tabId);
      }
      if (this.#preferredFocus === tabId) {
        const host = this.#ensureHostWindow();
        this.#preferredFocus = host?.contents.isFocused() ? "main" : null;
      }
    };
    state.cleanup = cleanup;
    this.#tabs.set(tabId, state);
    return cleanup;
  }

  /**
   * 包裹 Agent 的合成点击、输入、按键操作：
   * 期间忽略合成 mouseDown 避免改写焦点归属；如果操作前用户在主界面打字，结束后立刻把焦点还回去。
   */
  async runWithSyntheticFocus<T>(
    tabId: string,
    focusBrowser: boolean,
    task: () => Promise<T>,
  ): Promise<T> {
    const state = this.#tabs.get(tabId);
    const shouldRestore = this.captureMainFocus();
    if (state) state.syntheticInputDepth += 1;
    try {
      if (focusBrowser && state && !state.contents.isDestroyed()) {
        state.contents.focus();
      }
      return await task();
    } finally {
      if (state) {
        state.syntheticInputDepth = Math.max(0, state.syntheticInputDepth - 1);
      }
      if (shouldRestore && !this.#hasSyntheticInput()) {
        this.#preferredFocus = "main";
        this.#restoreMainFocusNow("browser");
        // 再排一个 0ms 兜底，防止 sendInputEvent 的异步回流把焦点又拉回浏览器。
        this.scheduleRestoreMainFocus("browser");
      }
    }
  }

  /** 安排在下一个 tick 把焦点归还主界面（合并重复调度）。 */
  scheduleRestoreMainFocus(reason: RestoreReason = "browser"): void {
    // "browser" 优先级高于 "mainBlur"，避免浏览器触发的恢复被降级。
    if (reason === "browser" || !this.#pendingReason) {
      this.#pendingReason = reason;
    }
    if (this.#restoreTimer) return;
    this.#restoreTimer = setTimeout(() => {
      const nextReason = this.#pendingReason ?? "browser";
      this.#restoreTimer = undefined;
      this.#pendingReason = undefined;
      this.#restoreMainFocusNow(nextReason);
    }, 0);
  }

  dispose(): void {
    this.#cancelScheduledRestore();
    for (const tab of [...this.#tabs.values()]) {
      tab.cleanup();
    }
    this.#disposeHost?.();
    this.#disposeHost = undefined;
    this.#hostContents = undefined;
  }

  #ensureHostWindow(): { window: HostWindowLike; contents: FocusableWebContents } | undefined {
    const window = this.#getWindow();
    if (!window || window.isDestroyed()) return undefined;
    const contents = window.webContents;
    if (contents.isDestroyed()) return undefined;

    if (this.#hostContents !== contents) {
      this.#disposeHost?.();
      this.#hostContents = contents;

      const onMainFocus = () => {
        this.#preferredFocus = "main";
        this.#cancelScheduledRestore();
      };
      const onMainBlur = () => {
        if (this.#preferredFocus !== "main" || this.#hasSyntheticInput()) return;
        this.scheduleRestoreMainFocus("mainBlur");
      };

      contents.on("focus", onMainFocus);
      contents.on("blur", onMainBlur);
      this.#disposeHost = () => {
        contents.removeListener("focus", onMainFocus);
        contents.removeListener("blur", onMainBlur);
      };

      if (this.#preferredFocus === null && window.isFocused() && contents.isFocused()) {
        this.#preferredFocus = "main";
      }
    }

    return { window, contents };
  }

  #hasSyntheticInput(): boolean {
    for (const tab of this.#tabs.values()) {
      if (tab.syntheticInputDepth > 0) return true;
    }
    return false;
  }

  #hasFocusedBrowserTab(): boolean {
    for (const tab of this.#tabs.values()) {
      if (!tab.contents.isDestroyed() && tab.contents.isFocused()) return true;
    }
    return false;
  }

  #hasFocusedBrowserDevTools(): boolean {
    for (const tab of this.#tabs.values()) {
      if (!tab.contents.isDestroyed() && tab.contents.isDevToolsFocused()) return true;
    }
    return false;
  }

  #cancelScheduledRestore(): void {
    if (this.#restoreTimer) {
      clearTimeout(this.#restoreTimer);
      this.#restoreTimer = undefined;
    }
    this.#pendingReason = undefined;
  }

  #restoreMainFocusNow(reason: RestoreReason): void {
    if (this.#preferredFocus !== "main" || this.#hasSyntheticInput()) return;
    const host = this.#ensureHostWindow();
    if (!host) return;
    // 主窗口不在前台时绝不抢回焦点，避免把焦点从其他 App 拽回 SoloLab。
    if (!host.window.isFocused()) return;
    if (host.contents.isFocused()) return;
    if (host.contents.isDevToolsFocused() || this.#hasFocusedBrowserDevTools()) return;

    // 仅主窗口 blur（没有浏览器导航/获焦事件）时，只有明确看到焦点落进了内置浏览器才抢回，
    // 避免干扰用户点 macOS 顶部原生菜单栏等系统控件。
    if (reason === "mainBlur" && !this.#hasFocusedBrowserTab()) return;
    if (reason === "browser" && this.#tabs.size === 0) return;

    const now = Date.now();
    if (now - this.#restoreWindowStart > RESTORE_BURST_WINDOW_MS) {
      this.#restoreWindowStart = now;
      this.#restoreCountInWindow = 0;
    }
    if (this.#restoreCountInWindow >= MAX_RESTORES_PER_WINDOW) return;
    this.#restoreCountInWindow += 1;

    host.contents.focus();
  }
}
