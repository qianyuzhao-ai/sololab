// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  extractPastedImageFiles,
  isClipboardDataEmpty,
} from "../src/lib/coding/clipboard-images.ts";
import {
  type ComposerInlineToken,
  insertComposerToken,
} from "../src/lib/coding/composer-tokens.ts";

vi.hoisted(() => {
  if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: () => ({
        matches: false,
        media: "(prefers-color-scheme: dark)",
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

import { Composer } from "../src/components/composer.tsx";

beforeAll(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  }
  if (typeof Range !== "undefined" && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        bottom: 0,
        height: 0,
        left: 0,
        right: 0,
        top: 0,
        width: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => {};
  }
  if (typeof globalThis.ResizeObserver === "undefined") {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  }
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function createClipboardData(options: {
  items?: Array<{ kind: string; type: string; file?: File | null }>;
  files?: File[];
  text?: string;
  html?: string;
}): DataTransfer {
  const { items = [], files = [], text = "", html = "" } = options;
  return {
    items: items.map((item) => ({
      kind: item.kind,
      type: item.type,
      getAsFile: () => item.file ?? null,
    })) as unknown as DataTransferItemList,
    files: files as unknown as FileList,
    getData: (format: string) => {
      if (format === "text/plain") return text;
      if (format === "text/html") return html;
      return "";
    },
  } as unknown as DataTransfer;
}

function dispatchPaste(target: Element, clipboardData: DataTransfer | null): Event {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("clipboard-images", () => {
  it("提取截屏或 items 中的光栅图片", () => {
    const png = new File(["png"], "image.png", { type: "image/png" });
    const data = createClipboardData({
      items: [{ kind: "file", type: "image/png", file: png }],
    });
    expect(extractPastedImageFiles(data)).toEqual([png]);
  });

  it("items 为空时回退读取 clipboardData.files", () => {
    const jpg = new File(["jpg"], "photo.JPG", { type: "image/jpeg" });
    const data = createClipboardData({ files: [jpg] });
    expect(extractPastedImageFiles(data)).toEqual([jpg]);
  });

  it("Finder 复制单张或多张图片（带完整文件名或去扩展名 stem）仍视为图片粘贴", () => {
    const first = new File(["a"], "截屏 2026-12-05.png", { type: "image/png" });
    const second = new File(["b"], "diagram.webp", { type: "image/webp" });

    expect(
      extractPastedImageFiles(
        createClipboardData({
          items: [{ kind: "file", type: "image/png", file: first }],
          text: "截屏 2026-12-05",
        }),
      ),
    ).toEqual([first]);

    expect(
      extractPastedImageFiles(
        createClipboardData({
          files: [first, second],
          text: "截屏 2026-12-05.png\ndiagram",
        }),
      ),
    ).toEqual([first, second]);
  });

  it("带非文件名纯文本（如网页选区、Excel 单元格）时不劫持文本粘贴", () => {
    const preview = new File(["png"], "preview.png", { type: "image/png" });
    const data = createClipboardData({
      items: [
        { kind: "string", type: "text/plain" },
        { kind: "file", type: "image/png", file: preview },
      ],
      text: "Hello world from spreadsheet",
    });
    expect(extractPastedImageFiles(data)).toEqual([]);
  });

  it("排除 SVG 文件，识别全空 clipboardData", () => {
    const svg = new File(["<svg/>"], "icon.svg", { type: "image/svg+xml" });
    expect(
      extractPastedImageFiles(
        createClipboardData({
          items: [{ kind: "file", type: "image/svg+xml", file: svg }],
        }),
      ),
    ).toEqual([]);

    expect(isClipboardDataEmpty(createClipboardData({}))).toBe(true);
    expect(isClipboardDataEmpty(createClipboardData({ text: "abc" }))).toBe(false);
    expect(isClipboardDataEmpty(createClipboardData({ html: "<p>hi</p>" }))).toBe(false);
    expect(isClipboardDataEmpty(createClipboardData({ files: [svg] }))).toBe(false);
    expect(isClipboardDataEmpty(null)).toBe(false);
  });
});

function TokenHarness({
  disabled = false,
  sendPending = false,
  onImagesPaste,
  onEmptyPaste,
  onSend = vi.fn(),
}: {
  disabled?: boolean;
  sendPending?: boolean;
  onImagesPaste?: (files: File[]) => void;
  onEmptyPaste?: () => void;
  onSend?: () => void;
}) {
  const initial = insertComposerToken({
    text: "",
    tokens: [],
    replaceFrom: 0,
    replaceTo: 0,
    token: { kind: "mention", mention: { kind: "mcp", server: "sololab_notes", label: "笔记" } },
    id: "tok-notes",
  });
  const [value, setValue] = useState(`${initial.text}保留草稿`);
  const [tokens, setTokens] = useState<ComposerInlineToken[]>(initial.tokens);
  return (
    <div>
      <output data-testid="value">{value}</output>
      <output data-testid="tokens">
        {tokens.map((t) => `${t.id}:${t.from}-${t.to}`).join(",")}
      </output>
      <Composer
        variant="coding"
        value={value}
        tokens={tokens}
        disabled={disabled}
        sendPending={sendPending}
        onChange={setValue}
        onTokensChange={(nextValue, nextTokens) => {
          setValue(nextValue);
          setTokens(nextTokens);
        }}
        onImagesPaste={onImagesPaste}
        onEmptyPaste={onEmptyPaste}
        onSend={onSend}
        onStop={() => {}}
        generating={false}
      />
    </div>
  );
}

describe("Composer 粘贴图片", () => {
  it("CodeMirror 模式粘贴图片触发 onImagesPaste、阻止默认行为且保留草稿和标签", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onImagesPaste = vi.fn();
    const onEmptyPaste = vi.fn();
    const onSend = vi.fn();

    await act(async () => {
      root.render(
        <TokenHarness onImagesPaste={onImagesPaste} onEmptyPaste={onEmptyPaste} onSend={onSend} />,
      );
    });
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    const editorControl = host.querySelector('[data-slot="input-group-control"]');
    if (!editorControl) throw new Error("内联标签编辑器未渲染");

    const shot = new File(["png"], "screenshot.png", { type: "image/png" });
    const imagePaste = dispatchPaste(
      editorControl,
      createClipboardData({ items: [{ kind: "file", type: "image/png", file: shot }] }),
    );
    expect(imagePaste.defaultPrevented).toBe(true);
    expect(onImagesPaste).toHaveBeenCalledTimes(1);
    expect(onImagesPaste).toHaveBeenCalledWith([shot]);
    expect(onEmptyPaste).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="value"]')?.textContent).toBe("@笔记 保留草稿");
    expect(host.querySelector('[data-testid="tokens"]')?.textContent).toBe("tok-notes:0-3");

    // 富文本带文字 + 图片时不劫持，正常由编辑器粘贴文字内容
    dispatchPaste(
      editorControl,
      createClipboardData({
        items: [{ kind: "file", type: "image/png", file: shot }],
        text: "表格单元格文本",
      }),
    );
    expect(onImagesPaste).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="value"]')?.textContent).toContain("表格单元格文本");

    // 全空 clipboardData 时触发桌面端系统剪贴板兜底
    dispatchPaste(editorControl, createClipboardData({}));
    expect(onEmptyPaste).toHaveBeenCalledTimes(1);
    expect(onImagesPaste).toHaveBeenCalledTimes(1);
  });

  it("CodeMirror 模式在 disabled 或 sendPending 时忽略粘贴图片", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onImagesPaste = vi.fn();
    const onEmptyPaste = vi.fn();

    await act(async () => {
      root.render(
        <TokenHarness disabled onImagesPaste={onImagesPaste} onEmptyPaste={onEmptyPaste} />,
      );
    });
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    const editorControl = host.querySelector('[data-slot="input-group-control"]');
    if (!editorControl) throw new Error("内联标签编辑器未渲染");

    const shot = new File(["png"], "shot.png", { type: "image/png" });
    dispatchPaste(
      editorControl,
      createClipboardData({ items: [{ kind: "file", type: "image/png", file: shot }] }),
    );
    expect(onImagesPaste).not.toHaveBeenCalled();
    expect(onEmptyPaste).not.toHaveBeenCalled();

    await act(async () => {
      root.render(
        <TokenHarness sendPending onImagesPaste={onImagesPaste} onEmptyPaste={onEmptyPaste} />,
      );
    });
    dispatchPaste(
      editorControl,
      createClipboardData({ items: [{ kind: "file", type: "image/png", file: shot }] }),
    );
    expect(onImagesPaste).not.toHaveBeenCalled();
    expect(onEmptyPaste).not.toHaveBeenCalled();
  });

  it("普通 textarea 模式粘贴图片触发 onImagesPaste、保留草稿且尊重 disabled", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onImagesPaste = vi.fn();

    await act(async () => {
      root.render(
        <Composer
          value="原始草稿"
          onChange={() => {}}
          onSend={() => {}}
          onStop={() => {}}
          generating={false}
          onImagesPaste={onImagesPaste}
        />,
      );
    });
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    const textarea = host.querySelector("textarea");
    if (!textarea) throw new Error("textarea 未渲染");

    const shot = new File(["png"], "paste.png", { type: "image/png" });
    const event = dispatchPaste(
      textarea,
      createClipboardData({ items: [{ kind: "file", type: "image/png", file: shot }] }),
    );
    expect(event.defaultPrevented).toBe(true);
    expect(onImagesPaste).toHaveBeenCalledTimes(1);
    expect(onImagesPaste).toHaveBeenCalledWith([shot]);
    expect(textarea.value).toBe("原始草稿");

    await act(async () => {
      root.render(
        <Composer
          value="原始草稿"
          disabled
          onChange={() => {}}
          onSend={() => {}}
          onStop={() => {}}
          generating={false}
          onImagesPaste={onImagesPaste}
        />,
      );
    });
    const disabledEvent = dispatchPaste(
      textarea,
      createClipboardData({ items: [{ kind: "file", type: "image/png", file: shot }] }),
    );
    expect(disabledEvent.defaultPrevented).toBe(false);
    expect(onImagesPaste).toHaveBeenCalledTimes(1);
  });
});
