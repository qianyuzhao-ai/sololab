import { isLocalePreference, type LocalePreference, resolveAppLocale } from "@sololab/desktop/api";
import { useSyncExternalStore } from "react";
import { desktop, isDesktop } from "./platform.ts";

export const PREFERENCES_KEY = "sololab.preferences";
export type CodingDefaultPermission = "agent" | "default" | "accept-edits" | "auto" | "plan";
export type ScrollbarVisibility = "system" | "hidden";
export type MenuStyle = "system" | "sololab";
export type CodingFontSize = "compact" | "standard" | "large";
export type CodingFontSizeOption = {
  value: CodingFontSize;
  px: 12 | 14 | 16;
  codePx: 11 | 13 | 14;
};

export const CODING_FONT_SIZE_OPTIONS = [
  { value: "compact", px: 12, codePx: 11 },
  { value: "standard", px: 14, codePx: 13 },
  { value: "large", px: 16, codePx: 14 },
] as const satisfies readonly CodingFontSizeOption[];

const CODING_FONT_SIZE_OPTION_MAP: Record<CodingFontSize, CodingFontSizeOption> = {
  compact: CODING_FONT_SIZE_OPTIONS[0],
  standard: CODING_FONT_SIZE_OPTIONS[1],
  large: CODING_FONT_SIZE_OPTIONS[2],
};

export function getCodingFontSizeOption(size: CodingFontSize): CodingFontSizeOption {
  return CODING_FONT_SIZE_OPTION_MAP[size];
}

export type ContentWidth = "720" | "960" | "1200" | "full";
export type ContentWidthOption = {
  value: ContentWidth;
  label: string;
  sizeLabel: string;
  description: string;
};

export const CONTENT_WIDTH_OPTIONS = [
  { value: "720", label: "标准", sizeLabel: "720px", description: "紧凑阅读" },
  { value: "960", label: "宽屏", sizeLabel: "960px", description: "兼顾代码与表格" },
  { value: "1200", label: "超宽", sizeLabel: "1200px", description: "大屏宽内容" },
  { value: "full", label: "全宽", sizeLabel: "Full", description: "随窗口自适应" },
] as const satisfies readonly ContentWidthOption[];

const CONTENT_WIDTH_OPTION_MAP: Record<ContentWidth, ContentWidthOption> = {
  "720": CONTENT_WIDTH_OPTIONS[0],
  "960": CONTENT_WIDTH_OPTIONS[1],
  "1200": CONTENT_WIDTH_OPTIONS[2],
  full: CONTENT_WIDTH_OPTIONS[3],
};

export function getContentWidthOption(width: ContentWidth): ContentWidthOption {
  return CONTENT_WIDTH_OPTION_MAP[width];
}

// Coding 主区左右各有 36px（px-9）安全内边距，给左侧消息轮次圆点留出空位。
// 这里把 max-w 加 72px，保证正文和输入框净宽正好落在 720 / 960 / 1200；
// 全宽用 max-w-full 而不是 max-w-none，这样浏览器能顺滑过渡宽度变化。
const CODING_CONTENT_WIDTH_CLASSES: Record<ContentWidth, string> = {
  "720": "max-w-[792px]",
  "960": "max-w-[1032px]",
  "1200": "max-w-[1272px]",
  full: "max-w-full",
};

export function codingContentWidthClass(width: ContentWidth): string {
  return CODING_CONTENT_WIDTH_CLASSES[width];
}

// 笔记正文容器内 BlockNote 两侧各有 62px（编辑器 54px + 块内边距 8px，共 124px）留白用于手柄。
// max-w 加上 124px 后，文字排版区域正好对应 720 / 960 / 1200。
const NOTES_CONTENT_WIDTH_CLASSES: Record<ContentWidth, string> = {
  "720": "max-w-[844px]",
  "960": "max-w-[1084px]",
  "1200": "max-w-[1324px]",
  full: "max-w-full",
};

export function notesContentWidthClass(width: ContentWidth): string {
  return NOTES_CONTENT_WIDTH_CLASSES[width];
}

export type Preferences = {
  theme: "system" | "light" | "dark";
  locale: LocalePreference;
  scrollbarVisibility: ScrollbarVisibility;
  /** 右键与操作菜单外观：跟随系统（Mac 原生风格）或 SoloLab 自定义风格。 */
  menuStyle: MenuStyle;
  codingFollowUp: "steer" | "queue";
  codingRestoreLastSession: boolean;
  codingDefaultPermission: CodingDefaultPermission;
  codingDesktopNotifications: boolean;
  codingDesktopNotificationSound: boolean;
  codingFontSize: CodingFontSize;
  codingContentWidth: ContentWidth;
  notesContentWidth: ContentWidth;
};
export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  locale: "system",
  scrollbarVisibility: "system",
  menuStyle: "system",
  codingFollowUp: "queue",
  codingRestoreLastSession: true,
  codingDefaultPermission: "agent",
  codingDesktopNotifications: true,
  codingDesktopNotificationSound: true,
  codingFontSize: "standard",
  codingContentWidth: "720",
  notesContentWidth: "720",
};

const VALID_CODING_DEFAULT_PERMISSIONS = new Set<CodingDefaultPermission>([
  "agent",
  "default",
  "accept-edits",
  "auto",
  "plan",
]);

const VALID_CONTENT_WIDTHS = new Set<ContentWidth>(["720", "960", "1200", "full"]);
const VALID_CODING_FONT_SIZES = new Set<CodingFontSize>(["compact", "standard", "large"]);

function parseCodingFontSize(value: unknown): CodingFontSize {
  return typeof value === "string" && VALID_CODING_FONT_SIZES.has(value as CodingFontSize)
    ? (value as CodingFontSize)
    : "standard";
}

function parseContentWidth(value: unknown): ContentWidth {
  return typeof value === "string" && VALID_CONTENT_WIDTHS.has(value as ContentWidth)
    ? (value as ContentWidth)
    : "720";
}

export function parsePreferences(raw: string | null): Preferences {
  try {
    const value = JSON.parse(raw ?? "null");
    const codingDefaultPermission =
      typeof value?.codingDefaultPermission === "string" &&
      VALID_CODING_DEFAULT_PERMISSIONS.has(value.codingDefaultPermission as CodingDefaultPermission)
        ? (value.codingDefaultPermission as CodingDefaultPermission)
        : "agent";
    return {
      theme: value?.theme === "light" || value?.theme === "dark" ? value.theme : "system",
      locale: isLocalePreference(value?.locale) ? value.locale : "system",
      scrollbarVisibility: value?.scrollbarVisibility === "hidden" ? "hidden" : "system",
      menuStyle: value?.menuStyle === "sololab" ? "sololab" : "system",
      codingFollowUp: value?.codingFollowUp === "steer" ? "steer" : "queue",
      codingRestoreLastSession:
        typeof value?.codingRestoreLastSession === "boolean"
          ? value.codingRestoreLastSession
          : true,
      codingDefaultPermission,
      codingDesktopNotifications:
        typeof value?.codingDesktopNotifications === "boolean"
          ? value.codingDesktopNotifications
          : true,
      codingDesktopNotificationSound:
        typeof value?.codingDesktopNotificationSound === "boolean"
          ? value.codingDesktopNotificationSound
          : true,
      codingFontSize: parseCodingFontSize(value?.codingFontSize),
      codingContentWidth: parseContentWidth(value?.codingContentWidth),
      notesContentWidth: parseContentWidth(value?.notesContentWidth),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function read(): Preferences {
  try {
    return parsePreferences(localStorage.getItem(PREFERENCES_KEY));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}
let current = read();
const listeners = new Set<() => void>();
const darkQuery =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : undefined;

/** 照 shadcn 的做法，深色就给 <html> 加 .dark。「跟随系统」看系统当前的深浅色。 */
export function isDarkTheme(theme: Preferences["theme"], systemDark: boolean): boolean {
  return theme === "dark" || (theme === "system" && systemDark);
}

function apply() {
  document.documentElement.classList.toggle(
    "dark",
    isDarkTheme(current.theme, darkQuery?.matches ?? false),
  );
  document.documentElement.lang = resolveAppLocale(current.locale, navigator.language);
  document.documentElement.dataset.scrollbar = current.scrollbarVisibility;
  document.documentElement.dataset.menuStyle = current.menuStyle;
  const fontOption = getCodingFontSizeOption(current.codingFontSize);
  document.documentElement.style.setProperty("--coding-font-size", `${fontOption.px}px`);
  document.documentElement.style.setProperty("--coding-code-font-size", `${fontOption.codePx}px`);
  // Mac App 里，红绿灯和窗口外观、顶部菜单栏、托盘提示由主进程控制，要单独同步。
  if (isDesktop) {
    void (desktop().app?.setTheme?.(current.theme) ?? Promise.resolve()).catch(() => {});
    void (desktop().app?.setLocale?.(current.locale) ?? Promise.resolve()).catch(() => {});
  }
}

if (typeof window !== "undefined") {
  apply();
  // 「跟随系统」时，系统切换深浅色要跟着切。
  darkQuery?.addEventListener("change", () => {
    if (current.theme === "system") apply();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== PREFERENCES_KEY && event.key !== null) return;
    current = read();
    apply();
    for (const listener of listeners) listener();
  });
}
export function setPreferences(patch: Partial<Preferences>) {
  const next = { ...current, ...patch };
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
  current = next;
  apply();
  for (const listener of listeners) listener();
}
export function getPreferences() {
  return current;
}
export function usePreferences() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPreferences,
    () => DEFAULT_PREFERENCES,
  );
}
export function isImeKey(event: { isComposing: boolean; keyCode?: number }) {
  // macOS WebKit 可能在选词的 keydown 之前结束 composition，此时按键码仍为 229。
  return event.isComposing || event.keyCode === 229;
}

export function shouldSendOnEnter(event: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode?: number;
}) {
  return event.key === "Enter" && !event.shiftKey && !isImeKey(event);
}
