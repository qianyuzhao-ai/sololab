/**
 * Vitest 测试环境的默认系统语言夹具。
 *
 * Node 24、jsdom、HappyDOM 与 GitHub Actions Linux runner 默认把 navigator.language 设为 en-US，
 * 而且部分测试还会通过 vi.stubGlobal("navigator", ...) 替换 navigator 对象。
 * 这里通过测试钩子统一把默认系统语言固定为 zh-CN；需要测试英文或跟随系统逻辑时，
 * 直接通过 setPreferences({ locale: "en" }) 或 setTestSystemLanguage("en-US") 显式指定。
 */
import { setTestSystemLanguage } from "../src/lib/i18n/index.ts";

setTestSystemLanguage("zh-CN");
