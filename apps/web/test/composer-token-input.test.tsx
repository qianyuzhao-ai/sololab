// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { ComposerKeyEvent } from "../src/components/composer-token-input.tsx";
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

function createInitialMix() {
  const s1 = insertComposerToken({
    text: "",
    tokens: [],
    replaceFrom: 0,
    replaceTo: 0,
    token: { kind: "slash", slash: { kind: "agent", name: "plan", description: "制定计划" } },
    id: "tok-plan",
  });
  const s2 = insertComposerToken({
    text: `${s1.text}查看 `,
    tokens: s1.tokens,
    replaceFrom: s1.text.length + 3,
    replaceTo: s1.text.length + 3,
    token: {
      kind: "mention",
      mention: { kind: "note", id: "n1", title: "功能开发方案", icon: "📝" },
    },
    id: "tok-note",
  });
  return { text: s2.text, tokens: s2.tokens };
}

function Harness({
  initialText,
  initialTokens,
  onSend = vi.fn(),
  onKeyDownBefore,
  onFilesDrop,
}: {
  initialText: string;
  initialTokens: ComposerInlineToken[];
  onSend?: () => void;
  onKeyDownBefore?: (event: ComposerKeyEvent) => boolean;
  onFilesDrop?: (files: File[]) => void;
}) {
  const [value, setValue] = useState(initialText);
  const [tokens, setTokens] = useState<ComposerInlineToken[]>(initialTokens);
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
        onChange={setValue}
        onTokensChange={(nextValue, nextTokens) => {
          setValue(nextValue);
          setTokens(nextTokens);
        }}
        onKeyDownBefore={onKeyDownBefore}
        onSend={onSend}
        onStop={() => {}}
        generating={false}
        onFilesDrop={onFilesDrop}
      />
    </div>
  );
}

async function mountHarness(props: Parameters<typeof Harness>[0]) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<Harness {...props} />);
  });
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const editorControl = host.querySelector<HTMLElement>('[data-slot="input-group-control"]');
  const group = host.querySelector<HTMLElement>('[aria-label="消息输入"]');
  if (!editorControl || !group) throw new Error("内联标签编辑器未渲染");
  return {
    host,
    editorControl,
    group,
    getValue: () => host.querySelector('[data-testid="value"]')?.textContent ?? "",
    getTokensSummary: () => host.querySelector('[data-testid="tokens"]')?.textContent ?? "",
  };
}

it("@ 和 / 标签渲染在编辑区内部而不是上方附件栏，点 × 可移除", async () => {
  const initial = createInitialMix();
  const { host, editorControl, getValue, getTokensSummary } = await mountHarness({
    initialText: initial.text,
    initialTokens: initial.tokens,
  });

  expect(host.querySelector('ul[aria-label="附件"]')).toBeNull();
  const inEditorTokens = editorControl.querySelectorAll("[data-composer-token]");
  expect(inEditorTokens).toHaveLength(2);
  expect(inEditorTokens[0]?.getAttribute("data-token-kind")).toBe("slash");
  expect(inEditorTokens[0]?.textContent).toContain("/plan");
  expect(inEditorTokens[1]?.getAttribute("data-token-kind")).toBe("mention");
  expect(inEditorTokens[1]?.textContent).toContain("@功能开发方案");

  const removeNote = editorControl.querySelector<HTMLButtonElement>(
    'button[aria-label="移除 @功能开发方案"]',
  );
  expect(removeNote).not.toBeNull();
  await act(async () => {
    removeNote?.click();
  });

  expect(getValue()).toBe("/plan 查看 ");
  expect(getTokensSummary()).toBe("tok-plan:0-5");
  expect(editorControl.querySelectorAll("[data-composer-token]")).toHaveLength(1);
});

it("Enter 优先走 onKeyDownBefore 或发送，Shift+Enter 在正文插入换行不发送", async () => {
  const onSend = vi.fn();
  const onKeyDownBefore = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
  const { editorControl, getValue } = await mountHarness({
    initialText: "hello",
    initialTokens: [],
    onSend,
    onKeyDownBefore,
  });

  await act(async () => {
    editorControl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(onKeyDownBefore).toHaveBeenCalledTimes(1);
  expect(onSend).not.toHaveBeenCalled();

  await act(async () => {
    editorControl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(onSend).toHaveBeenCalledTimes(1);

  await act(async () => {
    editorControl.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }),
    );
  });
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(getValue()).toContain("\n");
});

it("Backspace 将整个内联标签作为原子整体删除，Cmd/Ctrl+Z 撤销后恢复标签与样式", async () => {
  const step = insertComposerToken({
    text: "",
    tokens: [],
    replaceFrom: 0,
    replaceTo: 0,
    token: { kind: "mention", mention: { kind: "mcp", server: "sololab_notes", label: "笔记" } },
    appendSpace: false,
    id: "tok-notes",
  });
  const { editorControl, getValue, getTokensSummary } = await mountHarness({
    initialText: step.text,
    initialTokens: step.tokens,
  });

  expect(getTokensSummary()).toBe("tok-notes:0-3");

  // 把选区放到 token 末尾再按一次 Backspace，应整颗删掉而不是只删一个“记”字
  const cmContent = editorControl;
  await act(async () => {
    const view = (await import("@codemirror/view")).EditorView.findFromDOM(cmContent);
    expect(view).not.toBeNull();
    if (!view) return;
    view.dispatch({ selection: { anchor: 3 } });
    (await import("@codemirror/commands")).deleteCharBackward(view);
  });

  expect(getValue()).toBe("");
  expect(getTokensSummary()).toBe("");
  expect(editorControl.querySelectorAll("[data-composer-token]")).toHaveLength(0);

  await act(async () => {
    const view = (await import("@codemirror/view")).EditorView.findFromDOM(cmContent);
    expect(view).not.toBeNull();
    if (!view) return;
    (await import("@codemirror/commands")).undo(view);
  });

  expect(getValue()).toBe("@笔记");
  expect(getTokensSummary()).toBe("tok-notes:0-3");
  expect(editorControl.querySelectorAll("[data-composer-token]")).toHaveLength(1);
});

it("拖入本机文件到编辑区仍冒泡交给外层 onFilesDrop 处理", async () => {
  const onFilesDrop = vi.fn();
  const { editorControl, group } = await mountHarness({
    initialText: "补充图片",
    initialTokens: [],
    onFilesDrop,
  });

  const file = new File(["img"], "shot.png");
  const dragEnter = new Event("dragenter", { bubbles: true, cancelable: true });
  Object.defineProperty(dragEnter, "dataTransfer", {
    value: { files: [file], types: ["Files"], dropEffect: "none" },
  });
  const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(dropEvent, "dataTransfer", {
    value: { files: [file], types: ["Files"], dropEffect: "none" },
  });

  await act(async () => {
    group.dispatchEvent(dragEnter);
    editorControl.dispatchEvent(dropEvent);
  });

  expect(dropEvent.defaultPrevented).toBe(true);
  expect(onFilesDrop).toHaveBeenCalledWith([file]);
});

it("为内联标签编辑器保留水平行内边距，避免行首或换行后光标被裁剪不可见", async () => {
  const { editorControl } = await mountHarness({
    initialText: "",
    initialTokens: [],
  });

  const tokenHost = editorControl.closest(".cm-editor")?.parentElement;
  expect(tokenHost).not.toBeNull();
  expect(tokenHost?.style.getPropertyValue("--composer-px").trim()).toBe("2px");

  const styleText = Array.from(document.head.querySelectorAll("style"))
    .map((styleEl) => styleEl.textContent ?? "")
    .join("\n");
  expect(styleText).toMatch(/\.cm-content\s*\{[^}]*padding:\s*0\.375rem 0;/);
  expect(styleText).toMatch(/\.cm-line\s*\{[^}]*padding:\s*0 var\(--composer-px,\s*2px\);/);
  expect(styleText).not.toMatch(/\.cm-line\s*\{[^}]*padding:\s*0(?:px)?\s*;/);

  const defaultHost = document.createElement("div");
  document.body.append(defaultHost);
  const defaultRoot = createRoot(defaultHost);
  cleanups.push(() => {
    act(() => defaultRoot.unmount());
    defaultHost.remove();
  });

  await act(async () => {
    defaultRoot.render(
      <Composer
        variant="default"
        value=""
        tokens={[]}
        onChange={() => {}}
        onSend={() => {}}
        onStop={() => {}}
        generating={false}
      />,
    );
  });

  const defaultTokenHost = defaultHost.querySelector(".cm-editor")?.parentElement;
  expect(defaultTokenHost).not.toBeNull();
  expect(defaultTokenHost?.style.getPropertyValue("--composer-px").trim()).toBe("0.625rem");
});
