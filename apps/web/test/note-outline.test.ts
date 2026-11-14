import { describe, expect, it } from "vitest";
import { collectNoteHeadings } from "../src/pages/notes/note-outline.ts";

describe("笔记标题目录", () => {
  it("按文档顺序提取嵌套标题，合并文字格式和链接", () => {
    expect(
      collectNoteHeadings([
        { id: "p", type: "paragraph", content: "普通正文" },
        {
          id: "h1",
          type: "heading",
          props: { level: 1 },
          content: [
            { type: "text", text: "粗体", styles: { bold: true } },
            {
              type: "link",
              href: "https://example.com",
              content: [{ type: "text", text: "链接" }],
            },
          ],
          children: [{ id: "h3", type: "heading", props: { level: 3 }, content: "子标题" }],
        },
        { id: "h2", type: "heading", props: { level: 2 }, content: "粗体链接" },
      ]),
    ).toEqual([
      { id: "h1", level: 1, text: "粗体链接" },
      { id: "h3", level: 3, text: "子标题" },
      { id: "h2", level: 2, text: "粗体链接" },
    ]);
  });

  it("空标题显示占位，不收集代码里的伪标题", () => {
    expect(
      collectNoteHeadings([
        { id: "empty", type: "heading", props: { level: 2 }, content: "  " },
        { id: "code", type: "codeBlock", content: "# 标题" },
      ]),
    ).toEqual([{ id: "empty", level: 2, text: "未命名标题" }]);
  });
});
