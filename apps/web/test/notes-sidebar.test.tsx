// @vitest-environment jsdom
import type { PageTreeNode } from "@sololab/desktop/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotesSidebar } from "../src/pages/notes/notes-sidebar.tsx";

const page = (id: string, title: string, children: PageTreeNode[] = []): PageTreeNode => ({
  id,
  title,
  children,
});

function setupHost() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.removeItem("sololab.notes.expanded");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  return { host, root };
}

afterEach(() => {
  localStorage.removeItem("sololab.notes.expanded");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("NotesSidebar", () => {
  it("搜索常驻，快捷键只聚焦可见侧栏，Escape 清空搜索，新页面仍可创建", async () => {
    const { host, root } = setupHost();
    const onQueryChange = vi.fn();
    const onCreate = vi.fn();
    try {
      await act(async () =>
        root.render(
          <NotesSidebar
            tree={[]}
            query="已有搜索"
            onQueryChange={onQueryChange}
            onCreate={onCreate}
            onSelect={() => {}}
            onRemove={() => {}}
            onRequestMove={() => {}}
            onMove={() => {}}
            onOpenLibrary={() => {}}
            onOpenTrash={() => {}}
          />,
        ),
      );
      const input = host.querySelector<HTMLInputElement>('[aria-label="搜索页面"]');
      if (!input) throw new Error("缺少常驻搜索框");
      const rects = vi.spyOn(input, "getClientRects").mockReturnValue({ length: 1 } as DOMRectList);
      const shortcut = new KeyboardEvent("keydown", { key: "k", metaKey: true, cancelable: true });
      await act(async () => {
        window.dispatchEvent(shortcut);
      });
      expect(shortcut.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(input.selectionStart).toBe(0);
      expect(input.selectionEnd).toBe(input.value.length);
      await act(async () => {
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
      expect(onQueryChange).toHaveBeenCalledWith("");
      expect(host.contains(input)).toBe(true);
      expect(host.querySelector("h2")?.textContent).toBe("页面");
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[aria-label="新页面"]')?.click();
      });
      expect(onCreate).toHaveBeenCalledExactlyOnceWith();
      rects.mockReturnValue({ length: 0 } as DOMRectList);
      input.blur();
      const hiddenShortcut = new KeyboardEvent("keydown", {
        key: "k",
        metaKey: true,
        cancelable: true,
      });
      window.dispatchEvent(hiddenShortcut);
      expect(hiddenShortcut.defaultPrevented).toBe(false);
      expect(document.activeElement).not.toBe(input);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("打开或切换到子页面时，不会自动展开侧栏父节点", async () => {
    const { host, root } = setupHost();
    const tree = [
      page("parent", "功能开发方案", [page("child-1", "语音输入"), page("child-2", "Design 功能")]),
    ];
    try {
      await act(async () =>
        root.render(
          <NotesSidebar
            tree={tree}
            selectedId="child-1"
            query=""
            onQueryChange={() => {}}
            onCreate={() => {}}
            onSelect={() => {}}
            onRemove={() => {}}
            onRequestMove={() => {}}
            onMove={() => {}}
            onOpenLibrary={() => {}}
            onOpenTrash={() => {}}
          />,
        ),
      );
      expect(host.textContent).toContain("功能开发方案");
      expect(host.textContent).not.toContain("语音输入");
      expect(localStorage.getItem("sololab.notes.expanded")).toBeNull();

      await act(async () =>
        root.render(
          <NotesSidebar
            tree={tree}
            selectedId="child-2"
            query=""
            onQueryChange={() => {}}
            onCreate={() => {}}
            onSelect={() => {}}
            onRemove={() => {}}
            onRequestMove={() => {}}
            onMove={() => {}}
            onOpenLibrary={() => {}}
            onOpenTrash={() => {}}
          />,
        ),
      );
      expect(host.textContent).not.toContain("Design 功能");
      expect(localStorage.getItem("sololab.notes.expanded")).toBeNull();

      // 手动点展开箭头时依然能正常展开
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[aria-label="展开子页面"]')?.click();
      });
      expect(host.textContent).toContain("语音输入");
      expect(host.textContent).toContain("Design 功能");
      expect(localStorage.getItem("sololab.notes.expanded")).toBe('["parent"]');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("在新页面下方展示库按钮，点击触发回调并支持选中高亮", async () => {
    const { host, root } = setupHost();
    const onOpenLibrary = vi.fn();
    try {
      await act(async () =>
        root.render(
          <NotesSidebar
            tree={[]}
            query=""
            libraryOpen
            onQueryChange={() => {}}
            onCreate={() => {}}
            onSelect={() => {}}
            onRemove={() => {}}
            onRequestMove={() => {}}
            onMove={() => {}}
            onOpenLibrary={onOpenLibrary}
            onOpenTrash={() => {}}
          />,
        ),
      );
      const newPageButton = host.querySelector<HTMLButtonElement>('[aria-label="新页面"]');
      const libraryButton = host.querySelector<HTMLButtonElement>('[aria-label="库"]');
      if (!newPageButton || !libraryButton) throw new Error("缺少新页面或库按钮");
      expect(
        Boolean(
          newPageButton.compareDocumentPosition(libraryButton) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ).toBe(true);
      expect(libraryButton.getAttribute("aria-current")).toBe("true");

      await act(async () => {
        libraryButton.click();
      });
      expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
