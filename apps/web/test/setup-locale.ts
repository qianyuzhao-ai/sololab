/**
 * Vitest 测试环境的默认系统语言夹具。
 *
 * jsdom 与 GitHub Actions Linux runner 默认把 navigator.language 设为 en-US，
 * 会导致历史中文 UI 断言在不同机器上结果不一致。
 * 这里统一把测试环境的默认系统语言固定为 zh-CN；需要测试英文或跟随系统逻辑时，
 * 直接通过 setPreferences({ locale: "en" }) 或 resolveAppLocale("system", "en-US") 显式指定。
 */
if (typeof navigator !== "undefined") {
  try {
    Object.defineProperty(navigator, "language", {
      configurable: true,
      get: () => "zh-CN",
    });
  } catch {
    // 忽略只读环境
  }
}
