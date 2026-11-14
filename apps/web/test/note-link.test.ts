import { getDocument } from "@blocknote/server-util/dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  collectNoteLinkTargets,
  matchNoteLinkTargets,
  noteLink,
} from "../src/pages/notes/note-link.tsx";

const document = getDocument();

beforeAll(() => {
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

const targets = [
  { id: "1", title: "周会记录", trail: "Inbox" },
  { id: "2", title: "Inbox 整理办法", trail: "方法" },
  { id: "3", title: "读书笔记", trail: "" },
];

describe("笔记链接", () => {
  it("从页面树里摊出能链接的页面，带着上级页面的标题；空标题显示成未命名", () => {
    expect(
      collectNoteLinkTargets([
        {
          id: "a",
          title: "项目",
          children: [{ id: "b", title: "", children: [{ id: "c", title: "周会", children: [] }] }],
        },
        { id: "d", title: "随手记", children: [] },
      ]),
    ).toEqual([
      { id: "a", title: "项目", trail: "" },
      { id: "b", title: "未命名", trail: "项目" },
      { id: "c", title: "周会", trail: "项目 / 未命名" },
      { id: "d", title: "随手记", trail: "" },
    ]);
  });

  it("按字挑页面：标题里有的排前面，上级页面标题里有的排后面，不分大小写", () => {
    expect(matchNoteLinkTargets(targets, "inbox").map((target) => target.id)).toEqual(["2", "1"]);
    expect(matchNoteLinkTargets(targets, "").map((target) => target.id)).toEqual(["1", "2", "3"]);
    expect(matchNoteLinkTargets(targets, "没有")).toEqual([]);
    expect(matchNoteLinkTargets(targets, "", 2)).toHaveLength(2);
  });

  it("编辑器认识笔记链接：存下来的能读回来，也能在光标处插入", async () => {
    const { BlockNoteEditor, BlockNoteSchema, defaultInlineContentSpecs } = await import(
      "@blocknote/core"
    );
    const schema = BlockNoteSchema.create({
      inlineContentSpecs: { ...defaultInlineContentSpecs, noteLink },
    });
    const editor = BlockNoteEditor.create({
      schema,
      initialContent: [
        {
          id: "first",
          type: "paragraph",
          content: ["见 ", { type: "noteLink", props: { id: "1" } }],
        },
      ],
    });
    const host = document.createElement("div");
    document.body.append(host);
    editor.mount(host);
    try {
      expect(editor.document[0]?.content).toMatchObject([
        { type: "text", text: "见 " },
        { type: "noteLink", props: { id: "1" } },
      ]);
      editor.setTextCursorPosition("first", "end");
      editor.insertInlineContent([{ type: "noteLink", props: { id: "2" } }, " "]);
      expect(editor.document[0]?.content).toMatchObject([
        { type: "text", text: "见 " },
        { type: "noteLink", props: { id: "1" } },
        { type: "noteLink", props: { id: "2" } },
        { type: "text", text: " " },
      ]);
    } finally {
      editor.unmount();
      host.remove();
    }
  });
});
