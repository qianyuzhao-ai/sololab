import { describe, expect, it } from "vitest";
import { formatMessage, MESSAGES_EN, MESSAGES_ZH_CN, type MessageKey, tFor } from "./index.ts";

function extractPlaceholders(template: string): string[] {
  const names = new Set<string>();
  for (const match of template.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names].sort();
}

describe("i18n 词典与插值", () => {
  it("中英文词典的 key 集合与插值变量完全一致", () => {
    const zhKeys = Object.keys(MESSAGES_ZH_CN).sort() as MessageKey[];
    const enKeys = Object.keys(MESSAGES_EN).sort() as MessageKey[];
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys) {
      const zhText = MESSAGES_ZH_CN[key];
      const enText = MESSAGES_EN[key];
      expect(zhText.length, `zh-CN 词条为空: ${key}`).toBeGreaterThan(0);
      expect(enText.length, `en 词条为空: ${key}`).toBeGreaterThan(0);
      expect(extractPlaceholders(enText), `中英文插值占位符不一致: ${key}`).toEqual(
        extractPlaceholders(zhText),
      );
    }
  });

  it("英文词典中只有语言自称允许出现中文字符", () => {
    const allowCjkKeys = new Set<MessageKey>(["settings.general.language.zhCN"]);
    for (const [key, value] of Object.entries(MESSAGES_EN) as [MessageKey, string][]) {
      if (allowCjkKeys.has(key)) continue;
      expect(value, `英文词条误含中文: ${key} -> ${value}`).not.toMatch(/[\u4e00-\u9fff]/);
    }
  });

  it("正确格式化插值参数并按语言返回对应译文", () => {
    expect(formatMessage("v{version} ({progress}%)", { version: "2.3.2", progress: 42 })).toBe(
      "v2.3.2 (42%)",
    );
    expect(tFor("zh-CN", "settings.layout.title")).toBe("偏好设置");
    expect(tFor("en", "settings.layout.title")).toBe("Settings");
    expect(tFor("en", "shell.nav.settingsWithUpdate", { version: "2.4.0" })).toBe(
      "Settings (v2.4.0 ready to install)",
    );
  });
});
