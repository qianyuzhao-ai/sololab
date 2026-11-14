// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { SideMenuExtension } from "@blocknote/core/extensions";
import { beforeAll, expect, it, vi } from "vitest";
import { syncNoteSideMenuBlock } from "../src/pages/notes/note-side-menu-sync.ts";

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = () => {};
  Object.defineProperties(Range.prototype, {
    getClientRects: { value: () => [], configurable: true },
    getBoundingClientRect: { value: () => new DOMRect(), configurable: true },
  });
});

function fixture() {
  const editor = BlockNoteEditor.create({
    initialContent: [
      { id: "target", type: "paragraph", content: "操作这段" },
      { id: "other", type: "paragraph", content: "不要改这段" },
    ],
  });
  const host = document.createElement("div");
  document.body.append(host);
  editor.mount(host);
  const menu = editor.getExtension(SideMenuExtension);
  const block = editor.getBlock("target");
  if (!menu || !block) throw new Error("缺少侧边菜单或测试块");
  const referencePos = new DOMRect(20, 30, 40, 50);
  menu.store.setState({ show: true, referencePos, block });
  menu.freezeMenu();
  return {
    editor,
    menu,
    referencePos,
    dispose: () => {
      editor.unmount();
      host.remove();
    },
  };
}

it("复现上游冻结快照；同步后不关菜单也能更新背景色、文字色和撤销状态", async () => {
  const { editor, menu, referencePos, dispose } = fixture();
  const changed = vi.fn();
  const offChanged = editor.onChange(changed);
  let offSync = () => {};
  try {
    editor.updateBlock("target", { props: { backgroundColor: "gray" } });
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    expect(editor.getBlock("target")?.props).toMatchObject({ backgroundColor: "gray" });
    expect(menu.store.state?.block.props.backgroundColor).toBe("default");

    offSync = syncNoteSideMenuBlock(editor);
    editor.updateBlock("target", { props: { backgroundColor: "blue" } });
    await vi.waitFor(() => expect(menu.store.state?.block.props.backgroundColor).toBe("blue"));
    editor.updateBlock("target", { props: { textColor: "red" } });
    await vi.waitFor(() => expect(menu.store.state?.block.props.textColor).toBe("red"));
    expect(menu.store.state?.show).toBe(true);
    expect(menu.menuFrozen).toBe(true);
    expect(menu.store.state?.referencePos).toBe(referencePos);
    expect(editor.getBlock("other")?.props).toMatchObject({ backgroundColor: "default" });

    expect(editor.undo()).toBe(true);
    await vi.waitFor(() =>
      expect(menu.store.state?.block.props).toEqual(editor.getBlock("target")?.props),
    );
    expect(editor.redo()).toBe(true);
    await vi.waitFor(() => expect(menu.store.state?.block.props.textColor).toBe("red"));
  } finally {
    offSync();
    offChanged();
    dispose();
  }
});

it("保持菜单操作对象，块被删时隐藏菜单，取消订阅后不再同步", async () => {
  const { editor, menu, dispose } = fixture();
  const offSync = syncNoteSideMenuBlock(editor);
  try {
    editor.setTextCursorPosition("other");
    editor.updateBlock("other", { props: { backgroundColor: "pink" } });
    editor.updateBlock("target", { props: { backgroundColor: "gray" } });
    await vi.waitFor(() => expect(menu.store.state?.block.props.backgroundColor).toBe("gray"));
    expect(menu.store.state?.block.id).toBe("target");
    editor.removeBlocks(["target"]);
    await vi.waitFor(() => expect(menu.store.state?.show).toBe(false));
    offSync();
    const other = editor.getBlock("other");
    if (!other) throw new Error("测试块不存在");
    menu.store.setState({ show: true, referencePos: new DOMRect(), block: other });
    editor.updateBlock("other", { props: { textColor: "green" } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(menu.store.state?.block.props.textColor).toBe("default");
  } finally {
    offSync();
    dispose();
  }
});
