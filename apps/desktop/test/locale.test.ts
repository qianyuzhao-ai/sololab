import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MainLocaleStore } from "../src/main/locale.ts";
import { isLocalePreference, resolveAppLocale } from "../src/shared/locale.ts";

describe("locale 解析规则", () => {
  it("校验合法的语言偏好值", () => {
    expect(isLocalePreference("system")).toBe(true);
    expect(isLocalePreference("zh-CN")).toBe(true);
    expect(isLocalePreference("en")).toBe(true);
    expect(isLocalePreference("ja")).toBe(false);
    expect(isLocalePreference(null)).toBe(false);
  });

  it("按偏好与系统语言解析生效界面语言", () => {
    expect(resolveAppLocale("zh-CN", "en-US")).toBe("zh-CN");
    expect(resolveAppLocale("en", "zh-CN")).toBe("en");
    expect(resolveAppLocale("system", "zh-Hans-CN")).toBe("zh-CN");
    expect(resolveAppLocale("system", "zh-TW")).toBe("zh-CN");
    expect(resolveAppLocale("system", "en-US")).toBe("en");
    expect(resolveAppLocale("system", "ja-JP")).toBe("en");
    expect(resolveAppLocale("system", "")).toBe("zh-CN");
    expect(resolveAppLocale("system", undefined)).toBe("zh-CN");
  });
});

describe("MainLocaleStore", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("支持落盘持久化、重读恢复以及变更订阅通知", () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-locale-"));
    dirs.push(dir);
    const filePath = join(dir, "locale.json");

    const store = new MainLocaleStore({
      filePath,
      getSystemLocale: () => "en-US",
    });

    expect(store.getPreference()).toBe("system");
    expect(store.getLocale()).toBe("en");

    const listener = vi.fn();
    store.subscribe(listener);

    expect(store.setPreference("zh-CN")).toBe("zh-CN");
    expect(listener).toHaveBeenCalledWith("zh-CN", "zh-CN");
    expect(JSON.parse(readFileSync(filePath, "utf8"))).toEqual({ locale: "zh-CN" });

    // 重新实例化的 store 应读取上次落盘偏好
    const reloaded = new MainLocaleStore({
      filePath,
      getSystemLocale: () => "en-US",
    });
    expect(reloaded.getPreference()).toBe("zh-CN");
    expect(reloaded.getLocale()).toBe("zh-CN");
  });
});
