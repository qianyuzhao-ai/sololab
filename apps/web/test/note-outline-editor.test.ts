import { getDocument } from "@blocknote/server-util/dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { collectNoteHeadings, scrollToNoteHeading } from "../src/pages/notes/note-outline.ts";

const document = getDocument();

beforeAll(() => {
  const window = document.defaultView;
  if (!window) throw new Error("测试 DOM 缺少 window");
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Object.defineProperties(window.Range.prototype, {
    getClientRects: { value: () => [], configurable: true },
    getBoundingClientRect: { value: () => new window.DOMRect(), configurable: true },
  });
  const storage = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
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

describe("真实 BlockNote 标题目录", () => {
  it("编辑、增删标题和撤销后，订阅得到最新目录", async () => {
    const { BlockNoteEditor } = await import("@blocknote/core");
    const editor = BlockNoteEditor.create({
      initialContent: [{ id: "first", type: "heading", props: { level: 1 }, content: "原始标题" }],
    });
    const host = document.createElement("div");
    document.body.append(host);
    editor.mount(host);
    let headings = collectNoteHeadings(editor.document);
    const off = editor.onChange(() => {
      headings = collectNoteHeadings(editor.document);
    });
    try {
      editor.updateBlock("first", { content: "新标题", props: { level: 2 } });
      await vi.waitFor(() => expect(headings).toEqual([{ id: "first", level: 2, text: "新标题" }]));
      expect(editor.undo()).toBe(true);
      await vi.waitFor(() =>
        expect(headings).toEqual([{ id: "first", level: 1, text: "原始标题" }]),
      );
      editor.insertBlocks(
        [{ id: "second", type: "heading", props: { level: 3 }, content: "新增" }],
        "first",
        "after",
      );
      await vi.waitFor(() =>
        expect(headings.map((heading) => heading.id)).toEqual(["first", "second"]),
      );
      editor.removeBlocks(["second"]);
      await vi.waitFor(() => expect(headings).toHaveLength(1));
    } finally {
      off();
      editor.unmount();
      host.remove();
    }
  });

  it("定位折叠块中的标题时展开祖先，不改变正文或产生保存事件", async () => {
    const { BlockNoteEditor } = await import("@blocknote/core");
    const editor = BlockNoteEditor.create({
      initialContent: [
        {
          id: "fold",
          type: "toggleListItem",
          content: "折叠块",
          children: [{ id: "nested", type: "heading", props: { level: 2 }, content: "子标题" }],
        },
      ],
    });
    const host = document.createElement("div");
    document.body.append(host);
    editor.mount(host);
    const changed = vi.fn();
    const off = editor.onChange(changed);
    const before = JSON.stringify(editor.document);
    try {
      const toggle = host.querySelector<HTMLButtonElement>(".bn-toggle-button");
      expect(toggle?.getAttribute("aria-expanded")).toBe("false");
      const target = host.querySelector<HTMLElement>('.bn-block[data-id="nested"]');
      if (!target) throw new Error("子标题未渲染");
      target.scrollIntoView = vi.fn();
      scrollToNoteHeading(editor.domElement, "nested");
      expect(toggle?.getAttribute("aria-expanded")).toBe("true");
      expect(target.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
      expect(JSON.stringify(editor.document)).toBe(before);
      expect(changed).not.toHaveBeenCalled();
      scrollToNoteHeading(editor.domElement, "已经删除的标题");
      expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      off();
      editor.unmount();
      host.remove();
    }
  });
});
