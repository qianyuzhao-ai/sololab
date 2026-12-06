// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { BlockNoteView } from "@blocknote/shadcn";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTE_CALLOUT_COLORS } from "../src/pages/notes/note-callout-block.tsx";
import { noteSchema } from "../src/pages/notes/note-editor.tsx";

describe("笔记高亮块", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("支持多段落内容并通过右上角调色板实时切换背景颜色", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    if (!globalThis.ResizeObserver) {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
    }
    Object.defineProperties(Range.prototype, {
      getClientRects: { value: () => [], configurable: true },
      getBoundingClientRect: { value: () => new DOMRect(), configurable: true },
    });

    const editor = BlockNoteEditor.create({
      schema: noteSchema,
      dictionary: zh,
      initialContent: [
        {
          id: "callout-1",
          type: "callout",
          content: "第一段高亮说明",
          children: [{ id: "callout-child-1", type: "paragraph", content: "第二段补充内容" }],
        },
      ],
    });

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <BlockNoteView
            editor={editor}
            theme="dark"
            slashMenu={false}
            sideMenu={false}
            formattingToolbar={false}
          />,
        );
      });

      const calloutBg = () => {
        const current = editor.getBlock("callout-1");
        return current?.type === "callout" ? current.props.backgroundColor : undefined;
      };

      const contentEl = host.querySelector<HTMLElement>('[data-content-type="callout"]');
      expect(contentEl).not.toBeNull();
      expect(host.textContent).toContain("第一段高亮说明");
      expect(host.textContent).toContain("第二段补充内容");
      expect(calloutBg()).toBe("default");

      const trigger = host.querySelector<HTMLButtonElement>(
        'button[aria-label="切换高亮块背景颜色"]',
      );
      expect(trigger).not.toBeNull();
      await act(async () => {
        trigger?.click();
      });

      const swatches = document.body.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
      expect(swatches).toHaveLength(NOTE_CALLOUT_COLORS.length);

      const brownBtn = document.body.querySelector<HTMLButtonElement>(
        'button[aria-label="棕色背景"]',
      );
      expect(brownBtn).not.toBeNull();
      await act(async () => {
        brownBtn?.click();
      });

      expect(calloutBg()).toBe("brown");
      expect(
        host
          .querySelector<HTMLElement>('[data-content-type="callout"]')
          ?.getAttribute("data-background-color"),
      ).toBe("brown");

      const defaultBtn = document.body.querySelector<HTMLButtonElement>(
        'button[aria-label="默认背景"]',
      );
      await act(async () => {
        defaultBtn?.click();
      });

      expect(calloutBg()).toBe("default");
      expect(
        host
          .querySelector<HTMLElement>('[data-content-type="callout"]')
          ?.getAttribute("data-background-color"),
      ).toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("HTML 往返解析时保留高亮块类型与背景颜色", () => {
    const editor = BlockNoteEditor.create({
      schema: noteSchema,
      initialContent: [
        {
          id: "c1",
          type: "callout",
          props: { backgroundColor: "blue" },
          content: "蓝色重点提示",
        },
      ],
    });
    const html = editor.blocksToHTMLLossy(editor.document);
    expect(html).toContain("data-callout");
    expect(html).toContain('data-background-color="blue"');

    const parsed = editor.tryParseHTMLToBlocks(html);
    expect(parsed[0]).toMatchObject({
      type: "callout",
      props: { backgroundColor: "blue" },
    });
  });
});
