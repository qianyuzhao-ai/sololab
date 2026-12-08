import { afterEach, describe, expect, it } from "vitest";
import {
  MAIN_MESSAGES_EN,
  MAIN_MESSAGES_ZH_CN,
  type MainMessageKey,
  mt,
  mtFor,
} from "../src/main/i18n/index.ts";
import { setMainLocaleForTesting } from "../src/main/locale.ts";

const PLACEHOLDER_RE = /\{([A-Za-z0-9_]+)\}/g;
const CJK_RE = /[\u4e00-\u9fff]/;

function extractPlaceholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER_RE)]
    .map((m) => m[1] ?? "")
    .filter(Boolean)
    .sort();
}

describe("主进程国际化词典 main/i18n", () => {
  afterEach(() => {
    setMainLocaleForTesting("zh-CN");
  });

  it("中英文词条键集合完全一致且非空", () => {
    const zhKeys = Object.keys(MAIN_MESSAGES_ZH_CN).sort();
    const enKeys = Object.keys(MAIN_MESSAGES_EN).sort();
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys as MainMessageKey[]) {
      expect(MAIN_MESSAGES_ZH_CN[key].trim().length, `zh-CN:${key}`).toBeGreaterThan(0);
      expect(MAIN_MESSAGES_EN[key].trim().length, `en:${key}`).toBeGreaterThan(0);
    }
  });

  it("所有占位符在中英文词条间严格一致，且英文词条不含中文", () => {
    for (const key of Object.keys(MAIN_MESSAGES_ZH_CN) as MainMessageKey[]) {
      const zhPlaceholders = extractPlaceholders(MAIN_MESSAGES_ZH_CN[key]);
      const enPlaceholders = extractPlaceholders(MAIN_MESSAGES_EN[key]);
      expect(enPlaceholders, `placeholders mismatch: ${key}`).toEqual(zhPlaceholders);
      expect(CJK_RE.test(MAIN_MESSAGES_EN[key]), `CJK leaked in en:${key}`).toBe(false);
    }
  });

  it("mt() 跟随主进程当前语言并支持插值", () => {
    setMainLocaleForTesting("zh-CN");
    expect(mt("dialog.pickProject")).toBe("选择 Coding 项目目录");
    expect(mt("agent.probe.notFound", { command: "agy" })).toBe("本机未找到命令 agy");

    setMainLocaleForTesting("en");
    expect(mt("dialog.pickProject")).toBe("Choose Coding Project Folder");
    expect(mt("agent.probe.notFound", { command: "agy" })).toBe(
      "Command not found on this Mac: agy",
    );
    expect(mtFor("zh-CN", "notes.untitled")).toBe("未命名");
    expect(mtFor("en", "notes.untitled")).toBe("Untitled");
  });
});
