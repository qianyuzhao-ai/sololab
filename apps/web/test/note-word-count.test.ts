// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { expect, it, vi } from "vitest";
import { countNoteBody, countNoteText } from "../src/pages/notes/note-word-count.ts";

it("统计中英文、标点和组合 Emoji，不计算空白", () => {
  expect(countNoteText("你好 world!\n\t👩🏽‍💻 🇨🇳")).toBe(10);
  expect(countNoteText(" \n\t")).toBe(0);
  expect(countNoteText("e\u0301")).toBe(1);
  expect(countNoteBody([])).toBe(0);
});

it("统计表格、折叠内容、代码和图注，不把 URL 或块属性算入正文", () => {
  expect(
    countNoteBody([
      {
        type: "paragraph",
        props: { textColor: "red" },
        content: [
          {
            type: "link",
            href: "https://example.com",
            content: [{ type: "text", text: "网址", styles: { bold: true } }],
          },
        ],
      },
      {
        type: "table",
        content: {
          type: "tableContent",
          rows: [
            {
              cells: [
                "表格",
                {
                  type: "tableCell",
                  content: [{ type: "text", text: "AB", styles: {} }],
                  props: { backgroundColor: "blue" },
                },
              ],
            },
          ],
        },
      },
      {
        type: "toggleListItem",
        content: "折叠",
        children: [{ type: "paragraph", content: "内容" }],
      },
      { type: "codeBlock", props: { language: "typescript" }, content: "x = 1;" },
      { type: "image", props: { url: "asset:long-file-name.png", caption: "示意图" } },
      { type: "mindmap", props: { outline: "- 中心" } },
    ]),
  ).toBe(20);
});

it("笔记链接只统计当前显示的标题，不递归读取子页面正文", () => {
  const blocks = [{ type: "paragraph", content: [{ type: "noteLink", props: { id: "target" } }] }];
  expect(countNoteBody(blocks, () => "目标页面")).toBe(4);
  expect(countNoteBody(blocks, () => "新标题")).toBe(3);
  expect(countNoteBody(blocks)).toBe(6);
});

it("真实编辑器输入、删除、撤销和重做后字数更新", async () => {
  const editor = BlockNoteEditor.create({
    initialContent: [{ id: "text", type: "paragraph", content: "你好" }],
  });
  const host = document.createElement("div");
  document.body.append(host);
  editor.mount(host);
  let count = countNoteBody(editor.document);
  const off = editor.onChange(() => {
    count = countNoteBody(editor.document);
  });
  try {
    expect(count).toBe(2);
    editor.updateBlock("text", { content: "你好世界！" });
    await vi.waitFor(() => expect(count).toBe(5));
    expect(editor.undo()).toBe(true);
    await vi.waitFor(() => expect(count).toBe(2));
    expect(editor.redo()).toBe(true);
    await vi.waitFor(() => expect(count).toBe(5));
    editor.updateBlock("text", { content: [] });
    await vi.waitFor(() => expect(count).toBe(0));
  } finally {
    off();
    editor.unmount();
    host.remove();
  }
});
