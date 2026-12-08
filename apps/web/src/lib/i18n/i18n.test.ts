import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { formatDuration, toolLabel } from "../tool-labels.ts";
import {
  formatMessage,
  MESSAGES_EN,
  MESSAGES_ZH_CN,
  type MessageKey,
  setTestSystemLanguage,
  tFor,
} from "./index.ts";

function extractPlaceholders(template: string): string[] {
  const names = new Set<string>();
  for (const match of template.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names].sort();
}

const CJK_RE = /[\u4e00-\u9fff]/;

/** 允许保留中文字符的非 UI 文件（LLM 提示词、协议块、开发期断言与静态默认值）。 */
const ALLOWED_CJK_LIB_FILES = new Set([
  "lib/coding/agent-mentions.ts",
  "lib/coding/agent-slash.ts",
  "lib/coding/console-errors.ts",
  "lib/coding/context-usage.ts",
  "lib/coding/local-attachments.ts",
  "lib/coding/local-mcps.ts",
  "lib/coding/use-agent.tsx",
  "lib/platform.ts",
  "lib/preferences.ts",
  "main.tsx",
]);

/** UI 页面中仅允许极少数白名单字面量（语言自称、双语错误匹配词、斜杠搜索别名、发给 Agent 的指令）。 */
const ALLOWED_CJK_PAGE_LITERALS: Record<string, ReadonlySet<string>> = {
  "pages/coding/coding-git-dialogs.tsx": new Set(["尚未合并"]),
  "pages/coding/coding-session-panel.tsx": new Set([
    "请停止仍在后台运行的任务：「",
    "）；如果已经结束请忽略。",
  ]),
  "pages/notes/note-editor.tsx": new Set(["提示", "强调", "卡片", "页面", "导图"]),
  "pages/screenshot/screenshot-toolbar.tsx": new Set(["简体中文", "日本語"]),
  "pages/settings/ai-settings-page.tsx": new Set(["简体中文", "日本語"]),
};

function collectWebSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full.endsWith("/components/ui") || full.endsWith("/lib/i18n/locales")) continue;
      collectWebSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|stories)\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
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
      expect(value, `英文词条误含中文: ${key} -> ${value}`).not.toMatch(CJK_RE);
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

  it("工具标签与耗时格式化随当前语言实时切换", () => {
    try {
      setTestSystemLanguage("en-US");
      expect(toolLabel("invoke_subagent")).toBe("Spawn subagent");
      expect(formatDuration(95_000)).toBe("1m 35s");

      setTestSystemLanguage("zh-CN");
      expect(toolLabel("invoke_subagent")).toBe("派出子智能体");
      expect(formatDuration(95_000)).toBe("1分35秒");
    } finally {
      setTestSystemLanguage("zh-CN");
    }
  });

  it("前端业务源码中不存在未纳入 i18n 的硬编码中文 UI 文案", () => {
    const srcRoot = join(import.meta.dirname, "..", "..");
    const files = collectWebSourceFiles(srcRoot);
    const leaks: string[] = [];

    for (const file of files) {
      const rel = relative(srcRoot, file).replace(/\\/g, "/");
      if (ALLOWED_CJK_LIB_FILES.has(rel)) continue;
      const allowedLiterals = ALLOWED_CJK_PAGE_LITERALS[rel];
      const source = readFileSync(file, "utf8");
      const sf = ts.createSourceFile(
        file,
        source,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );

      const visit = (node: ts.Node) => {
        if (
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node) ||
          ts.isJsxText(node)
        ) {
          const text = node.text.trim();
          if (CJK_RE.test(text) && !allowedLiterals?.has(text)) {
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
            leaks.push(`${rel}:${line + 1} -> ${JSON.stringify(text)}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(leaks).toEqual([]);
  });
});
