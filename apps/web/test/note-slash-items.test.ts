// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { getDefaultReactSlashMenuItems } from "@blocknote/react";
import { beforeAll, expect, it } from "vitest";
import { compactNoteSlashItem } from "../src/pages/notes/note-slash-items.ts";

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = () => {};
  Object.defineProperties(Range.prototype, {
    getClientRects: { value: () => [], configurable: true },
    getBoundingClientRect: { value: () => new DOMRect(), configurable: true },
  });
});

it("真实官方菜单压成单行，保留图标和插入操作，以输入写法替换组合键提示", () => {
  const editor = BlockNoteEditor.create({ dictionary: zh });
  const original = getDefaultReactSlashMenuItems(editor);
  const items = original.map(compactNoteSlashItem);
  expect(items.find((item) => item.title === zh.slash_menu.heading.title)?.badge).toBe("#");
  expect(items.find((item) => item.title === zh.slash_menu.heading_2.title)?.badge).toBe("##");
  expect(
    items.find((item) => item.title === zh.slash_menu.toggle_list.title)?.badge,
  ).toBeUndefined();
  for (const [index, item] of items.entries()) {
    expect(item.size).toBe("small");
    expect(item.subtext).toBeUndefined();
    expect(item.badge ?? "").not.toMatch(/⌘|Ctrl|Alt|Shift/);
    expect(item.icon).toBe(original[index]?.icon);
    expect(item.onItemClick).toBe(original[index]?.onItemClick);
  }
  const custom = compactNoteSlashItem({
    title: "子页面",
    subtext: "说明",
    badge: "⌘-K",
    onItemClick() {},
  });
  expect(custom.badge).toBeUndefined();
  expect(custom.subtext).toBeUndefined();
});

it.each([
  ["# ", "heading", 1],
  ["## ", "heading", 2],
  ["### ", "heading", 3],
  ["> ", "quote", undefined],
  ["- ", "bulletListItem", undefined],
  ["1. ", "numberedListItem", undefined],
  ["[ ] ", "checkListItem", undefined],
  ["``` ", "codeBlock", undefined],
  ["---", "divider", undefined],
])("输入提示 %s 能实际创建 %s", (text, expectedType, level) => {
  const editor = BlockNoteEditor.create({ initialContent: [{ id: "input", type: "paragraph" }] });
  const host = document.createElement("div");
  document.body.append(host);
  editor.mount(host);
  try {
    editor.setTextCursorPosition("input", "start");
    const view = editor.prosemirrorView;
    for (const character of String(text)) {
      const { from, to } = view.state.selection;
      const handled = view.someProp("handleTextInput", (handler) =>
        handler(view, from, to, character, () => view.state.tr.insertText(character, from, to)),
      );
      if (!handled) view.dispatch(view.state.tr.insertText(character, from, to));
    }
    expect(editor.document[0]?.type).toBe(expectedType);
    if (level) expect(editor.document[0]?.props).toMatchObject({ level });
  } finally {
    editor.unmount();
    host.remove();
  }
});
