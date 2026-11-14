// @vitest-environment jsdom
import { BlockNoteEditor, filterSuggestionItems } from "@blocknote/core";
import { SuggestionMenu } from "@blocknote/core/extensions";
import { zh } from "@blocknote/core/locales";
import { type DefaultReactSuggestionItem, SuggestionMenuController } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { compactNoteSlashItem, groupNoteSlashItems } from "../src/pages/notes/note-slash-items.ts";

it("真实菜单反复筛选 page 和清空搜索后，同一组标题不会重复或残留", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, 300, 200),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const editor = BlockNoteEditor.create({ dictionary: zh });
  const insertPage = vi.fn();
  const original: DefaultReactSuggestionItem[] = [
    { title: "表情", group: "其他", onItemClick() {} },
    { title: "AI 写作", group: "AI", onItemClick() {} },
    { title: "子页面", group: "其他", aliases: ["page", "subpage"], onItemClick: insertPage },
    { title: "思维导图", group: "其他", onItemClick() {} },
  ];
  const items = groupNoteSlashItems(original.map(compactNoteSlashItem));
  HTMLElement.prototype.scrollIntoView = () => {};
  Object.defineProperties(Range.prototype, {
    getClientRects: { value: () => [], configurable: true },
    getBoundingClientRect: { value: () => new DOMRect(), configurable: true },
  });
  let opened = false;
  const render = async (query: string) => {
    const filtered = filterSuggestionItems(items, query);
    await act(async () =>
      root.render(
        <BlockNoteView
          editor={editor}
          theme="light"
          slashMenu={false}
          sideMenu={false}
          formattingToolbar={false}
        >
          <SuggestionMenuController
            triggerCharacter="/"
            getItems={async () => filtered}
            onItemClick={(item) => item.onItemClick()}
          />
        </BlockNoteView>,
      ),
    );
    if (!opened) {
      await act(async () => editor.getExtension(SuggestionMenu)?.openSuggestionMenu("/"));
      opened = true;
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  };
  try {
    for (let round = 0; round < 3; round++) {
      await render("");
      expect(
        [...host.querySelectorAll(".bn-suggestion-menu-label")].map((label) => label.textContent),
      ).toEqual(["其他", "AI"]);
      await render("page");
      expect(
        [...host.querySelectorAll(".bn-suggestion-menu-label")].map((label) => label.textContent),
      ).toEqual(["其他"]);
      const options = host.querySelectorAll<HTMLElement>('[role="option"]');
      expect(options).toHaveLength(1);
      expect(options[0]?.textContent).toBe("子页面");
    }
    await act(async () => host.querySelector<HTMLElement>('[role="option"]')?.click());
    expect(insertPage).toHaveBeenCalledTimes(1);
    await render("不存在");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    expect(host.querySelectorAll(".bn-suggestion-menu-label")).toHaveLength(0);
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});
