import { getDocument } from "@blocknote/server-util/dom";
import { beforeAll, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  const document = getDocument();
  const window = document.defaultView;
  if (!window) throw new Error("测试 DOM 缺少 window");
  for (const name of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "Element",
    "Node",
    "Text",
    "MutationObserver",
    "DOMParser",
  ] as const) {
    vi.stubGlobal(name, name === "window" ? window : name === "document" ? document : window[name]);
  }
});

async function fixture() {
  const { BlockNoteEditor, BlockNoteSchema, defaultBlockSpecs } = await import("@blocknote/core");
  const { noteCodeBlock } = await import("../src/pages/notes/note-code-block.tsx");
  const schema = BlockNoteSchema.create({
    blockSpecs: { ...defaultBlockSpecs, codeBlock: noteCodeBlock },
  });
  const source = 'const value = "<tag>";\n\tconsole.log(value);\n';
  const editor = BlockNoteEditor.create({
    schema,
    initialContent: [
      { id: "code", type: "codeBlock", props: { language: "typescript" }, content: source },
    ],
  });
  return { editor, schema, source, BlockNoteEditor };
}

describe("笔记代码块兼容性", () => {
  it("菜单中的语言都能按需加载，TypeScript 生成高亮 token", async () => {
    const { createNoteHighlighter } = await import("../src/pages/notes/note-code-highlighter.ts");
    const { noteCodeLanguages } = await import("../src/pages/notes/note-code-languages.ts");
    const highlighter = await createNoteHighlighter({
      themes: ["github-light", "github-dark"],
      langs: [],
    });
    try {
      for (const language of Object.keys(noteCodeLanguages) as (keyof typeof noteCodeLanguages)[]) {
        if (language !== "text") await highlighter.loadLanguage(language);
      }
      const { tokens } = highlighter.codeToTokens("const value: number = 42;", {
        lang: "typescript",
        theme: "github-dark",
      });
      expect(new Set(tokens.flat().map((token) => token.color)).size).toBeGreaterThan(1);
    } finally {
      highlighter.dispose();
    }
  });

  it("切换语言并重新加载后，缩进和换行保持原样", async () => {
    const { editor, schema, source, BlockNoteEditor } = await fixture();
    const { plainContentToString } = await import("@blocknote/core");
    editor.updateBlock("code", { props: { language: "javascript" } });
    const restored = BlockNoteEditor.create({ schema, initialContent: editor.document });
    const block = restored.document[0];
    expect(block?.type).toBe("codeBlock");
    if (block?.type !== "codeBlock") throw new Error("代码块类型丢失");
    expect(block.props.language).toBe("javascript");
    expect(plainContentToString(block.content)).toBe(source);
  });

  it("沿用官方 HTML 导入导出，工具栏不进入笔记正文", async () => {
    const { editor, source } = await fixture();
    const { plainContentToString } = await import("@blocknote/core");
    const html = await editor.blocksToHTMLLossy(editor.document);
    expect(html).toContain("language-typescript");
    expect(html).not.toContain("复制代码");
    expect(html).not.toContain("button");
    const imported = await editor.tryParseHTMLToBlocks(html);
    const block = imported.find((item) => item.type === "codeBlock");
    expect(block?.props.language).toBe("typescript");
    expect(block && plainContentToString(block.content)).toBe(source);
  });

  it("正确统计代码行数并忽略末尾单个换行", async () => {
    const { countCodeLines } = await import("../src/pages/notes/note-code-block.tsx");
    expect(countCodeLines("")).toBe(0);
    expect(countCodeLines("\n")).toBe(1);
    expect(countCodeLines("const a = 1;")).toBe(1);
    expect(countCodeLines("const a = 1;\n")).toBe(1);
    expect(countCodeLines("a\nb\nc")).toBe(3);
    expect(countCodeLines("a\nb\nc\n")).toBe(3);
  });
});
