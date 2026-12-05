// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { QueuedPrompt, QueuedPromptPatch } from "../src/lib/coding/agent-queue.ts";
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

import {
  buildUpdatedQueuedPrompt,
  CodingQueuedPrompts,
  countQueuedPromptAttachments,
  extractQueuedPromptEditableText,
} from "../src/pages/coding/coding-queued-prompts.tsx";

beforeAll(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function createSampleEntry(overrides: Partial<QueuedPrompt> = {}): QueuedPrompt {
  return {
    id: "q-1",
    sessionId: "sess-1",
    label: "排队测试",
    prompt: [{ type: "text", text: "排队测试" }],
    status: "waiting",
    priority: "queue",
    draft: {
      text: "排队测试",
      attachments: [],
    },
    ...overrides,
  };
}

describe("coding-queued-prompts 纯函数", () => {
  it("extractQueuedPromptEditableText 与 countQueuedPromptAttachments 优先读取草稿并兼容无草稿条目", () => {
    const withDraft = createSampleEntry({
      draft: {
        text: "带附件的文本",
        attachments: [{ path: "/tmp/shot.png", name: "shot.png", kind: "image" }],
      },
    });
    expect(extractQueuedPromptEditableText(withDraft)).toBe("带附件的文本");
    expect(countQueuedPromptAttachments(withDraft)).toBe(1);

    const withoutDraft = createSampleEntry({
      draft: undefined,
      prompt: [
        { type: "text", text: "第一段" },
        { type: "text", text: "第二段" },
        { type: "localImage", path: "/tmp/a.png" },
      ],
    });
    expect(extractQueuedPromptEditableText(withoutDraft)).toBe("第一段\n\n第二段");
    expect(countQueuedPromptAttachments(withoutDraft)).toBe(1);
  });

  it("buildUpdatedQueuedPrompt 保留内联标签和图片附件、降级本地斜杠命令，并在空内容时返回 null", () => {
    const stepped = insertComposerToken({
      text: "",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 0,
      token: {
        kind: "mention",
        mention: { kind: "note", id: "note-1", title: "需求文档", icon: "📝" },
      },
      id: "tok-note",
    });
    const entry = createSampleEntry({
      draft: {
        text: `${stepped.text}请检查`,
        tokens: stepped.tokens as ComposerInlineToken[],
        attachments: [{ path: "/tmp/pic.png", name: "pic.png", kind: "image" }],
      },
    });

    const updated = buildUpdatedQueuedPrompt(entry, `${stepped.text}请补充单元测试`, true);
    expect(updated).not.toBeNull();
    expect(updated?.label).toBe("@需求文档 请补充单元测试");
    expect(updated?.draft?.tokens).toHaveLength(1);
    expect(updated?.draft?.attachments).toEqual([
      { path: "/tmp/pic.png", name: "pic.png", kind: "image" },
    ]);
    expect(updated?.prompt.some((block) => block.type === "localImage")).toBe(true);
    expect(
      updated?.prompt.some(
        (block) => block.type === "text" && block.text.includes("<sololab_mentions>"),
      ),
    ).toBe(true);

    // 清空文本但仍有附件时保留附件，仅清文本。
    const attachmentOnly = buildUpdatedQueuedPrompt(entry, "   ", true);
    expect(attachmentOnly).not.toBeNull();
    expect(attachmentOnly?.label).toBe("pic.png");
    expect(attachmentOnly?.prompt).toEqual([{ type: "localImage", path: "/tmp/pic.png" }]);

    // 无附件且文本清空返回 null；本地命令文本如 /new 不触发 localSlash 而保留为普通文本。
    const textOnly = createSampleEntry();
    expect(buildUpdatedQueuedPrompt(textOnly, "   ", true)).toBeNull();
    const slashText = buildUpdatedQueuedPrompt(textOnly, "/new", true);
    expect(slashText).toEqual({
      label: "/new",
      prompt: [{ type: "text", text: "/new" }],
      draft: { text: "/new", attachments: [] },
    });
  });
});

function QueuedPromptsHarness({
  initialEntries,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onSteer,
  onRemove,
  onRetry,
  overrides,
}: {
  initialEntries: QueuedPrompt[];
  onStartEdit: (id: string) => boolean;
  onSaveEdit: (id: string, patch: QueuedPromptPatch) => boolean;
  onCancelEdit: (id: string) => void;
  onSteer: (id: string, patch?: QueuedPromptPatch) => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  overrides?: Partial<Parameters<typeof CodingQueuedPrompts>[0]>;
}) {
  const [entries, setEntries] = useState(initialEntries);
  return (
    <CodingQueuedPrompts
      entries={entries}
      supportsImage
      onStartEdit={(id) => {
        const allowed = onStartEdit(id);
        if (!allowed) return false;
        setEntries((curr) =>
          curr.map((item) => (item.id === id ? { ...item, status: "editing" } : item)),
        );
        return true;
      }}
      onSaveEdit={(id, patch: QueuedPromptPatch) => {
        const allowed = onSaveEdit(id, patch);
        if (!allowed) return false;
        setEntries((curr) =>
          curr.map((item) => (item.id === id ? { ...item, ...patch, status: "waiting" } : item)),
        );
        return true;
      }}
      onCancelEdit={(id) => {
        onCancelEdit(id);
        setEntries((curr) =>
          curr.map((item) => (item.id === id ? { ...item, status: "waiting" } : item)),
        );
      }}
      onSteer={(id, patch) => {
        if (patch === undefined) {
          onSteer(id);
        } else {
          onSteer(id, patch);
        }
      }}
      onRemove={(id) => {
        onRemove(id);
        setEntries((curr) => curr.filter((item) => item.id !== id));
      }}
      onRetry={(id) => {
        onRetry(id);
      }}
      {...overrides}
    />
  );
}

describe("CodingQueuedPrompts 组件交互", () => {
  function mount(
    initialEntries: QueuedPrompt[],
    overrides: Partial<Parameters<typeof CodingQueuedPrompts>[0]> = {},
  ) {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    const onStartEdit = vi.fn((_id: string) => true);
    const onSaveEdit = vi.fn((_id: string, _patch: QueuedPromptPatch) => true);
    const onCancelEdit = vi.fn((_id: string) => {});
    const onSteer = vi.fn((_id: string, _patch?: QueuedPromptPatch) => {});
    const onRemove = vi.fn((_id: string) => {});
    const onRetry = vi.fn((_id: string) => {});

    act(() => {
      root.render(
        <QueuedPromptsHarness
          initialEntries={initialEntries}
          onStartEdit={onStartEdit}
          onSaveEdit={onSaveEdit}
          onCancelEdit={onCancelEdit}
          onSteer={onSteer}
          onRemove={onRemove}
          onRetry={onRetry}
          overrides={overrides}
        />,
      );
    });
    const unmount = () => {
      act(() => root.unmount());
      host.remove();
    };
    cleanups.push(unmount);

    return {
      host,
      unmount,
      onStartEdit,
      onSaveEdit,
      onCancelEdit,
      onSteer,
      onRemove,
      onRetry,
    };
  }

  it("按状态展示插话、编辑、重试与取消按钮，sending 状态禁用操作", () => {
    const { host, onSteer, onRemove, onRetry } = mount([
      createSampleEntry({ id: "q-wait", label: "等待项", status: "waiting", priority: "queue" }),
      createSampleEntry({ id: "q-steer", label: "插话项", status: "waiting", priority: "steer" }),
      createSampleEntry({ id: "q-fail", label: "失败项", status: "failed", priority: "queue" }),
      createSampleEntry({ id: "q-send", label: "发送项", status: "sending", priority: "queue" }),
    ]);

    const rows = Array.from(host.querySelectorAll("li"));
    expect(rows).toHaveLength(4);

    // waiting + queue: 插话、编辑、取消
    const waitButtons = Array.from(rows[0]?.querySelectorAll("button") ?? []).map((b) =>
      b.textContent?.trim(),
    );
    expect(waitButtons).toEqual(["插话", "编辑", "取消"]);

    // waiting + steer: 隐藏 插话
    const steerButtons = Array.from(rows[1]?.querySelectorAll("button") ?? []).map((b) =>
      b.textContent?.trim(),
    );
    expect(steerButtons).toEqual(["编辑", "取消"]);

    // failed: 重试、编辑、取消
    const failButtons = Array.from(rows[2]?.querySelectorAll("button") ?? []).map((b) =>
      b.textContent?.trim(),
    );
    expect(failButtons).toEqual(["重试", "编辑", "取消"]);

    // sending: 取消按钮禁用
    const sendCancel = rows[3]?.querySelector<HTMLButtonElement>('button[aria-label="取消排队"]');
    expect(sendCancel?.disabled).toBe(true);

    // 点击常态重试、插话、取消
    act(() => {
      rows[2]?.querySelector<HTMLButtonElement>('button[aria-label="重试发送"]')?.click();
      rows[0]?.querySelector<HTMLButtonElement>('button[aria-label="插话发送"]')?.click();
      rows[1]?.querySelector<HTMLButtonElement>('button[aria-label="取消排队"]')?.click();
    });
    expect(onRetry).toHaveBeenCalledWith("q-fail");
    expect(onSteer).toHaveBeenCalledWith("q-wait");
    expect(onRemove).toHaveBeenCalledWith("q-steer");
  });

  it("支持二次编辑保存（含 Enter）、Esc 取消以及保存并插话", () => {
    const entry = createSampleEntry({
      id: "q-edit",
      label: "原消息",
      prompt: [
        { type: "text", text: "原消息" },
        { type: "localImage", path: "/tmp/shot.png" },
      ],
      draft: {
        text: "原消息",
        attachments: [{ path: "/tmp/shot.png", name: "shot.png", kind: "image" }],
      },
    });
    const { host, onStartEdit, onSaveEdit, onCancelEdit, onSteer, onRemove } = mount([entry]);

    // 点击编辑按钮
    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    expect(onStartEdit).toHaveBeenCalledWith("q-edit");

    const textarea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="编辑排队消息"]');
    expect(textarea?.value).toBe("原消息");

    // 按 Esc 取消编辑，不移除消息
    act(() => {
      textarea?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(onCancelEdit).toHaveBeenCalledWith("q-edit");
    expect(onRemove).not.toHaveBeenCalled();
    expect(host.querySelector('textarea[aria-label="编辑排队消息"]')).toBeNull();

    // 再次进入编辑，清空文本仍因含附件而可保存；保存更新文本并保留附件
    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    const textarea2 = host.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="编辑排队消息"]',
    );
    if (!textarea2) throw new Error("未找到编辑框");

    act(() => {
      setTextareaValue(textarea2, "");
    });
    const saveBtnWhenAttachment = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "保存",
    );
    expect(saveBtnWhenAttachment?.disabled).toBe(false);

    act(() => {
      setTextareaValue(textarea2, "改写后的排队消息");
    });
    act(() => {
      textarea2.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    expect(onSaveEdit).toHaveBeenCalledTimes(1);
    const savedPatch = onSaveEdit.mock.calls[0]?.[1] as QueuedPromptPatch;
    expect(savedPatch.label).toBe("改写后的排队消息");
    expect(savedPatch.draft?.attachments).toHaveLength(1);
    expect(savedPatch.prompt.some((b) => b.type === "localImage")).toBe(true);

    // 再次编辑并点击「保存并插话」
    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    const textarea3 = host.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="编辑排队消息"]',
    );
    if (!textarea3) throw new Error("未找到编辑框");
    act(() => {
      setTextareaValue(textarea3, "改写并立刻插话");
    });
    const saveAndSteerBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("保存并插话"),
    );
    act(() => {
      saveAndSteerBtn?.click();
    });
    expect(onSteer).toHaveBeenCalledWith(
      "q-edit",
      expect.objectContaining({ label: "改写并立刻插话" }),
    );
  });

  it("无附件且文本为空时禁用保存，编辑态卸载时主动还原状态", () => {
    const { host, unmount, onCancelEdit } = mount([
      createSampleEntry({
        id: "q-plain",
        label: "纯文本",
        draft: { text: "纯文本", attachments: [] },
      }),
    ]);

    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="编辑排队消息"]');
    if (!textarea) throw new Error("未找到编辑框");
    act(() => {
      setTextareaValue(textarea, "   ");
    });

    const saveBtn = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "保存",
    );
    const steerBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("保存并插话"),
    );
    expect(saveBtn?.disabled).toBe(true);
    expect(steerBtn?.disabled).toBe(true);

    // 处于编辑态时组件卸载（如切换会话）应回调 onCancelEdit 避免永久卡在 editing。
    unmount();
    expect(onCancelEdit).toHaveBeenCalledWith("q-plain");
  });
});
