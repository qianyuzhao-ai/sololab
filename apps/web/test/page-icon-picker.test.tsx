// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { showEmojiPanel, errorToast } = vi.hoisted(() => ({
  showEmojiPanel: vi.fn(),
  errorToast: vi.fn(),
}));
vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: true,
  desktop: () => ({ app: { showEmojiPanel } }),
}));
vi.mock("sonner", () => ({ toast: { error: errorToast } }));

import { PageIconPicker } from "../src/pages/notes/page-icon-picker.tsx";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  showEmojiPanel.mockResolvedValue(undefined);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function open(
  onChange = vi.fn(async (_icon: string | null) => {}),
  icon: string | null = null,
) {
  await act(async () => root.render(<PageIconPicker icon={icon} onChange={onChange} />));
  const trigger = host.querySelector("button");
  if (!trigger) throw new Error("缺少图标按钮");
  await act(async () => trigger.click());
  const input = document.querySelector<HTMLInputElement>('[aria-label="页面图标 Emoji"]');
  if (!input) throw new Error("缺少图标输入框");
  return input;
}

async function openNative() {
  const button = [...document.querySelectorAll("button")].find(
    (item) => item.textContent === "打开系统表情面板",
  );
  if (!button) throw new Error("缺少系统表情面板入口");
  await act(async () => button.click());
}

async function type(input: HTMLInputElement, value: string, composing = false) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(
      new InputEvent("input", { bubbles: true, data: value, isComposing: composing }),
    );
  });
}

describe("原生页面图标选择", () => {
  it("先聚焦专用输入框再打开系统面板，选中 Emoji 后只保存图标", async () => {
    showEmojiPanel.mockImplementation(async () => {
      expect(document.activeElement?.getAttribute("aria-label")).toBe("页面图标 Emoji");
    });
    const save = vi.fn(async (_icon: string | null) => {});
    const input = await open(save);
    expect(showEmojiPanel).not.toHaveBeenCalled();
    expect(input.classList.contains("sr-only")).toBe(true);
    expect(input.tabIndex).toBe(-1);
    await openNative();
    expect(showEmojiPanel).toHaveBeenCalledTimes(1);
    await type(input, "👩🏽‍💻");
    expect(save).toHaveBeenCalledExactlyOnceWith("👩🏽‍💻");
    expect(document.querySelector('[aria-label="页面图标 Emoji"]')).toBeNull();
  });

  it("常用图标可直接选择并标记当前图标，不调用系统面板", async () => {
    const save = vi.fn(async (_icon: string | null) => {});
    await open(save, "📚");
    const group = document.querySelector('[aria-label="常用图标"]');
    expect(group?.querySelectorAll("button")).toHaveLength(24);
    expect(group?.querySelector('[aria-label="书籍"]')?.getAttribute("aria-pressed")).toBe("true");
    const idea = group?.querySelector<HTMLButtonElement>('[aria-label="想法"]');
    if (!idea) throw new Error("缺少常用图标");
    await act(async () => idea.click());
    expect(save).toHaveBeenCalledExactlyOnceWith("💡");
    expect(showEmojiPanel).not.toHaveBeenCalled();
  });

  it("输入法组合完成后才保存，普通文字不当成图标", async () => {
    const save = vi.fn(async (_icon: string | null) => {});
    const input = await open(save);
    await openNative();
    await type(input, "文字");
    expect(save).not.toHaveBeenCalled();
    await act(async () =>
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })),
    );
    await type(input, "🇨🇳", true);
    expect(save).not.toHaveBeenCalled();
    await act(async () =>
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "🇨🇳" })),
    );
    expect(save).toHaveBeenCalledExactlyOnceWith("🇨🇳");
  });

  it("取消选择不修改原图标，重新打开仍显示常用图标且不调用系统面板", async () => {
    const save = vi.fn(async (_icon: string | null) => {});
    const input = await open(save, "📚");
    await act(async () =>
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(save).not.toHaveBeenCalled();
    expect(host.textContent).toContain("📚");
    expect(document.querySelector('[aria-label="页面图标 Emoji"]')).toBeNull();
    await act(async () => host.querySelector("button")?.click());
    expect(showEmojiPanel).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("笔记");
  });

  it("保存期间保持输入焦点且防止重复提交，失败后可重试", async () => {
    let rejectSave: (error: Error) => void = () => {};
    const save = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectSave = reject;
        }),
    );
    const input = await open(save, "📚");
    await openNative();
    await type(input, "💡");
    expect(input.readOnly).toBe(true);
    expect(document.activeElement).toBe(input);
    await type(input, "💡");
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => rejectSave(new Error("写入失败")));
    expect(input.readOnly).toBe(false);
    expect(errorToast).toHaveBeenCalledWith("图标未保存：写入失败");
    expect(host.textContent).toContain("📚");
  });

  it("移除图标保存 null；打开面板失败不会修改原图标", async () => {
    showEmojiPanel.mockRejectedValue(new Error("系统面板不可用"));
    const save = vi.fn(async (_icon: string | null) => {});
    await open(save, "📚");
    await openNative();
    expect(errorToast).toHaveBeenCalledWith("无法打开系统表情面板：系统面板不可用");
    expect(save).not.toHaveBeenCalled();
    const remove = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "移除图标",
    );
    if (!remove) throw new Error("缺少移除图标按钮");
    await act(async () => remove.click());
    expect(save).toHaveBeenCalledExactlyOnceWith(null);
  });
});
