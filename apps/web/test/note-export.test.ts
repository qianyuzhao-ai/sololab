import { execFileSync } from "node:child_process";
import { unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDocument } from "@blocknote/server-util/dom";
import type { NoteBlock } from "@sololab/desktop/api";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createNoteExport } from "../src/pages/notes/note-export.ts";
import { prepareNoteExport } from "../src/pages/notes/note-export-blocks.ts";

const document = getDocument();
beforeAll(() => {
  // Node 的测试 DOM 没有图片解码器；这一张固定的 PNG 是 16×16。导出器和打包器照常运行。
  vi.stubGlobal("createImageBitmap", async () => ({ width: 16, height: 16, close() {} }));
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
    "getComputedStyle",
  ] as const) {
    vi.stubGlobal(name, name === "window" ? window : name === "document" ? document : window[name]);
  }
});

const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAI0lEQVR4nGO0aTrBQApgIkk1w6gG4gATkergYFQDMYDkUAIA2xQBppfZ0YQAAAAASUVORK5CYII=";
const blocks: NoteBlock[] = [
  {
    type: "paragraph",
    content: [
      { type: "text", text: "你好 ", styles: { bold: true } },
      { type: "noteLink", props: { id: "linked" } },
    ],
  },
  {
    type: "codeBlock",
    props: { language: "typescript" },
    content: 'const title = "<中文>";\n  console.log(title);',
  },
  {
    type: "table",
    content: {
      type: "tableContent",
      rows: [{ cells: [[{ type: "noteLink", props: { id: "linked" } }], "第二列"] }],
    },
  },
  {
    type: "bulletListItem",
    content: "父项",
    children: [{ type: "mindmap", props: { outline: "- 中心\n  - 分支" } }],
  },
  {
    type: "callout",
    props: { backgroundColor: "brown" },
    content: "高亮第一段",
    children: [{ type: "paragraph", content: "高亮第二段" }],
  },
  { type: "image", props: { url: "asset:pixel.png", caption: "本地图片", name: "pixel.png" } },
];
const labelOf = (id: string) => (id === "linked" ? "最新标题" : undefined);

describe("笔记导出", () => {
  it("转换表格、嵌套的专有块和链接，附件去重且不改原文", async () => {
    const original = structuredClone(blocks);
    const read = vi.fn(async () => image);
    const prepared = await prepareNoteExport([...blocks, blocks[5] as NoteBlock], labelOf, read);
    expect(JSON.stringify(prepared)).toContain("最新标题");
    expect(JSON.stringify(prepared)).not.toContain('"noteLink"');
    expect(prepared[3]?.children?.[0]).toMatchObject({
      type: "codeBlock",
      content: [{ text: "- 中心\n  - 分支" }],
    });
    expect(prepared[4]).toMatchObject({
      type: "quote",
      props: { backgroundColor: "brown" },
      content: "高亮第一段",
      children: [{ type: "paragraph", content: "高亮第二段" }],
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(blocks).toEqual(original);
  });

  it("Markdown 使用附件引用，保留标题、表格、代码和外链，不嵌入 Base64", async () => {
    const marker = "https://sololab-export.invalid/abcd-1234";
    const result = await createNoteExport(
      [...blocks, { type: "image", props: { url: "https://example.com/photo.jpg" } }],
      "md",
      "导出验收",
      labelOf,
      async () => marker,
    );
    expect(result).toContain("# 导出验收");
    expect(result).toContain("最新标题");
    expect(result).toContain("```typescript");
    expect(result).toContain("第二列");
    expect(result).toContain(marker);
    expect(result).toContain("https://example.com/photo.jpg");
    expect(result).not.toContain("data:");
    expect(result).not.toContain("base64");
  });

  it("HTML 和 PDF 输入包含中文、图片和安全转义后的标题", async () => {
    for (const format of ["html", "pdf"] as const) {
      const result = await createNoteExport(
        blocks,
        format,
        "<script>标题</script>",
        labelOf,
        async () => image,
      );
      expect(result).toContain("<!doctype html>");
      expect(result).toContain("&#60;script&#62;");
      expect(result).not.toContain("<script>标题");
      expect(result).toContain(image);
      expect(result).toContain("最新标题");
      expect(result).toContain("<table");
      expect(result).toContain("<pre");
      expect(result).not.toContain("asset:");
    }
  });

  it("实际生成 DOCX，解包验证中文、表格、代码与嵌入图片", async () => {
    const result = await createNoteExport(blocks, "docx", "导出验收", labelOf, async () => image);
    expect(result).toBeInstanceOf(Uint8Array);
    const path = join(tmpdir(), `sololab-note-export-${crypto.randomUUID()}.docx`);
    writeFileSync(path, result);
    try {
      const xml = execFileSync("unzip", ["-p", path, "word/document.xml"], { encoding: "utf8" });
      expect(xml).toContain("导出验收");
      expect(xml).toContain("最新标题");
      expect(xml).toContain("console.log(title)");
      expect(xml).toContain("<w:tbl>");
      expect(xml).toContain("<w:drawing>");
      expect(execFileSync("unzip", ["-l", path], { encoding: "utf8" })).toContain("word/media/");
    } finally {
      unlinkSync(path);
    }
  });

  it("附件丢失时报错，空笔记仍然包含标题", async () => {
    await expect(
      createNoteExport(blocks, "html", "标题", labelOf, async () => {
        throw new Error("附件不存在");
      }),
    ).rejects.toThrow("附件不存在");
    expect(await createNoteExport([], "md", "未命名", labelOf, async () => image)).toContain(
      "# 未命名",
    );
  });
});
