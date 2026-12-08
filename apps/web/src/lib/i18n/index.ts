/**
 * 前端轻量强类型国际化（i18n）引擎。
 *
 * 为什么自己写而不引入 i18next：
 * - 项目目前维护简体中文和 English 两套文案，自研百行工具零外部依赖；
 * - 英文词典用 TypeScript `satisfies Record<keyof typeof zhCN, string>` 约束，漏翻或拼错 key 在 typecheck 直接报错；
 * - 直接复用 preferences.ts 的 useSyncExternalStore，切语言时主窗口、托盘 Popover、截屏层全部即时刷新，不用套 Provider。
 */
import { type AppLocale, resolveAppLocale } from "@sololab/desktop/api";
import { useCallback } from "react";
import { getPreferences, usePreferences } from "../preferences.ts";
import { canvasEn, canvasZhCN } from "./locales/canvas.ts";
import { codingEn, codingZhCN } from "./locales/coding.ts";
import { codingGitEn, codingGitZhCN } from "./locales/coding-git.ts";
import { codingPluginsEn, codingPluginsZhCN } from "./locales/coding-plugins.ts";
import { commonEn, commonZhCN } from "./locales/common.ts";
import { notesEn, notesZhCN } from "./locales/notes.ts";
import { screenshotEn, screenshotZhCN } from "./locales/screenshot.ts";
import { settingsEn, settingsZhCN } from "./locales/settings.ts";
import { trayEn, trayZhCN } from "./locales/tray.ts";

export type { AppLocale };

export const MESSAGES_ZH_CN = {
  ...commonZhCN,
  ...settingsZhCN,
  ...screenshotZhCN,
  ...trayZhCN,
  ...canvasZhCN,
  ...notesZhCN,
  ...codingZhCN,
  ...codingGitZhCN,
  ...codingPluginsZhCN,
} as const;

export type MessageKey = keyof typeof MESSAGES_ZH_CN;

export const MESSAGES_EN: Record<MessageKey, string> = {
  ...commonEn,
  ...settingsEn,
  ...screenshotEn,
  ...trayEn,
  ...canvasEn,
  ...notesEn,
  ...codingEn,
  ...codingGitEn,
  ...codingPluginsEn,
} satisfies Record<MessageKey, string>;

export const MESSAGES: Record<AppLocale, Record<MessageKey, string>> = {
  "zh-CN": MESSAGES_ZH_CN,
  en: MESSAGES_EN,
};

export type MessageParams = Record<string, string | number>;

let testSystemLanguage: string | undefined;

/** 仅用于测试环境固定系统语言，避免受 Node/jsdom/CI runner 默认语言或 vi.stubGlobal("navigator") 影响。 */
export function setTestSystemLanguage(language: string | undefined): void {
  testSystemLanguage = language;
}

function readBrowserLanguage(): string | undefined {
  if (testSystemLanguage !== undefined) return testSystemLanguage;
  if (typeof navigator === "undefined") return undefined;
  return navigator.language;
}

/** 获取当前生效的界面语言（非 React 逻辑、回调和工具函数用）。 */
export function getLocale(): AppLocale {
  return resolveAppLocale(getPreferences().locale, readBrowserLanguage());
}

/** 订阅当前生效的界面语言（React 组件里用，切语言自动重渲染）。 */
export function useLocale(): AppLocale {
  const { locale } = usePreferences();
  return resolveAppLocale(locale, readBrowserLanguage());
}

/** 把模板里的 `{key}` 替换成具体参数；没传的参数原样保留，方便排错。 */
export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** 按指定语言翻译文案（适合纯函数和单元测试）。 */
export function tFor(locale: AppLocale, key: MessageKey, params?: MessageParams): string {
  const template = MESSAGES[locale][key] ?? MESSAGES["zh-CN"][key];
  return formatMessage(template, params);
}

/** 按当前生效语言翻译文案（适合事件处理函数、Toast、非 React 模块）。 */
export function t(key: MessageKey, params?: MessageParams): string {
  return tFor(getLocale(), key, params);
}

/** React Hook：返回绑定当前语言的翻译函数 `t` 以及 `locale`。 */
export function useT() {
  const locale = useLocale();
  const translate = useCallback(
    (key: MessageKey, params?: MessageParams) => tFor(locale, key, params),
    [locale],
  );
  return { t: translate, locale };
}

/** 返回传给 Intl.* 的标准 BCP-47 区域标签。 */
export function intlLocaleTag(locale: AppLocale = getLocale()): string {
  return locale === "en" ? "en-US" : "zh-CN";
}

export function formatLocaleNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: AppLocale = getLocale(),
): string {
  return new Intl.NumberFormat(intlLocaleTag(locale), options).format(value);
}

export function formatLocaleDate(
  value: Date | number | string,
  options?: Intl.DateTimeFormatOptions,
  locale: AppLocale = getLocale(),
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(intlLocaleTag(locale), options).format(date);
}
