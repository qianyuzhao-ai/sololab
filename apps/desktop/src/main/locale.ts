/**
 * Electron 主进程语言偏好持久化与当前语言状态管理。
 *
 * 为什么单独存一份 userData/locale.json：
 * - 渲染进程的偏好存在 localStorage 里，主进程冷启动建 macOS 顶部菜单和托盘图标时还没加载页面；
 * - 在 userData 落一份轻量的 locale.json，冷启动就能直接用对的语言建菜单，避免先闪一下中文再跳英文；
 * - 界面切换语言后通过 app:set-locale IPC 同步过来，这里负责落盘并通知菜单栏/托盘即时刷新。
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  type AppLocale,
  isLocalePreference,
  type LocalePreference,
  resolveAppLocale,
} from "../shared/locale.ts";

export type MainLocaleStoreOptions = {
  filePath: string;
  getSystemLocale: () => string;
};

export class MainLocaleStore {
  readonly #filePath: string;
  readonly #getSystemLocale: () => string;
  readonly #listeners = new Set<(locale: AppLocale, preference: LocalePreference) => void>();
  #preference: LocalePreference = "system";

  constructor(options: MainLocaleStoreOptions) {
    this.#filePath = options.filePath;
    this.#getSystemLocale = options.getSystemLocale;
    this.#preference = this.#readFromDisk();
  }

  getPreference(): LocalePreference {
    return this.#preference;
  }

  getLocale(): AppLocale {
    return resolveAppLocale(this.#preference, this.#getSystemLocale());
  }

  setPreference(preference: LocalePreference): AppLocale {
    const prevPreference = this.#preference;
    const prevLocale = this.getLocale();
    this.#preference = preference;
    this.#writeToDisk(preference);
    const nextLocale = this.getLocale();
    if (prevPreference !== preference || prevLocale !== nextLocale) {
      for (const listener of this.#listeners) {
        listener(nextLocale, preference);
      }
    }
    return nextLocale;
  }

  subscribe(listener: (locale: AppLocale, preference: LocalePreference) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #readFromDisk(): LocalePreference {
    try {
      const raw = readFileSync(this.#filePath, "utf8");
      const parsed = JSON.parse(raw) as { locale?: unknown } | null;
      return isLocalePreference(parsed?.locale) ? parsed.locale : "system";
    } catch {
      return "system";
    }
  }

  #writeToDisk(preference: LocalePreference): void {
    try {
      mkdirSync(dirname(this.#filePath), { recursive: true });
      const tmp = `${this.#filePath}.tmp-${process.pid}-${Date.now()}`;
      writeFileSync(tmp, `${JSON.stringify({ locale: preference }, null, 2)}\n`, "utf8");
      renameSync(tmp, this.#filePath);
    } catch {
      // 落盘失败不影响本次会话里的实时语言切换。
    }
  }
}

let activeLocaleStore: MainLocaleStore | undefined;
let fallbackLocale: AppLocale = "zh-CN";

/** 在主进程启动早期登记全局语言存储实例。 */
export function registerMainLocaleStore(store: MainLocaleStore): void {
  activeLocaleStore = store;
}

/** 仅供单元测试临时切换主进程默认语言，生产环境应通过 MainLocaleStore 管理。 */
export function setMainLocaleForTesting(locale: AppLocale): void {
  activeLocaleStore = undefined;
  fallbackLocale = locale;
}

/** 读取主进程当前生效的界面语言。 */
export function getMainLocale(): AppLocale {
  return activeLocaleStore ? activeLocaleStore.getLocale() : fallbackLocale;
}
