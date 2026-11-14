// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { NotesSidebar } from "../src/pages/notes/notes-sidebar.tsx";

it("搜索常驻，快捷键只聚焦可见侧栏，Escape 清空搜索，新页面仍可创建", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
