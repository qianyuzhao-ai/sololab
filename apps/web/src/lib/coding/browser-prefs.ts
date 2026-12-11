import type { BrowserRect } from "@sololab/desktop/api";
import { useSyncExternalStore } from "react";
import { t } from "../i18n/index.ts";

/** 内置浏览器的显示选项，存在本机。单独放一个文件，对话区判断要不要拦链接时不用加载整个浏览器面板。 */
export type Viewport =
  | "responsive"
  | "phone-sm"
  | "375x812"
  | "phone"
  | "tablet"
  | "1024x768"
  | "1280x800"
  | "1440x900";

export type TabViewport = Viewport | "custom";

export const VIEWPORTS: {
  value: Viewport;
  label: string;
  note?: string;
  size?: [number, number];
  mobile?: boolean;
}[] = [
  {
    value: "responsive",
    get label() {
      return t("coding.browser.viewport.responsive");
    },
  },
  {
    value: "phone-sm",
    get label() {
      return t("coding.browser.viewport.phoneSm");
    },
    note: "320 × 568",
    size: [320, 568],
    mobile: true,
  },
  {
    value: "375x812",
    label: "375 × 812",
    note: "iPhone mini",
    size: [375, 812],
    mobile: true,
  },
  {
    value: "phone",
    get label() {
      return t("coding.browser.viewport.phone");
    },
    note: "390 × 844",
    size: [390, 844],
    mobile: true,
  },
  {
    value: "tablet",
    get label() {
      return t("coding.browser.viewport.tablet");
    },
    note: "768 × 1024",
    size: [768, 1024],
    mobile: true,
  },
  { value: "1024x768", label: "1024 × 768", note: "4:3", size: [1024, 768], mobile: false },
  { value: "1280x800", label: "1280 × 800", note: "16:10", size: [1280, 800], mobile: false },
  { value: "1440x900", label: "1440 × 900", note: "16:10", size: [1440, 900], mobile: false },
];

export type ViewportSpec = {
  width: number;
  height: number;
  mobile: boolean;
};

export type ViewportPlacement = {
  bounds: BrowserRect;
  emulated: boolean;
  targetWidth: number | null;
  targetHeight: number | null;
  scale: number;
  mobile: boolean;
  localLeft: number;
  localTop: number;
};

const MIN_CUSTOM_DIM = 200;
const MAX_CUSTOM_DIM = 7680;
const MIN_FIT_SCALE = 0.15;
const FRAME_PADDING_PX = 12;

function clampDim(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(MIN_CUSTOM_DIM, Math.min(MAX_CUSTOM_DIM, Math.round(value)));
}

/** 根据视口预设、横竖屏翻转与自定义尺寸解析出真实模拟的 CSS 视口宽高。 */
export function resolveViewportSpec(
  viewport: TabViewport,
  options?: { rotated?: boolean; customSize?: [number, number]; customMobile?: boolean },
): ViewportSpec | null {
  if (viewport === "responsive") return null;
  let baseWidth = 1280;
  let baseHeight = 800;
  let mobile = false;

  if (viewport === "custom") {
    baseWidth = clampDim(options?.customSize?.[0] ?? 1280, 1280);
    baseHeight = clampDim(options?.customSize?.[1] ?? 800, 800);
    mobile = options?.customMobile ?? Math.min(baseWidth, baseHeight) <= 820;
  } else {
    const preset = VIEWPORTS.find((item) => item.value === viewport);
    if (!preset?.size) return null;
    [baseWidth, baseHeight] = preset.size;
    mobile = Boolean(preset.mobile);
  }

  const rotated = Boolean(options?.rotated);
  return {
    width: rotated ? baseHeight : baseWidth,
    height: rotated ? baseWidth : baseHeight,
    mobile,
  };
}

/**
 * 计算原生 WebContentsView 在占位容器内的实际屏幕位置与等比缩放比例：
 * - 自适应模式直接铺满容器；
 * - 固定视口模式下绝不把目标视口裁小，而是在容器放不下时按比例缩小（Zoom-to-Fit），让网页 CSS 媒体查询真实命中目标宽高。
 */
export function computeViewportPlacement(
  container: { left: number; top: number; width: number; height: number },
  spec: ViewportSpec | null,
): ViewportPlacement {
  if (!spec) {
    const width = Math.max(1, Math.round(container.width));
    const height = Math.max(1, Math.round(container.height));
    return {
      bounds: {
        x: Math.round(container.left),
        y: Math.round(container.top),
        width,
        height,
      },
      emulated: false,
      targetWidth: null,
      targetHeight: null,
      scale: 1,
      mobile: false,
      localLeft: 0,
      localTop: 0,
    };
  }

  const padX = container.width > FRAME_PADDING_PX * 4 ? FRAME_PADDING_PX : 0;
  const padY = container.height > FRAME_PADDING_PX * 4 ? FRAME_PADDING_PX : 0;
  const availW = Math.max(1, container.width - padX * 2);
  const availH = Math.max(1, container.height - padY * 2);
  const rawScale = Math.min(1, availW / spec.width, availH / spec.height);
  const scale = Math.round(Math.max(MIN_FIT_SCALE, rawScale) * 1000) / 1000;

  const boxWidth = Math.max(
    1,
    Math.min(Math.round(container.width), Math.round(spec.width * scale)),
  );
  const boxHeight = Math.max(
    1,
    Math.min(Math.round(container.height), Math.round(spec.height * scale)),
  );
  const localLeft = Math.max(0, Math.round((container.width - boxWidth) / 2));
  const localTop = Math.max(0, Math.round((container.height - boxHeight) / 2));

  return {
    bounds: {
      x: Math.round(container.left + localLeft),
      y: Math.round(container.top + localTop),
      width: boxWidth,
      height: boxHeight,
    },
    emulated: true,
    targetWidth: spec.width,
    targetHeight: spec.height,
    scale,
    mobile: spec.mobile,
    localLeft,
    localTop,
  };
}

export type BrowserPrefs = { viewport: Viewport; openLinksInBrowser: boolean };
export const BROWSER_PREFS_KEY = "sololab.coding.browser";
const DEFAULT_PREFS: BrowserPrefs = { viewport: "responsive", openLinksInBrowser: true };

export function readBrowserPrefs(): BrowserPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(BROWSER_PREFS_KEY) ?? "null");
    return {
      viewport: VIEWPORTS.some((item) => item.value === saved?.viewport)
        ? saved.viewport
        : DEFAULT_PREFS.viewport,
      openLinksInBrowser:
        typeof saved?.openLinksInBrowser === "boolean"
          ? saved.openLinksInBrowser
          : DEFAULT_PREFS.openLinksInBrowser,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

let currentBrowserPrefs: BrowserPrefs =
  typeof window !== "undefined" ? readBrowserPrefs() : DEFAULT_PREFS;
const browserListeners = new Set<() => void>();

export function setBrowserPrefs(
  updater: Partial<BrowserPrefs> | ((current: BrowserPrefs) => BrowserPrefs),
) {
  const next =
    typeof updater === "function"
      ? updater(currentBrowserPrefs)
      : { ...currentBrowserPrefs, ...updater };
  currentBrowserPrefs = next;
  try {
    localStorage.setItem(BROWSER_PREFS_KEY, JSON.stringify(next));
  } catch {
    // 存不了就只在这次生效。
  }
  for (const listener of browserListeners) listener();
}

export function useBrowserPrefs(): readonly [BrowserPrefs, typeof setBrowserPrefs] {
  const snapshot = useSyncExternalStore(
    (listener) => {
      browserListeners.add(listener);
      return () => browserListeners.delete(listener);
    },
    () => currentBrowserPrefs,
    () => DEFAULT_PREFS,
  );
  return [snapshot, setBrowserPrefs] as const;
}
