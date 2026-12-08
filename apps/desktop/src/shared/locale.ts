/**
 * 应用界面语言偏好与解析规则（主进程、预加载脚本与前端共用）。
 *
 * 只放纯 TypeScript 定义，不引 Node 或 Electron。
 */

export const LOCALE_PREFERENCES = ["system", "zh-CN", "en"] as const;
export type LocalePreference = (typeof LOCALE_PREFERENCES)[number];

export const APP_LOCALES = ["zh-CN", "en"] as const;
export type AppLocale = (typeof APP_LOCALES)[number];

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === "system" || value === "zh-CN" || value === "en";
}

export function isAppLocale(value: unknown): value is AppLocale {
  return value === "zh-CN" || value === "en";
}

/**
 * 把「语言偏好」解析成实际生效的界面语言。
 *
 * - 明确选了 zh-CN 或 en 时直接返回；
 * - 选了 system（跟随系统）时，以 zh 开头的系统语言走简体中文，其余一律走 English；
 * - 极少数拿不到系统语言的环境（比如无 DOM 单元测试）默认兜底简体中文。
 */
export function resolveAppLocale(
  preference: LocalePreference,
  systemLocale?: string | null,
): AppLocale {
  if (preference === "zh-CN" || preference === "en") return preference;
  const normalized = (systemLocale ?? "").trim().toLowerCase();
  if (!normalized) return "zh-CN";
  return normalized.startsWith("zh") ? "zh-CN" : "en";
}
