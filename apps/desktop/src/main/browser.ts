/**
 * Coding 工作台的内置浏览器：每个标签页是一个 WebContentsView（原生视图），叠在界面里浏览器面板的位置上。
 * 界面负责算位置、大小，这里管创建、移动、导航、回传事件，以及通过本机 MCP 给 Agent 操作。
 *
 * - 所有标签共用一个独立的持久化分区 persist:browser，登录状态重启后还在，跟 App 自己的数据完全分开；
 * - 不加预加载脚本，开沙箱，网页碰不到 window.sololab；
 * - 只开 http 和 https；网页要开新窗口时，交给界面开成新标签；
 * - 摄像头、定位、通知这些权限一律拒绝，只允许写剪贴板；
 * - 页面的所有控制台消息和加载失败都会记在对应标签里，error 级别还会推给界面角标。
 */

import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  app,
  type BrowserWindow,
  type ContextMenuParams,
  clipboard,
  Menu,
  type MenuItemConstructorOptions,
  type Rectangle,
  session,
  shell,
  WebContentsView,
} from "electron";
import type {
  BrowserChatCaptureResult,
  BrowserColorScheme,
  BrowserControlEvent,
  BrowserEmulationInput,
  BrowserEmulationState,
  BrowserEvent,
  BrowserPickedElement,
  BrowserRect,
  BrowserReducedMotion,
} from "../shared/api.ts";
import {
  buildCancelElementPickerScript,
  buildInspectPointElementScript,
  buildStartElementPickerScript,
  type RawPickerResult,
} from "./browser-element-picker.ts";
import { BrowserFocusGuard } from "./browser-focus-guard.ts";
import {
  type BrowserClickResult,
  type BrowserConsoleLevel,
  type BrowserConsoleMessage,
  type BrowserEvaluateResult,
  type BrowserHoverResult,
  type BrowserMcpController,
  type BrowserNavigateAction,
  type BrowserNetworkEntry,
  type BrowserResizePreset,
  type BrowserResizeResult,
  type BrowserScreenshotResult,
  type BrowserScrollResult,
  type BrowserSnapshotResult,
  type BrowserTabInfo,
  type BrowserTypeResult,
  type BrowserWaitResult,
  type BrowserWaitUntil,
  buildCheckConditionScript,
  buildEvaluateScript,
  buildResolveElementCenterScript,
  buildScrollScript,
  buildSnapshotScript,
  buildTypeElementScript,
  parseKeyCombo,
  shouldSurfaceNetworkError,
} from "./browser-page-scripts.ts";
import { getMainLocale } from "./locale.ts";

const PARTITION = "persist:browser";
const ID = /^[A-Za-z0-9-]{1,64}$/;
/** 页面里点链接、跳转时允许的协议。about:blank、blob、data 是网页自己会用到的。 */
const NAVIGABLE = new Set(["http:", "https:", "about:", "blob:", "data:"]);
const MAX_CONSOLE_MESSAGES = 200;
const MAX_NETWORK_ENTRIES = 200;
const MAX_INFLIGHT_REQUESTS = 1000;
const DEFAULT_VIEW_BOUNDS: BrowserRect = { x: 0, y: 0, width: 1280, height: 800 };
const UI_OPEN_HANDOFF_MS = 500;
/**
 * 本地开发服务（如 Next.js / Vite）刚监听端口时，常在初始化或热重启 worker 期间断开首批连接。
 * 命中这类瞬时网络错误时自动退避重试，避免内置浏览器直接停在白屏。
 */
const LOOPBACK_RETRY_DELAYS_MS = [400, 800, 1200, 1600] as const;
const TRANSIENT_LOOPBACK_ERROR_CODES = new Set([
  -100, // ERR_CONNECTION_CLOSED
  -101, // ERR_CONNECTION_RESET
  -103, // ERR_CONNECTION_ABORTED
  -324, // ERR_EMPTY_RESPONSE
]);
const CONNECTION_REFUSED_ERROR_CODE = -102; // ERR_CONNECTION_REFUSED
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);
const LOOPBACK_DEV_PERMISSIONS = new Set([
  "clipboard-sanitized-write",
  "clipboard-read",
  "media",
  "notifications",
  "fullscreen",
]);
export const MIN_BROWSER_ZOOM = 0.25;
export const MAX_BROWSER_ZOOM = 3;
export const MIN_EMULATION_SIZE = 200;
export const MAX_EMULATION_SIZE = 7680;
export const MIN_EMULATION_SCALE = 0.15;
const MOBILE_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const DEFAULT_EMULATION_STATE: BrowserEmulationState = {
  mode: "responsive",
  width: null,
  height: null,
  scale: 1,
  mobile: false,
  colorScheme: "auto",
  reducedMotion: "auto",
};

export function clampEmulationDimension(value: number): number {
  if (!Number.isFinite(value)) return 390;
  return Math.max(MIN_EMULATION_SIZE, Math.min(MAX_EMULATION_SIZE, Math.round(value)));
}

export function clampEmulationScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  const clamped = Math.max(MIN_EMULATION_SCALE, Math.min(1, scale));
  return Math.round(clamped * 1000) / 1000;
}

/** 判断网址是不是本机开发回环地址（localhost / 127.0.0.1 / [::1] / *.localhost / *.local）。 */
export function isLoopbackUrl(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return (
      LOOPBACK_HOSTS.has(hostname) || hostname.endsWith(".localhost") || hostname.endsWith(".local")
    );
  } catch {
    return false;
  }
}

/** 判断是不是合法的 http/https 网址。 */
export function isHttpUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * 判断内置浏览器是否放行某项网页权限：
 * - 外网页面只放行写剪贴板（点复制按钮能用），摄像头、定位、通知一律拦住；
 * - 本机开发回环页面额外放行读剪贴板、音视频媒体、通知与全屏，方便本地联调功能。
 */
export function isAllowedBrowserPermission(permission: string, requestingUrl?: string): boolean {
  if (permission === "clipboard-sanitized-write") return true;
  if (requestingUrl && isLoopbackUrl(requestingUrl)) {
    return LOOPBACK_DEV_PERMISSIONS.has(permission);
  }
  return false;
}

/** 把缩放比例限制在 25% ~ 300% 之间并保留两位小数。 */
export function clampZoomFactor(factor: number): number {
  if (!Number.isFinite(factor)) return 1;
  const clamped = Math.max(MIN_BROWSER_ZOOM, Math.min(MAX_BROWSER_ZOOM, factor));
  return Math.round(clamped * 100) / 100;
}

/**
 * 判断主框架加载失败后是否值得自动重试：
 * - 只对本机回环地址生效，不拖慢外网报错；
 * - 首次失败只重试「连上但被服务中途断开」的错误（如 ERR_EMPTY_RESPONSE / ERR_CONNECTION_RESET）；
 * - 已经进入重试阶段后，如果服务重启瞬间出现 ERR_CONNECTION_REFUSED，也允许继续重连。
 */
export function shouldRetryLoopbackLoad(url: string, errorCode: number, attempt: number): boolean {
  if (attempt < 0 || attempt >= LOOPBACK_RETRY_DELAYS_MS.length) return false;
  if (!isLoopbackUrl(url)) return false;
  if (TRANSIENT_LOOPBACK_ERROR_CODES.has(errorCode)) return true;
  return attempt > 0 && errorCode === CONNECTION_REFUSED_ERROR_CODE;
}

/** 计算下一次本地服务自动重试前的等待毫秒数；超出上限返回 undefined。 */
export function loopbackRetryDelayMs(attempt: number): number | undefined {
  return LOOPBACK_RETRY_DELAYS_MS[attempt];
}

/** 判断页面是否处于未提交或 Chromium 内置错误页状态，决定刷新时应走 loadURL 还是 reload。 */
export function shouldReloadViaLoadUrl(currentUrl: string, hadLoadError: boolean): boolean {
  if (hadLoadError) return true;
  const trimmed = currentUrl.trim();
  return !trimmed || trimmed === "about:blank" || trimmed.startsWith("chrome-error://");
}

function currentPageUrl(contents: WebContentsView["webContents"], fallback: string): string {
  if (contents.isDestroyed()) return fallback;
  const raw = contents.getURL();
  if (!raw || raw.startsWith("chrome-error://")) return fallback;
  return raw;
}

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

type RawSessionNetworkEvent = {
  webContentsId: number;
  method: string;
  url: string;
  resourceType: string;
  status?: number;
  errorText?: string;
  failed: boolean;
  durationMs: number;
  at: number;
};

type InflightRequestMeta = {
  webContentsId?: number;
  method: string;
  url: string;
  resourceType: string;
  startedAt: number;
};

let sessionReady = false;
const networkObservers = new Set<(event: RawSessionNetworkEvent) => void>();
const inflightRequests = new Map<number, InflightRequestMeta>();

/** 浏览器分区的权限与网络请求观察设置，只做一次。 */
function browserSession() {
  const browser = session.fromPartition(PARTITION);
  if (!sessionReady) {
    sessionReady = true;
    browser.setPermissionRequestHandler((contents, permission, callback, details) => {
      const reqUrl = details?.requestingUrl || (contents.isDestroyed() ? "" : contents.getURL());
      callback(isAllowedBrowserPermission(permission, reqUrl));
    });
    browser.setPermissionCheckHandler((contents, permission, requestingOrigin) => {
      const reqUrl =
        requestingOrigin || (contents && !contents.isDestroyed() ? contents.getURL() : "");
      return isAllowedBrowserPermission(permission, reqUrl);
    });

    browser.webRequest.onBeforeRequest((details, callback) => {
      callback({});
      if (!details.url.startsWith("http://") && !details.url.startsWith("https://")) return;
      if (inflightRequests.size >= MAX_INFLIGHT_REQUESTS) {
        const oldestKey = inflightRequests.keys().next().value;
        if (oldestKey !== undefined) inflightRequests.delete(oldestKey);
      }
      inflightRequests.set(details.id, {
        webContentsId: details.webContentsId,
        method: details.method || "GET",
        url: details.url,
        resourceType: details.resourceType || "other",
        startedAt: Date.now(),
      });
    });

    browser.webRequest.onCompleted((details) => {
      const started = inflightRequests.get(details.id);
      inflightRequests.delete(details.id);
      const webContentsId = details.webContentsId ?? started?.webContentsId;
      if (webContentsId === undefined) return;
      if (!details.url.startsWith("http://") && !details.url.startsWith("https://")) return;
      const now = Date.now();
      const event: RawSessionNetworkEvent = {
        webContentsId,
        method: details.method || started?.method || "GET",
        url: details.url,
        resourceType: details.resourceType || started?.resourceType || "other",
        status: details.statusCode,
        failed: details.statusCode >= 400,
        durationMs: Math.max(0, now - (started?.startedAt ?? now)),
        at: now,
      };
      for (const observer of networkObservers) observer(event);
    });

    browser.webRequest.onErrorOccurred((details) => {
      const started = inflightRequests.get(details.id);
      inflightRequests.delete(details.id);
      const webContentsId = details.webContentsId ?? started?.webContentsId;
      if (webContentsId === undefined) return;
      if (!details.url.startsWith("http://") && !details.url.startsWith("https://")) return;
      const now = Date.now();
      const event: RawSessionNetworkEvent = {
        webContentsId,
        method: details.method || started?.method || "GET",
        url: details.url,
        resourceType: details.resourceType || started?.resourceType || "other",
        errorText: details.error,
        failed: details.error !== "net::ERR_ABORTED",
        durationMs: Math.max(0, now - (started?.startedAt ?? now)),
        at: now,
      };
      for (const observer of networkObservers) observer(event);
    });
  }
  return browser;
}

type LoadSignal =
  | { type: "dom" }
  | { type: "load" }
  | { type: "error"; error: string }
  | { type: "closed" };

type BrowserLoadFailure = {
  url: string;
  code: number;
  description: string;
  message: string;
};

type BrowserTabEntry = {
  id: string;
  contentsId: number;
  view: WebContentsView;
  url: string;
  title: string;
  loading: boolean;
  domReady: boolean;
  lastLoadError?: string;
  lastLoadFailure?: BrowserLoadFailure;
  loopbackRetryCount: number;
  retryTimer?: NodeJS.Timeout;
  visible: boolean;
  bounds: BrowserRect;
  emulation: BrowserEmulationState;
  defaultUserAgent: string;
  mobileUaApplied: boolean;
  lastActiveAt: number;
  onEvent?: (event: BrowserEvent) => void;
  consoleMessages: BrowserConsoleMessage[];
  networkEntries: BrowserNetworkEntry[];
  createdByMcp: boolean;
  loadWaiters: Set<(signal: LoadSignal) => void>;
  disposeFocusGuard?: () => void;
};

export class Browsers implements BrowserMcpController {
  readonly #window: () => BrowserWindow | undefined;
  readonly #onControl?: (event: BrowserControlEvent) => void;
  readonly #views = new Map<string, BrowserTabEntry>();
  readonly #viewsByContentsId = new Map<number, BrowserTabEntry>();
  readonly #pendingUiOpens = new Map<string, () => void>();
  readonly #focusGuard: BrowserFocusGuard;
  readonly #onNetworkEvent = (raw: RawSessionNetworkEvent) => {
    const entry = this.#viewsByContentsId.get(raw.webContentsId);
    if (!entry) return;
    const pageUrl = currentPageUrl(entry.view.webContents, entry.url);
    const item: BrowserNetworkEntry = {
      method: raw.method,
      url: raw.url,
      resourceType: raw.resourceType,
      ...(raw.status !== undefined ? { status: raw.status } : {}),
      ...(raw.errorText ? { errorText: raw.errorText } : {}),
      failed: raw.failed,
      durationMs: raw.durationMs,
      pageUrl,
      at: raw.at,
    };
    this.#pushNetwork(entry, item);
    if (shouldSurfaceNetworkError(item)) {
      entry.onEvent?.({
        type: "networkError",
        error: {
          method: item.method,
          url: item.url,
          resourceType: item.resourceType,
          ...(item.status !== undefined ? { status: item.status } : {}),
          ...(item.errorText ? { errorText: item.errorText } : {}),
          durationMs: item.durationMs,
          pageUrl: item.pageUrl,
          at: item.at,
        },
      });
    }
  };

  constructor(
    window: () => BrowserWindow | undefined,
    onControl?: (event: BrowserControlEvent) => void,
  ) {
    this.#window = window;
    this.#onControl = onControl;
    this.#focusGuard = new BrowserFocusGuard(window);
    networkObservers.add(this.#onNetworkEvent);
  }

  open(id: string, url: string, rect: BrowserRect, onEvent: (event: BrowserEvent) => void): void {
    if (!ID.test(id)) throw new Error("标签页 id 无效");
    const target = parseUrl(url);
    const shouldRestoreFocus = this.#focusGuard.captureMainFocus();
    const existing = this.#views.get(id);
    if (existing) {
      if (existing.onEvent || !existing.createdByMcp) {
        throw new Error("标签页已经存在");
      }
      // 之前是 MCP 在后台先建起来的标签，现在右侧栏 UI 挂载好了，直接无缝接管。
      existing.onEvent = onEvent;
      existing.bounds = { ...rect };
      existing.visible = true;
      existing.lastActiveAt = Date.now();
      const window = this.#window();
      if (window && !window.isDestroyed()) {
        if (!window.contentView.children.includes(existing.view)) {
          window.contentView.addChildView(existing.view);
        }
        existing.view.setBounds(toBounds(rect));
        existing.view.setVisible(true);
      }
      if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
      this.#replayToUi(existing, onEvent);
      this.#resolvePendingOpen(id);
      return;
    }

    const window = this.#window();
    if (!window) throw new Error("窗口已关闭");

    const entry = this.#createEntry(id, target, rect, false, onEvent);
    window.contentView.addChildView(entry.view);
    entry.view.setBounds(toBounds(rect));
    entry.view.setVisible(true);
    this.#resolvePendingOpen(id);
    void entry.view.webContents.loadURL(target).catch(() => {
      // 加载失败（比如本机服务还没起来）由页面自己显示错误，这里不用管。
    });
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
  }

  setBounds(id: string, rect: BrowserRect): void {
    const entry = this.#entry(id);
    entry.bounds = { ...rect };
    const normalized = toBounds(rect);
    entry.view.setBounds(normalized);
    if (
      entry.emulation.mode === "emulated" &&
      entry.emulation.width &&
      entry.emulation.height &&
      !entry.view.webContents.isDestroyed()
    ) {
      const fit = clampEmulationScale(
        Math.min(
          1,
          normalized.width / entry.emulation.width,
          normalized.height / entry.emulation.height,
        ),
      );
      if (Math.abs(fit - entry.emulation.scale) >= 0.005) {
        entry.emulation = { ...entry.emulation, scale: fit };
        this.#applyDeviceMetrics(entry);
        entry.onEvent?.({ type: "emulation", state: entry.emulation });
      }
    }
  }

  setVisible(id: string, visible: boolean): void {
    const entry = this.#entry(id);
    const shouldRestoreFocus = visible && this.#focusGuard.captureMainFocus();
    entry.visible = visible;
    if (visible) entry.lastActiveAt = Date.now();
    entry.view.setVisible(visible);
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
  }

  /**
   * 截取当前标签页画面作为定格底图（JPEG data URL），供浮层覆盖时垫在下方，避免藏起原生视图后白屏。
   * 失败、超时或页面还没画出内容时返回 null，调用方照常隐藏原生视图，不阻断菜单和弹窗。
   */
  async captureBackdrop(id: string): Promise<string | null> {
    const entry = this.#views.get(id);
    if (!entry) return null;
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) return null;

    try {
      const image = await withTimeout(
        contents.capturePage(undefined, { stayHidden: !entry.visible }),
        350,
        "定格截图超时",
      );
      if (image.isEmpty()) return null;
      const jpeg = image.toJPEG(92);
      if (jpeg.length === 0) return null;
      return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
    } catch {
      return null;
    }
  }

  navigate(id: string, url: string): void {
    const entry = this.#entry(id);
    const target = parseUrl(url);
    const shouldRestoreFocus = this.#focusGuard.captureMainFocus();
    this.#prepareNavigation(entry, target);
    void entry.view.webContents.loadURL(target).catch(() => {});
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
  }

  /** 后退（-1）、前进（1）。 */
  go(id: string, delta: number): void {
    const entry = this.#entry(id);
    const history = entry.view.webContents.navigationHistory;
    const shouldRestoreFocus = this.#focusGuard.captureMainFocus();
    if (delta < 0 && history.canGoBack()) {
      this.#prepareNavigation(entry);
      history.goBack();
      if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
    } else if (delta > 0 && history.canGoForward()) {
      this.#prepareNavigation(entry);
      history.goForward();
      if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
    }
  }

  reload(id: string, ignoreCache = false): void {
    const entry = this.#entry(id);
    const shouldRestoreFocus = this.#focusGuard.captureMainFocus();
    const hadLoadError = Boolean(entry.lastLoadError);
    this.#prepareNavigation(entry);
    this.#reloadContents(entry, hadLoadError, ignoreCache);
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
  }

  stop(id: string): void {
    const entry = this.#views.get(id);
    if (!entry) return;
    this.#clearRetryTimer(entry);
    entry.loopbackRetryCount = 0;
    const contents = entry.view.webContents;
    if (!contents.isDestroyed() && contents.isLoading()) {
      contents.stop();
    }
    entry.loading = false;
    const currentUrl = currentPageUrl(contents, entry.url);
    entry.url = currentUrl;
    entry.onEvent?.({
      type: "load",
      url: currentUrl,
      loading: false,
      ...this.#historyFlags(contents),
    });
    this.#notifyLoadWaiters(entry, { type: "load" });
  }

  setZoom(id: string, factor: number): number {
    const entry = this.#entry(id);
    const next = clampZoomFactor(factor);
    const contents = entry.view.webContents;
    if (!contents.isDestroyed()) {
      contents.setZoomFactor(next);
    }
    entry.onEvent?.({ type: "zoom", factor: next });
    return next;
  }

  async setEmulation(id: string, input: BrowserEmulationInput): Promise<BrowserEmulationState> {
    const entry = this.#entry(id);
    const prev = entry.emulation;

    let width: number | null = prev.width;
    let height: number | null = prev.height;
    if (input.width === null || input.height === null) {
      width = null;
      height = null;
    } else {
      if (typeof input.width === "number") width = clampEmulationDimension(input.width);
      if (typeof input.height === "number") height = clampEmulationDimension(input.height);
    }

    const isEmulated = width !== null && height !== null;
    const mobile =
      width !== null && height !== null
        ? typeof input.mobile === "boolean"
          ? input.mobile
          : prev.mode === "emulated"
            ? prev.mobile
            : width <= 820
        : false;
    const colorScheme: BrowserColorScheme = input.colorScheme ?? prev.colorScheme;
    const reducedMotion: BrowserReducedMotion = input.reducedMotion ?? prev.reducedMotion;

    let scale = 1;
    if (isEmulated && width && height) {
      if (typeof input.fitScale === "number") {
        scale = clampEmulationScale(input.fitScale);
      } else if (entry.bounds.width > 0 && entry.bounds.height > 0) {
        scale = clampEmulationScale(
          Math.min(1, entry.bounds.width / width, entry.bounds.height / height),
        );
      }
    }

    entry.emulation = {
      mode: isEmulated ? "emulated" : "responsive",
      width: isEmulated ? width : null,
      height: isEmulated ? height : null,
      scale,
      mobile,
      colorScheme,
      reducedMotion,
    };

    await this.#applyEmulation(entry);
    entry.onEvent?.({ type: "emulation", state: entry.emulation });
    return entry.emulation;
  }

  toggleDevTools(id: string): boolean {
    const entry = this.#entry(id);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) return false;
    if (contents.isDevToolsOpened()) {
      contents.closeDevTools();
      return false;
    }
    contents.openDevTools({ mode: "detach", activate: true });
    return true;
  }

  async pickElement(id: string): Promise<BrowserPickedElement | null> {
    const entry = this.#entry(id);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");

    const zh = getMainLocale() === "zh-CN";
    const hintText = zh
      ? "点击选择要发给 AI 的元素 · 按 Esc 取消"
      : "Click an element to send to AI · Press Esc to cancel";

    // 点选期间允许网页临时接键盘（以便按 Esc 退出），结束后由聊天输入框重新获焦。
    contents.focus();
    let raw: RawPickerResult;
    try {
      raw = (await contents.executeJavaScript(
        buildStartElementPickerScript({ hintText }),
        true,
      )) as RawPickerResult;
    } catch {
      return null;
    }
    if (!raw || raw.cancelled) return null;

    // 等一帧让页面把高亮遮罩层彻底卸掉，再截局部干净画面。
    await sleep(35);
    return this.#finalizePickedElement(entry, raw);
  }

  async cancelPickElement(id: string): Promise<void> {
    const entry = this.#views.get(id);
    if (!entry || entry.view.webContents.isDestroyed()) return;
    await entry.view.webContents
      .executeJavaScript(buildCancelElementPickerScript(), true)
      .catch(() => {});
  }

  async captureForChat(id: string): Promise<BrowserChatCaptureResult> {
    const entry = this.#entry(id);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");

    const image = await withTimeout(
      contents.capturePage(undefined, { stayHidden: !entry.visible }),
      10_000,
      "页面截图超时，请稍后重试",
    );
    if (image.isEmpty()) {
      throw new Error("页面当前画面为空，请稍后重试");
    }
    const png = image.toPNG();
    const path = await this.#saveTempBrowserPng("browser-shot", png);
    const size = image.getSize();
    return {
      path,
      pageUrl: currentPageUrl(contents, entry.url),
      pageTitle: entry.title || contents.getTitle() || undefined,
      width: size.width,
      height: size.height,
      viewportWidth:
        entry.emulation.mode === "emulated" ? entry.emulation.width : entry.bounds.width,
      viewportHeight:
        entry.emulation.mode === "emulated" ? entry.emulation.height : entry.bounds.height,
    };
  }

  close(id: string): void {
    const entry = this.#views.get(id);
    this.#resolvePendingOpen(id);
    if (!entry) return;
    this.#clearRetryTimer(entry);
    entry.disposeFocusGuard?.();
    this.#views.delete(id);
    this.#viewsByContentsId.delete(entry.contentsId);
    this.#notifyLoadWaiters(entry, { type: "closed" });
    this.#window()?.contentView.removeChildView(entry.view);
    if (!entry.view.webContents.isDestroyed()) {
      if (entry.view.webContents.debugger.isAttached()) {
        try {
          entry.view.webContents.debugger.detach();
        } catch {}
      }
      if (entry.view.webContents.isDevToolsOpened()) {
        entry.view.webContents.closeDevTools();
      }
      entry.view.webContents.close();
    }
  }

  closeAll(): void {
    for (const id of [...this.#views.keys()]) this.close(id);
    networkObservers.delete(this.#onNetworkEvent);
    this.#focusGuard.dispose();
  }

  /** 清掉内置浏览器的 cookie、缓存和网站数据；传 origin 时只清对应站点，保留其它网站的登录态。 */
  async clearData(origin?: string): Promise<void> {
    const browser = browserSession();
    const trimmed = origin?.trim();
    if (trimmed) {
      const parsed = new URL(parseUrl(trimmed));
      await browser.clearStorageData({ origin: parsed.origin });
      await browser.clearCache();
      return;
    }
    await browser.clearStorageData();
    await browser.clearCache();
  }

  // ---- BrowserMcpController 实现 ----

  listTabs(): BrowserTabInfo[] {
    const entries = [...this.#views.values()];
    const activeId = entries.length > 0 ? this.#pickActiveEntry(entries)?.id : undefined;
    return entries.map((entry) => this.#tabInfo(entry, entry.id === activeId));
  }

  async openTab(input: {
    url: string;
    waitUntil?: BrowserWaitUntil;
    timeoutMs?: number;
  }): Promise<BrowserTabInfo> {
    const target = parseUrl(input.url);
    const tabId = randomUUID();
    const waitUntil = input.waitUntil ?? "load";
    const timeoutMs = this.#clampTimeout(input.timeoutMs, 15_000, 60_000);
    const shouldRestoreFocus = this.#focusGuard.captureMainFocus();

    const handoff = this.#waitForUiOpen(tabId, UI_OPEN_HANDOFF_MS);
    this.#onControl?.({ type: "openTab", tabId, url: target, activate: true });
    await handoff;

    let entry = this.#views.get(tabId);
    if (!entry) {
      // 右侧栏没挂载（比如窗口不在 Coding 页或处于隐藏态）时，主进程先在后台建起 WebContentsView，
      // 共享同一份 persist:browser 登录态；等用户点开右侧栏时再通过 open() 接管过去。
      entry = this.#createEntry(tabId, target, DEFAULT_VIEW_BOUNDS, true);
      entry.visible = false;
      const window = this.#window();
      if (window && !window.isDestroyed()) {
        window.contentView.addChildView(entry.view);
        entry.view.setBounds(toBounds(DEFAULT_VIEW_BOUNDS));
        entry.view.setVisible(false);
      }
      void entry.view.webContents.loadURL(target).catch(() => {});
    }
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");

    await this.#waitForNavigation(entry, waitUntil, timeoutMs);
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
    return this.#tabInfo(entry, true);
  }

  async selectTab(tabId: string): Promise<BrowserTabInfo> {
    const entry = this.#resolveTab(tabId);
    const shouldRestoreFocus = this.#focusGuard.captureMainFocus();
    entry.lastActiveAt = Date.now();
    this.#onControl?.({ type: "focusTab", tabId: entry.id, url: entry.url });
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
    return this.#tabInfo(entry, true);
  }

  async closeTab(tabId?: string): Promise<{ closedTabId: string }> {
    const entry = this.#resolveTab(tabId);
    const id = entry.id;
    this.close(id);
    this.#onControl?.({ type: "closeTab", tabId: id });
    return { closedTabId: id };
  }

  async navigateTab(input: {
    tabId?: string;
    url?: string;
    action?: BrowserNavigateAction;
    waitUntil?: BrowserWaitUntil;
    timeoutMs?: number;
  }): Promise<BrowserTabInfo> {
    const action = input.action ?? (input.url ? "goto" : "reload");
    if (!input.tabId && this.#views.size === 0 && action === "goto" && input.url) {
      return this.openTab({
        url: input.url,
        waitUntil: input.waitUntil,
        timeoutMs: input.timeoutMs,
      });
    }

    const entry = this.#resolveTab(input.tabId);
    const waitUntil = input.waitUntil ?? "load";
    const timeoutMs = this.#clampTimeout(input.timeoutMs, 15_000, 60_000);
    const shouldRestoreFocus = this.#focusGuard.captureMainFocus();

    if (action === "goto") {
      if (!input.url?.trim()) throw new Error("action 为 goto 时必须提供 url");
      const target = parseUrl(input.url);
      this.#prepareNavigation(entry, target);
      void entry.view.webContents.loadURL(target).catch(() => {});
    } else if (action === "back") {
      const history = entry.view.webContents.navigationHistory;
      if (!history.canGoBack()) throw new Error("当前标签页没有可后退的历史记录");
      this.#prepareNavigation(entry);
      history.goBack();
    } else if (action === "forward") {
      const history = entry.view.webContents.navigationHistory;
      if (!history.canGoForward()) throw new Error("当前标签页没有可前进的历史记录");
      this.#prepareNavigation(entry);
      history.goForward();
    } else {
      const hadLoadError = Boolean(entry.lastLoadError);
      this.#prepareNavigation(entry);
      this.#reloadContents(entry, hadLoadError);
    }
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");

    await this.#waitForNavigation(entry, waitUntil, timeoutMs);
    if (shouldRestoreFocus) this.#focusGuard.scheduleRestoreMainFocus("browser");
    const activeId = this.#pickActiveEntry([...this.#views.values()])?.id;
    return this.#tabInfo(entry, entry.id === activeId);
  }

  async snapshot(input?: {
    tabId?: string;
    selector?: string;
    maxElements?: number;
    maxTextLength?: number;
  }): Promise<BrowserSnapshotResult> {
    const entry = this.#resolveTab(input?.tabId);
    const raw = await this.#exec<{ error: string } | Omit<BrowserSnapshotResult, "tabId">>(
      entry,
      buildSnapshotScript(input),
    );
    if ("error" in raw) throw new Error(raw.error);
    return {
      tabId: entry.id,
      ...raw,
    };
  }

  async screenshot(input?: {
    tabId?: string;
    format?: "png" | "jpeg";
    quality?: number;
    maxWidth?: number;
  }): Promise<BrowserScreenshotResult> {
    const entry = this.#resolveTab(input?.tabId);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");

    let image = await withTimeout(
      contents.capturePage(undefined, { stayHidden: !entry.visible }),
      10_000,
      "页面截图超时，请稍后重试",
    );
    if (image.isEmpty()) {
      throw new Error("页面当前画面为空（可能还在加载中），请稍后再试或先打开右侧浏览器面板");
    }

    const maxWidth = Math.max(200, Math.min(3840, Math.round(input?.maxWidth ?? 1280)));
    const initialSize = image.getSize();
    if (initialSize.width > maxWidth) {
      image = image.resize({ width: maxWidth });
    }

    const finalSize = image.getSize();
    const format = input?.format === "png" ? "png" : "jpeg";
    const quality = Math.max(10, Math.min(100, Math.round(input?.quality ?? 82)));
    const buffer = format === "png" ? image.toPNG() : image.toJPEG(quality);

    return {
      tabId: entry.id,
      url: contents.getURL() || entry.url,
      title: entry.title || contents.getTitle(),
      mimeType: format === "png" ? "image/png" : "image/jpeg",
      dataBase64: buffer.toString("base64"),
      width: finalSize.width,
      height: finalSize.height,
    };
  }

  async click(input: {
    tabId?: string;
    ref?: string;
    selector?: string;
    x?: number;
    y?: number;
    button?: "left" | "middle" | "right";
    doubleClick?: boolean;
  }): Promise<BrowserClickResult> {
    const entry = this.#resolveTab(input.tabId);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");

    let x: number;
    let y: number;
    let tag: string | undefined;
    let text: string | undefined;

    if (input.ref?.trim() || input.selector?.trim()) {
      const resolved = await this.#exec<
        | { found: false; reason: string }
        | {
            found: true;
            x: number;
            y: number;
            width: number;
            height: number;
            tag: string;
            disabled: boolean;
            text: string;
          }
      >(
        entry,
        buildResolveElementCenterScript({
          ref: input.ref?.trim(),
          selector: input.selector?.trim(),
        }),
      );
      if (!resolved.found) throw new Error(resolved.reason);
      if (resolved.disabled) throw new Error("目标元素处于禁用状态，无法点击");
      x = resolved.x;
      y = resolved.y;
      tag = resolved.tag;
      text = resolved.text || undefined;
    } else if (typeof input.x === "number" && typeof input.y === "number") {
      if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || input.x < 0 || input.y < 0) {
        throw new Error("点击坐标无效");
      }
      x = Math.round(input.x);
      y = Math.round(input.y);
    } else {
      throw new Error("点击需要提供 ref、selector 或 x/y 坐标");
    }

    const button = input.button ?? "left";
    const scale = entry.emulation.mode === "emulated" ? entry.emulation.scale : 1;
    const viewX = Math.max(0, Math.round(x * scale));
    const viewY = Math.max(0, Math.round(y * scale));
    await this.#focusGuard.runWithSyntheticFocus(entry.id, true, async () => {
      contents.sendInputEvent({ type: "mouseMove", x: viewX, y: viewY });
      contents.sendInputEvent({
        type: "mouseDown",
        x: viewX,
        y: viewY,
        button,
        clickCount: 1,
      });
      await sleep(20);
      if (!contents.isDestroyed()) {
        contents.sendInputEvent({
          type: "mouseUp",
          x: viewX,
          y: viewY,
          button,
          clickCount: 1,
        });
      }
      if (input.doubleClick && !contents.isDestroyed()) {
        await sleep(20);
        contents.sendInputEvent({
          type: "mouseDown",
          x: viewX,
          y: viewY,
          button,
          clickCount: 2,
        });
        await sleep(20);
        if (!contents.isDestroyed()) {
          contents.sendInputEvent({
            type: "mouseUp",
            x: viewX,
            y: viewY,
            button,
            clickCount: 2,
          });
        }
      }
    });
    await sleep(100);

    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      title: contents.isDestroyed() ? entry.title : entry.title || contents.getTitle(),
      clicked: { x, y, ...(tag ? { tag } : {}), ...(text ? { text } : {}) },
    };
  }

  async hover(input: {
    tabId?: string;
    ref?: string;
    selector?: string;
    x?: number;
    y?: number;
  }): Promise<BrowserHoverResult> {
    const entry = this.#resolveTab(input.tabId);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");

    let x: number;
    let y: number;
    let tag: string | undefined;
    let text: string | undefined;

    if (input.ref?.trim() || input.selector?.trim()) {
      const resolved = await this.#exec<
        | { found: false; reason: string }
        | {
            found: true;
            x: number;
            y: number;
            width: number;
            height: number;
            tag: string;
            disabled: boolean;
            text: string;
          }
      >(
        entry,
        buildResolveElementCenterScript({
          ref: input.ref?.trim(),
          selector: input.selector?.trim(),
        }),
      );
      if (!resolved.found) throw new Error(resolved.reason);
      x = resolved.x;
      y = resolved.y;
      tag = resolved.tag;
      text = resolved.text || undefined;
    } else if (typeof input.x === "number" && typeof input.y === "number") {
      if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || input.x < 0 || input.y < 0) {
        throw new Error("悬停坐标无效");
      }
      x = Math.round(input.x);
      y = Math.round(input.y);
    } else {
      throw new Error("悬停需要提供 ref、selector 或 x/y 坐标");
    }

    const scale = entry.emulation.mode === "emulated" ? entry.emulation.scale : 1;
    const viewX = Math.max(0, Math.round(x * scale));
    const viewY = Math.max(0, Math.round(y * scale));
    await this.#focusGuard.runWithSyntheticFocus(entry.id, false, async () => {
      contents.sendInputEvent({ type: "mouseMove", x: viewX, y: viewY });
    });
    await sleep(80);

    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      title: contents.isDestroyed() ? entry.title : entry.title || contents.getTitle(),
      hovered: { x, y, ...(tag ? { tag } : {}), ...(text ? { text } : {}) },
    };
  }

  async resizeViewport(input: {
    tabId?: string;
    preset?: BrowserResizePreset;
    width?: number;
    height?: number;
    mobile?: boolean;
    colorScheme?: BrowserColorScheme;
    reducedMotion?: BrowserReducedMotion;
  }): Promise<BrowserResizeResult> {
    const entry = this.#resolveTab(input.tabId);
    let width: number | null | undefined;
    let height: number | null | undefined;
    let mobile = input.mobile;

    if (input.preset) {
      if (input.preset === "responsive") {
        width = null;
        height = null;
        mobile = false;
      } else if (input.preset === "mobile-sm") {
        width = 320;
        height = 568;
        mobile = mobile ?? true;
      } else if (input.preset === "mobile") {
        width = 390;
        height = 844;
        mobile = mobile ?? true;
      } else if (input.preset === "tablet") {
        width = 768;
        height = 1024;
        mobile = mobile ?? true;
      } else if (input.preset === "desktop") {
        width = 1280;
        height = 800;
        mobile = mobile ?? false;
      } else if (input.preset === "wide") {
        width = 1440;
        height = 900;
        mobile = mobile ?? false;
      }
    } else if (typeof input.width === "number" || typeof input.height === "number") {
      if (typeof input.width !== "number" || typeof input.height !== "number") {
        throw new Error("自定义视口尺寸必须同时提供 width 和 height");
      }
      width = input.width;
      height = input.height;
    } else if (!input.colorScheme && !input.reducedMotion) {
      throw new Error("请提供 preset、width+height 或 color_scheme / reduced_motion");
    }

    // 后台未挂载 UI 的标签没有占位容器驱动 bounds，直接同步底层视图尺寸以保证截图分辨率一致。
    if (!entry.onEvent) {
      if (width === null && height === null) {
        entry.bounds = { ...DEFAULT_VIEW_BOUNDS };
        entry.view.setBounds(toBounds(DEFAULT_VIEW_BOUNDS));
      } else if (typeof width === "number" && typeof height === "number") {
        const w = clampEmulationDimension(width);
        const h = clampEmulationDimension(height);
        entry.bounds = { x: 0, y: 0, width: w, height: h };
        entry.view.setBounds(toBounds(entry.bounds));
      }
    }

    const state = await this.setEmulation(entry.id, {
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(!entry.onEvent ? { fitScale: 1 } : {}),
      ...(mobile !== undefined ? { mobile } : {}),
      ...(input.colorScheme ? { colorScheme: input.colorScheme } : {}),
      ...(input.reducedMotion ? { reducedMotion: input.reducedMotion } : {}),
    });
    await sleep(60);

    const contents = entry.view.webContents;
    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      mode: state.mode,
      width: state.width ?? entry.bounds.width,
      height: state.height ?? entry.bounds.height,
      scale: state.scale,
      mobile: state.mobile,
      colorScheme: state.colorScheme,
      reducedMotion: state.reducedMotion,
    };
  }

  async typeText(input: {
    tabId?: string;
    ref?: string;
    selector?: string;
    text: string;
    clear?: boolean;
    submit?: boolean;
  }): Promise<BrowserTypeResult> {
    const entry = this.#resolveTab(input.tabId);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");

    const ref = input.ref?.trim();
    const selector = input.selector?.trim();
    const clear = input.clear ?? Boolean(ref || selector);
    const result = await this.#focusGuard.runWithSyntheticFocus(entry.id, true, async () => {
      const typed = await this.#exec<
        { ok: false; error: string } | { ok: true; target: string; length: number }
      >(entry, buildTypeElementScript({ ref, selector }, input.text, clear));
      if (!typed.ok) throw new Error(typed.error);

      if (input.submit) {
        await this.pressKey({ tabId: entry.id, key: "Enter" });
      }
      return typed;
    });
    await sleep(60);

    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      title: contents.isDestroyed() ? entry.title : entry.title || contents.getTitle(),
      target: result.target,
      length: result.length,
      submitted: Boolean(input.submit),
    };
  }

  async pressKey(input: { tabId?: string; key: string }): Promise<{ tabId: string; key: string }> {
    const entry = this.#resolveTab(input.tabId);
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");

    const parsed = parseKeyCombo(input.key);
    await this.#focusGuard.runWithSyntheticFocus(entry.id, true, async () => {
      contents.sendInputEvent({
        type: "keyDown",
        keyCode: parsed.keyCode,
        modifiers: parsed.modifiers,
      });
      if (parsed.char) {
        contents.sendInputEvent({
          type: "char",
          keyCode: parsed.char,
          modifiers: parsed.modifiers,
        });
      }
      await sleep(15);
      if (!contents.isDestroyed()) {
        contents.sendInputEvent({
          type: "keyUp",
          keyCode: parsed.keyCode,
          modifiers: parsed.modifiers,
        });
      }
    });
    return { tabId: entry.id, key: input.key };
  }

  async scroll(input?: {
    tabId?: string;
    ref?: string;
    selector?: string;
    direction?: "up" | "down" | "top" | "bottom";
    deltaX?: number;
    deltaY?: number;
  }): Promise<BrowserScrollResult> {
    const entry = this.#resolveTab(input?.tabId);
    const res = await this.#exec<
      | { ok: false; error: string }
      | {
          ok: true;
          x: number;
          y: number;
          scrollWidth: number;
          scrollHeight: number;
          clientWidth: number;
          clientHeight: number;
        }
    >(entry, buildScrollScript(input));
    if (!res.ok) throw new Error(res.error);
    const contents = entry.view.webContents;
    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      x: res.x,
      y: res.y,
      scrollWidth: res.scrollWidth,
      scrollHeight: res.scrollHeight,
      clientWidth: res.clientWidth,
      clientHeight: res.clientHeight,
    };
  }

  async waitFor(input: {
    tabId?: string;
    selector?: string;
    text?: string;
    ms?: number;
    timeoutMs?: number;
  }): Promise<BrowserWaitResult> {
    const entry = this.#resolveTab(input.tabId);
    const selector = input.selector?.trim();
    const text = input.text;
    const hasCondition = Boolean(selector || (text !== undefined && text !== ""));

    if (!hasCondition && input.ms === undefined) {
      throw new Error("请至少提供 selector、text 或 ms 中的一项");
    }

    const start = Date.now();
    if (!hasCondition && input.ms !== undefined) {
      const waitMs = Math.max(0, Math.min(15_000, Math.round(input.ms)));
      await sleep(waitMs);
      const contents = entry.view.webContents;
      return {
        tabId: entry.id,
        url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
        title: contents.isDestroyed() ? entry.title : entry.title || contents.getTitle(),
        satisfied: true,
        elapsedMs: Date.now() - start,
      };
    }

    const timeoutMs = this.#clampTimeout(input.timeoutMs, 10_000, 30_000);
    const deadline = start + timeoutMs;
    const script = buildCheckConditionScript({ selector, text });

    while (true) {
      const check = await this.#exec<{ error?: string; satisfied?: boolean }>(entry, script);
      if (check.error) throw new Error(check.error);
      if (check.satisfied) {
        const contents = entry.view.webContents;
        return {
          tabId: entry.id,
          url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
          title: contents.isDestroyed() ? entry.title : entry.title || contents.getTitle(),
          satisfied: true,
          elapsedMs: Date.now() - start,
        };
      }
      if (Date.now() >= deadline) {
        const targetDesc = [selector ? `选择器 ${selector}` : "", text ? `文本「${text}」` : ""]
          .filter(Boolean)
          .join(" 且 ");
        throw new Error(`等待超时（${timeoutMs}ms）：页面未出现${targetDesc}`);
      }
      await sleep(150);
    }
  }

  async readConsole(input?: {
    tabId?: string;
    level?: "all" | BrowserConsoleLevel;
    limit?: number;
    clear?: boolean;
  }): Promise<{
    tabId: string;
    url: string;
    entries: BrowserConsoleMessage[];
    totalCount: number;
  }> {
    const entry = this.#resolveTab(input?.tabId);
    const level = input?.level ?? "all";
    const limit = Math.max(1, Math.min(MAX_CONSOLE_MESSAGES, Math.round(input?.limit ?? 50)));
    const filtered =
      level === "all"
        ? entry.consoleMessages
        : entry.consoleMessages.filter((item) => item.level === level);
    const entries = filtered.slice(-limit);
    const totalCount = filtered.length;
    if (input?.clear) {
      entry.consoleMessages = [];
      entry.onEvent?.({ type: "consoleCleared" });
    }
    const contents = entry.view.webContents;
    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      entries,
      totalCount,
    };
  }

  async readNetwork(input?: {
    tabId?: string;
    onlyErrors?: boolean;
    resourceType?: string;
    limit?: number;
    clear?: boolean;
  }): Promise<{
    tabId: string;
    url: string;
    entries: BrowserNetworkEntry[];
    totalCount: number;
  }> {
    const entry = this.#resolveTab(input?.tabId);
    const limit = Math.max(1, Math.min(MAX_NETWORK_ENTRIES, Math.round(input?.limit ?? 50)));
    const wantedType = input?.resourceType?.trim().toLowerCase();
    const filtered = entry.networkEntries.filter((item) => {
      if (input?.onlyErrors && !item.failed) return false;
      if (wantedType && wantedType !== "all") {
        const actual = item.resourceType.toLowerCase();
        if (wantedType === "fetch" || wantedType === "xhr") {
          if (actual !== "xhr" && actual !== "fetch") return false;
        } else if (actual !== wantedType) {
          return false;
        }
      }
      return true;
    });
    const entries = filtered.slice(-limit);
    const totalCount = filtered.length;
    if (input?.clear) {
      entry.networkEntries = [];
    }
    const contents = entry.view.webContents;
    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      entries,
      totalCount,
    };
  }

  async evaluate(input: {
    tabId?: string;
    expression: string;
    timeoutMs?: number;
  }): Promise<BrowserEvaluateResult> {
    if (!input.expression.trim()) throw new Error("expression 不能为空");
    const entry = this.#resolveTab(input.tabId);
    const timeoutMs = this.#clampTimeout(input.timeoutMs, 10_000, 30_000);
    const res = await this.#exec<
      { ok: false; error: string } | { ok: true; result: string; truncated: boolean }
    >(entry, buildEvaluateScript(input.expression), timeoutMs);
    if (!res.ok) throw new Error(res.error);
    const contents = entry.view.webContents;
    return {
      tabId: entry.id,
      url: contents.isDestroyed() ? entry.url : contents.getURL() || entry.url,
      result: res.result,
      truncated: res.truncated,
    };
  }

  // ---- 内部辅助 ----

  #createEntry(
    id: string,
    initialUrl: string,
    rect: BrowserRect,
    createdByMcp: boolean,
    onEvent?: (event: BrowserEvent) => void,
  ): BrowserTabEntry {
    const view = new WebContentsView({
      webPreferences: {
        session: browserSession(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const entry: BrowserTabEntry = {
      id,
      contentsId: view.webContents.id,
      view,
      url: initialUrl,
      title: "",
      loading: true,
      domReady: false,
      loopbackRetryCount: 0,
      visible: !createdByMcp,
      bounds: { ...rect },
      emulation: { ...DEFAULT_EMULATION_STATE },
      defaultUserAgent: view.webContents.getUserAgent(),
      mobileUaApplied: false,
      lastActiveAt: Date.now(),
      onEvent,
      consoleMessages: [],
      networkEntries: [],
      createdByMcp,
      loadWaiters: new Set(),
    };
    this.#views.set(id, entry);
    this.#viewsByContentsId.set(entry.contentsId, entry);

    const contents = view.webContents;
    entry.disposeFocusGuard = this.#focusGuard.trackTab(id, contents);
    const emitLoad = (loading: boolean) => {
      const currentUrl = currentPageUrl(contents, entry.url);
      entry.url = currentUrl;
      entry.onEvent?.({
        type: "load",
        url: currentUrl,
        loading,
        ...this.#historyFlags(contents),
      });
    };

    contents.on("did-start-loading", () => {
      entry.loading = true;
      entry.domReady = false;
      entry.lastLoadError = undefined;
      entry.lastLoadFailure = undefined;
      emitLoad(true);
    });
    contents.on("dom-ready", () => {
      this.#clearRetryTimer(entry);
      entry.loopbackRetryCount = 0;
      entry.domReady = true;
      entry.url = currentPageUrl(contents, entry.url);
      this.#notifyLoadWaiters(entry, { type: "dom" });
    });
    contents.on("did-stop-loading", () => {
      if (entry.retryTimer) return;
      if (!entry.lastLoadError) {
        entry.loopbackRetryCount = 0;
      }
      entry.loading = false;
      entry.url = currentPageUrl(contents, entry.url);
      emitLoad(false);
      this.#notifyLoadWaiters(entry, { type: "load" });
    });
    contents.on("did-navigate-in-page", () => {
      const isLoading = contents.isLoading();
      entry.loading = isLoading;
      if (!isLoading) entry.domReady = true;
      emitLoad(isLoading);
      if (!isLoading) this.#notifyLoadWaiters(entry, { type: "load" });
    });
    contents.on("page-title-updated", (_event, title) => {
      entry.title = title;
      entry.onEvent?.({ type: "title", title });
    });
    // 记录全部级别的控制台输出，供 Agent 排障；error 级别同时同步到页面报错角标。
    contents.on("console-message", (details) => {
      const pageUrl = currentPageUrl(contents, entry.url);
      const msg: BrowserConsoleMessage = {
        level: details.level,
        message: details.message,
        ...(details.sourceId && { source: details.sourceId }),
        ...(details.lineNumber > 0 && { line: details.lineNumber }),
        pageUrl,
        at: Date.now(),
      };
      this.#pushConsole(entry, msg);
      if (details.level === "error") {
        entry.onEvent?.({
          type: "consoleError",
          error: {
            message: details.message,
            ...(details.sourceId && { source: details.sourceId }),
            ...(details.lineNumber > 0 && { line: details.lineNumber }),
            pageUrl,
            at: msg.at,
          },
        });
      }
    });
    contents.on("did-fail-load", (_event, code, description, failedUrl, isMainFrame) => {
      // -3 是「已取消」：用户点了停止、或者又跳到别的地址，不算报错。
      if (code === -3) return;
      const targetUrl =
        failedUrl && !failedUrl.startsWith("chrome-error://") ? failedUrl : entry.url;
      if (isMainFrame && shouldRetryLoopbackLoad(targetUrl, code, entry.loopbackRetryCount)) {
        const delay = loopbackRetryDelayMs(entry.loopbackRetryCount);
        if (delay !== undefined) {
          entry.loopbackRetryCount += 1;
          entry.loading = true;
          this.#clearRetryTimer(entry);
          entry.retryTimer = setTimeout(() => {
            entry.retryTimer = undefined;
            if (this.#views.get(id) !== entry || contents.isDestroyed()) return;
            void contents.loadURL(targetUrl).catch(() => {});
          }, delay);
          return;
        }
      }
      const message = `${isMainFrame ? "页面" : "页面里的子框架"}加载失败：${description}（${code}）`;
      const at = Date.now();
      this.#pushConsole(entry, {
        level: "error",
        message,
        pageUrl: targetUrl,
        at,
      });
      entry.onEvent?.({
        type: "consoleError",
        error: {
          message,
          pageUrl: targetUrl,
          at,
        },
      });
      if (isMainFrame) {
        this.#clearRetryTimer(entry);
        entry.loopbackRetryCount = 0;
        entry.loading = false;
        entry.lastLoadError = message;
        entry.lastLoadFailure = {
          url: targetUrl,
          code,
          description,
          message,
        };
        entry.onEvent?.({
          type: "loadFailed",
          url: targetUrl,
          code,
          description,
          message,
        });
        this.#notifyLoadWaiters(entry, { type: "error", error: message });
      }
    });
    contents.on("did-start-navigation", (details) => {
      if (details.isMainFrame && !details.isSameDocument) {
        if (entry.retryTimer) {
          this.#clearRetryTimer(entry);
          entry.loopbackRetryCount = 0;
        }
        entry.consoleMessages = [];
        entry.networkEntries = [];
        entry.domReady = false;
        entry.lastLoadError = undefined;
        entry.lastLoadFailure = undefined;
        entry.onEvent?.({ type: "consoleCleared" });
      }
    });
    contents.on("will-navigate", (event, next) => {
      try {
        if (!NAVIGABLE.has(new URL(next).protocol)) event.preventDefault();
      } catch {
        event.preventDefault();
      }
    });
    // 本地开发常用的自签名 HTTPS（如 mkcert / next --experimental-https）仅对本机回环放行，外网保持严格校验证书。
    contents.on("certificate-error", (event, certUrl, _error, _certificate, callback) => {
      if (isLoopbackUrl(certUrl)) {
        event.preventDefault();
        callback(true);
        return;
      }
      callback(false);
    });
    contents.on("zoom-changed", (_event, zoomDirection) => {
      if (contents.isDestroyed()) return;
      const delta = zoomDirection === "in" ? 0.1 : -0.1;
      const next = clampZoomFactor(contents.getZoomFactor() + delta);
      contents.setZoomFactor(next);
      entry.onEvent?.({ type: "zoom", factor: next });
    });
    contents.on("context-menu", (_event, params) => {
      this.#popupContextMenu(entry, params);
    });
    contents.setWindowOpenHandler(({ url: next }) => {
      if (isHttpUrl(next)) {
        entry.onEvent?.({ type: "newTab", url: next });
      }
      return { action: "deny" };
    });

    return entry;
  }

  #historyFlags(contents: WebContentsView["webContents"]): {
    canGoBack: boolean;
    canGoForward: boolean;
  } {
    if (contents.isDestroyed()) {
      return { canGoBack: false, canGoForward: false };
    }
    return {
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
    };
  }

  #popupContextMenu(entry: BrowserTabEntry, params: ContextMenuParams): void {
    const window = this.#window();
    const contents = entry.view.webContents;
    if (!window || window.isDestroyed() || contents.isDestroyed()) return;

    const zh = getMainLocale() === "zh-CN";
    const items: MenuItemConstructorOptions[] = [];

    if (params.linkURL && isHttpUrl(params.linkURL)) {
      const linkUrl = params.linkURL;
      items.push(
        {
          label: zh ? "在新标签页中打开链接" : "Open Link in New Tab",
          click: () => entry.onEvent?.({ type: "newTab", url: linkUrl }),
        },
        {
          label: zh ? "复制链接地址" : "Copy Link Address",
          click: () => clipboard.writeText(linkUrl),
        },
        { type: "separator" },
      );
    }

    if (params.mediaType === "image" && params.srcURL) {
      const srcUrl = params.srcURL;
      if (isHttpUrl(srcUrl)) {
        items.push({
          label: zh ? "在新标签页中打开图片" : "Open Image in New Tab",
          click: () => entry.onEvent?.({ type: "newTab", url: srcUrl }),
        });
      }
      items.push(
        {
          label: zh ? "复制图片" : "Copy Image",
          click: () => {
            if (!contents.isDestroyed()) contents.copyImageAt(params.x, params.y);
          },
        },
        {
          label: zh ? "复制图片地址" : "Copy Image Address",
          click: () => clipboard.writeText(srcUrl),
        },
        { type: "separator" },
      );
    }

    if (params.isEditable) {
      items.push(
        {
          label: zh ? "撤销" : "Undo",
          enabled: params.editFlags.canUndo,
          click: () => !contents.isDestroyed() && contents.undo(),
        },
        {
          label: zh ? "重做" : "Redo",
          enabled: params.editFlags.canRedo,
          click: () => !contents.isDestroyed() && contents.redo(),
        },
        { type: "separator" },
        {
          label: zh ? "剪切" : "Cut",
          enabled: params.editFlags.canCut,
          click: () => !contents.isDestroyed() && contents.cut(),
        },
        {
          label: zh ? "复制" : "Copy",
          enabled: params.editFlags.canCopy,
          click: () => !contents.isDestroyed() && contents.copy(),
        },
        {
          label: zh ? "粘贴" : "Paste",
          enabled: params.editFlags.canPaste,
          click: () => !contents.isDestroyed() && contents.paste(),
        },
        {
          label: zh ? "全选" : "Select All",
          enabled: params.editFlags.canSelectAll,
          click: () => !contents.isDestroyed() && contents.selectAll(),
        },
        { type: "separator" },
      );
    } else if (params.selectionText.trim().length > 0) {
      items.push(
        {
          label: zh ? "复制" : "Copy",
          click: () => !contents.isDestroyed() && contents.copy(),
        },
        { type: "separator" },
      );
    }

    const { canGoBack, canGoForward } = this.#historyFlags(contents);
    const pageUrl = currentPageUrl(contents, entry.url);
    items.push(
      {
        label: zh ? "后退" : "Back",
        enabled: canGoBack,
        click: () => {
          if (this.#views.has(entry.id)) this.go(entry.id, -1);
        },
      },
      {
        label: zh ? "前进" : "Forward",
        enabled: canGoForward,
        click: () => {
          if (this.#views.has(entry.id)) this.go(entry.id, 1);
        },
      },
      {
        label: zh ? "重新加载" : "Reload",
        click: () => {
          if (this.#views.has(entry.id)) this.reload(entry.id, false);
        },
      },
      {
        label: zh ? "硬刷新（忽略缓存）" : "Hard Reload (Ignore Cache)",
        click: () => {
          if (this.#views.has(entry.id)) this.reload(entry.id, true);
        },
      },
      { type: "separator" },
      {
        label: zh ? "复制页面 URL" : "Copy Page URL",
        enabled: isHttpUrl(pageUrl),
        click: () => {
          if (pageUrl) clipboard.writeText(pageUrl);
        },
      },
      {
        label: zh ? "在 Google Chrome 中打开" : "Open in Google Chrome",
        enabled: isHttpUrl(pageUrl),
        click: () => {
          if (isHttpUrl(pageUrl)) void openInChrome(pageUrl).catch(() => {});
        },
      },
      { type: "separator" },
      {
        label: zh ? "将此元素发给 AI" : "Send Element to AI",
        click: () => {
          void this.#inspectPointForChat(entry, params.x, params.y);
        },
      },
      {
        label: zh ? "检查元素" : "Inspect Element",
        click: () => {
          if (contents.isDestroyed()) return;
          if (!contents.isDevToolsOpened()) {
            contents.openDevTools({ mode: "detach", activate: true });
          }
          contents.inspectElement(params.x, params.y);
        },
      },
    );

    Menu.buildFromTemplate(items).popup({ window });
  }

  async #inspectPointForChat(entry: BrowserTabEntry, viewX: number, viewY: number): Promise<void> {
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) return;
    const scale =
      entry.emulation.mode === "emulated" && entry.emulation.scale > 0 ? entry.emulation.scale : 1;
    const clientX = Math.round(viewX / scale);
    const clientY = Math.round(viewY / scale);
    try {
      const raw = (await contents.executeJavaScript(
        buildInspectPointElementScript(clientX, clientY),
        true,
      )) as RawPickerResult;
      if (!raw || raw.cancelled) return;
      const picked = await this.#finalizePickedElement(entry, raw);
      entry.onEvent?.({ type: "elementPicked", element: picked });
    } catch {
      // 页面刚跳走或销毁时忽略。
    }
  }

  async #finalizePickedElement(
    entry: BrowserTabEntry,
    raw: Exclude<RawPickerResult, { cancelled: true }>,
  ): Promise<BrowserPickedElement> {
    const contents = entry.view.webContents;
    const pageUrl = currentPageUrl(contents, entry.url);
    const pageTitle =
      entry.title || (contents.isDestroyed() ? undefined : contents.getTitle() || undefined);

    let screenshotPath: string | undefined;
    if (!contents.isDestroyed() && raw.rect.width > 0 && raw.rect.height > 0) {
      try {
        const fullImage = await withTimeout(
          contents.capturePage(undefined, { stayHidden: !entry.visible }),
          3000,
          "元素截图超时",
        );
        if (!fullImage.isEmpty()) {
          const imgSize = fullImage.getSize();
          const ratioX = raw.viewportWidth > 0 ? imgSize.width / raw.viewportWidth : 1;
          const ratioY = raw.viewportHeight > 0 ? imgSize.height / raw.viewportHeight : 1;
          const pad = 12;
          const cropX = Math.max(0, Math.floor((raw.rect.x - pad) * ratioX));
          const cropY = Math.max(0, Math.floor((raw.rect.y - pad) * ratioY));
          const cropRight = Math.min(
            imgSize.width,
            Math.ceil((raw.rect.x + raw.rect.width + pad) * ratioX),
          );
          const cropBottom = Math.min(
            imgSize.height,
            Math.ceil((raw.rect.y + raw.rect.height + pad) * ratioY),
          );
          const cropWidth = cropRight - cropX;
          const cropHeight = cropBottom - cropY;
          if (cropWidth >= 4 && cropHeight >= 4) {
            const cropped = fullImage.crop({
              x: cropX,
              y: cropY,
              width: cropWidth,
              height: cropHeight,
            });
            screenshotPath = await this.#saveTempBrowserPng("browser-element", cropped.toPNG());
          }
        }
      } catch {
        // 截图失败不阻断文本样式上下文发送。
      }
    }

    return {
      pageUrl,
      ...(pageTitle ? { pageTitle } : {}),
      tag: raw.tag,
      ...(raw.id ? { id: raw.id } : {}),
      classes: raw.classes,
      selector: raw.selector,
      ...(raw.role ? { role: raw.role } : {}),
      ...(raw.ariaLabel ? { ariaLabel: raw.ariaLabel } : {}),
      ...(raw.text ? { text: raw.text } : {}),
      htmlPreview: raw.htmlPreview,
      rect: raw.rect,
      styles: raw.styles,
      ...(raw.componentName ? { componentName: raw.componentName } : {}),
      ...(raw.sourceFile ? { sourceFile: raw.sourceFile } : {}),
      ...(raw.sourceLine ? { sourceLine: raw.sourceLine } : {}),
      ...(screenshotPath ? { screenshotPath } : {}),
    };
  }

  async #saveTempBrowserPng(prefix: string, pngBytes: Buffer): Promise<string> {
    const dir =
      typeof app?.getPath === "function"
        ? join(app.getPath("userData"), "pasted-images")
        : join(tmpdir(), "sololab-browser-shots");
    await mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const filePath = join(dir, `${prefix}-${stamp}-${randomBytes(4).toString("hex")}.png`);
    await writeFile(filePath, pngBytes, { mode: 0o600 });
    return filePath;
  }

  #pushConsole(entry: BrowserTabEntry, message: BrowserConsoleMessage): void {
    entry.consoleMessages.push(message);
    if (entry.consoleMessages.length > MAX_CONSOLE_MESSAGES) {
      entry.consoleMessages.splice(0, entry.consoleMessages.length - MAX_CONSOLE_MESSAGES);
    }
  }

  #pushNetwork(entry: BrowserTabEntry, item: BrowserNetworkEntry): void {
    entry.networkEntries.push(item);
    if (entry.networkEntries.length > MAX_NETWORK_ENTRIES) {
      entry.networkEntries.splice(0, entry.networkEntries.length - MAX_NETWORK_ENTRIES);
    }
  }

  #replayToUi(entry: BrowserTabEntry, onEvent: (event: BrowserEvent) => void): void {
    const contents = entry.view.webContents;
    const currentUrl = currentPageUrl(contents, entry.url);
    onEvent({
      type: "load",
      url: currentUrl,
      loading: entry.loading,
      ...this.#historyFlags(contents),
    });
    if (!contents.isDestroyed()) {
      const factor = clampZoomFactor(contents.getZoomFactor());
      if (factor !== 1) onEvent({ type: "zoom", factor });
    }
    onEvent({ type: "emulation", state: entry.emulation });
    if (entry.lastLoadFailure) {
      onEvent({
        type: "loadFailed",
        ...entry.lastLoadFailure,
      });
    }
    const title =
      entry.title ||
      (entry.view.webContents.isDestroyed() ? "" : entry.view.webContents.getTitle());
    if (title) onEvent({ type: "title", title });
    for (const msg of entry.consoleMessages) {
      if (msg.level !== "error") continue;
      onEvent({
        type: "consoleError",
        error: {
          message: msg.message,
          ...(msg.source && { source: msg.source }),
          ...(msg.line && { line: msg.line }),
          pageUrl: msg.pageUrl,
          at: msg.at,
        },
      });
    }
    for (const net of entry.networkEntries) {
      if (!shouldSurfaceNetworkError(net)) continue;
      onEvent({
        type: "networkError",
        error: {
          method: net.method,
          url: net.url,
          resourceType: net.resourceType,
          ...(net.status !== undefined ? { status: net.status } : {}),
          ...(net.errorText ? { errorText: net.errorText } : {}),
          durationMs: net.durationMs,
          pageUrl: net.pageUrl,
          at: net.at,
        },
      });
    }
  }

  #applyDeviceMetrics(entry: BrowserTabEntry): void {
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) return;
    const state = entry.emulation;
    if (state.mode === "emulated" && state.width && state.height) {
      contents.enableDeviceEmulation({
        screenPosition: state.mobile ? "mobile" : "desktop",
        screenSize: { width: state.width, height: state.height },
        viewPosition: { x: 0, y: 0 },
        deviceScaleFactor: state.mobile ? 2 : 0,
        viewSize: { width: state.width, height: state.height },
        scale: state.scale,
      });
    } else {
      contents.disableDeviceEmulation();
    }
  }

  async #applyEmulation(entry: BrowserTabEntry): Promise<void> {
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) return;
    const state = entry.emulation;

    const wantMobileUa = state.mode === "emulated" && state.mobile;
    if (wantMobileUa && !entry.mobileUaApplied) {
      contents.setUserAgent(MOBILE_USER_AGENT);
      entry.mobileUaApplied = true;
    } else if (!wantMobileUa && entry.mobileUaApplied) {
      contents.setUserAgent(entry.defaultUserAgent);
      entry.mobileUaApplied = false;
    }

    this.#applyDeviceMetrics(entry);

    const needsCdp = wantMobileUa || state.colorScheme !== "auto" || state.reducedMotion !== "auto";
    if (!needsCdp && !contents.debugger.isAttached()) return;

    if (!contents.debugger.isAttached()) {
      try {
        contents.debugger.attach("1.3");
      } catch {
        return;
      }
    }

    await contents.debugger
      .sendCommand("Emulation.setTouchEmulationEnabled", {
        enabled: wantMobileUa,
        maxTouchPoints: wantMobileUa ? 5 : 0,
      })
      .catch(() => {});

    await contents.debugger
      .sendCommand("Emulation.setEmulatedMedia", {
        features: [
          {
            name: "prefers-color-scheme",
            value: state.colorScheme === "auto" ? "" : state.colorScheme,
          },
          {
            name: "prefers-reduced-motion",
            value: state.reducedMotion === "auto" ? "" : state.reducedMotion,
          },
        ],
      })
      .catch(() => {});

    if (!needsCdp && contents.debugger.isAttached()) {
      try {
        contents.debugger.detach();
      } catch {}
    }
  }

  #clearRetryTimer(entry: BrowserTabEntry): void {
    if (!entry.retryTimer) return;
    clearTimeout(entry.retryTimer);
    entry.retryTimer = undefined;
  }

  #reloadContents(entry: BrowserTabEntry, hadLoadError: boolean, ignoreCache = false): void {
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) return;
    const rawUrl = contents.getURL();
    if (shouldReloadViaLoadUrl(rawUrl, hadLoadError) && entry.url) {
      void contents.loadURL(entry.url).catch(() => {});
      return;
    }
    if (ignoreCache) {
      contents.reloadIgnoringCache();
      return;
    }
    contents.reload();
  }

  #prepareNavigation(entry: BrowserTabEntry, nextUrl?: string): void {
    this.#clearRetryTimer(entry);
    entry.loopbackRetryCount = 0;
    if (nextUrl) entry.url = nextUrl;
    entry.lastActiveAt = Date.now();
    entry.loading = true;
    entry.domReady = false;
    entry.lastLoadError = undefined;
    entry.lastLoadFailure = undefined;
  }

  #notifyLoadWaiters(entry: BrowserTabEntry, signal: LoadSignal): void {
    for (const waiter of [...entry.loadWaiters]) {
      waiter(signal);
    }
  }

  async #waitForNavigation(
    entry: BrowserTabEntry,
    waitUntil: BrowserWaitUntil,
    timeoutMs: number,
  ): Promise<void> {
    if (waitUntil === "none") return;
    if (entry.lastLoadError) throw new Error(entry.lastLoadError);
    if (waitUntil === "domcontentloaded" && (entry.domReady || !entry.loading)) return;
    if (waitUntil === "load" && !entry.loading) return;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        entry.loadWaiters.delete(onSignal);
      };
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };
      const onSignal = (signal: LoadSignal) => {
        if (signal.type === "error") {
          finish(new Error(signal.error));
          return;
        }
        if (signal.type === "closed") {
          finish(new Error("标签页在加载过程中被关闭"));
          return;
        }
        if (waitUntil === "domcontentloaded" && (signal.type === "dom" || signal.type === "load")) {
          finish();
          return;
        }
        if (waitUntil === "load" && signal.type === "load") {
          finish();
        }
      };
      const timer = setTimeout(() => {
        // 超时不阻断后续读取；有些长连接或大资源页面已经渲染完但一直不触发 stop-loading。
        finish();
      }, timeoutMs);
      entry.loadWaiters.add(onSignal);
    });
  }

  #waitForUiOpen(tabId: string, timeoutMs: number): Promise<void> {
    if (this.#views.has(tabId)) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#pendingUiOpens.delete(tabId);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.#pendingUiOpens.set(tabId, done);
    });
  }

  #resolvePendingOpen(tabId: string): void {
    this.#pendingUiOpens.get(tabId)?.();
  }

  #pickActiveEntry(entries: BrowserTabEntry[]): BrowserTabEntry | undefined {
    const visible = entries.filter((item) => item.visible);
    const pool = visible.length > 0 ? visible : entries;
    return pool.reduce<BrowserTabEntry | undefined>((best, cur) => {
      if (!best || cur.lastActiveAt > best.lastActiveAt) return cur;
      return best;
    }, undefined);
  }

  #resolveTab(tabId?: string): BrowserTabEntry {
    const wanted = tabId?.trim();
    if (wanted) {
      const found = this.#views.get(wanted);
      if (!found) {
        const list = [...this.#views.values()].map((item) => item.id).join(", ");
        throw new Error(
          list ? `找不到标签页 ${wanted}（当前打开：${list}）` : `找不到标签页 ${wanted}`,
        );
      }
      return found;
    }
    const entries = [...this.#views.values()];
    const active = this.#pickActiveEntry(entries);
    if (!active) {
      throw new Error("当前没有打开的内置浏览器标签页，请先调用 browser_open 打开网址");
    }
    return active;
  }

  #tabInfo(entry: BrowserTabEntry, active: boolean): BrowserTabInfo {
    const contents = entry.view.webContents;
    const url = currentPageUrl(contents, entry.url);
    const title = entry.title || (contents.isDestroyed() ? "" : contents.getTitle());
    const consoleErrors = entry.consoleMessages.filter((item) => item.level === "error").length;
    const networkErrors = entry.networkEntries.filter((item) =>
      shouldSurfaceNetworkError(item),
    ).length;
    const errorCount = consoleErrors + networkErrors;
    return {
      id: entry.id,
      url,
      title,
      loading: entry.loading,
      visible: entry.visible,
      active,
      errorCount,
    };
  }

  async #exec<T>(entry: BrowserTabEntry, script: string, timeoutMs = 10_000): Promise<T> {
    const contents = entry.view.webContents;
    if (contents.isDestroyed()) throw new Error("标签页已关闭");
    return withTimeout(
      contents.executeJavaScript(script, true) as Promise<T>,
      timeoutMs,
      `页面脚本执行超时（${timeoutMs}ms）`,
    );
  }

  #clampTimeout(value: number | undefined, fallback: number, max: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.max(200, Math.min(max, Math.round(value)));
  }

  #entry(id: string): BrowserTabEntry {
    const entry = this.#views.get(id);
    if (!entry) throw new Error("标签页不存在");
    return entry;
  }
}

function probeTcp(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(300, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * 本机这个端口有没有服务在听。启动服务后用它等端口就绪。
 * 同时探测 IPv4（127.0.0.1）和 IPv6（::1），避免只监听 IPv6 回环的开发服务（如 Vite / Node localhost）漏判。
 */
export function portOpen(port: number): Promise<boolean> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    let remaining = 2;
    const finish = (open: boolean) => {
      if (settled) return;
      if (open) {
        settled = true;
        resolve(true);
        return;
      }
      remaining -= 1;
      if (remaining === 0) {
        settled = true;
        resolve(false);
      }
    };
    void probeTcp("127.0.0.1", port).then(finish);
    void probeTcp("::1", port).then(finish);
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
