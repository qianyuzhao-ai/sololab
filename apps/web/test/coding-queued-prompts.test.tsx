// @vitest-environment jsdom
import { EditorView } from "@codemirror/view";
import type { AgentApi, DesktopApi } from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { QueuedPrompt, QueuedPromptPatch } from "../src/lib/coding/agent-queue.ts";
import {
  readComposerDraft,
  resetComposerDrafts,
  writeComposerDraft,
} from "../src/lib/coding/composer-drafts.ts";
import {
  type ComposerInlineToken,
  insertComposerToken,
} from "../src/lib/coding/composer-tokens.ts";
import { formatLocalAttachmentsPromptBlock } from "../src/lib/coding/local-attachments.ts";
import { createSessionState } from "../src/lib/coding/session-reducer.ts";

const hoisted = vi.hoisted(() => {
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
  if (typeof globalThis.ResizeObserver === "undefined") {
    class StubResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = StubResizeObserver as unknown as typeof ResizeObserver;
  }
  const mockDesktop = {
    pages: {
      tree: vi.fn(async () => []),
      search: vi.fn(async () => []),
      onEvent: vi.fn(() => () => {}),
    },
    files: {
      readImage: vi.fn(async () => "data:image/png;base64,iVBORw0KGgo="),
    },
    contextBudget: {
      snapshot: vi.fn(async () => null),
    },
    voice: {
      getConfig: vi.fn(async () => ({ enabled: false })),
      onEvent: vi.fn(() => () => {}),
    },
  } as unknown as DesktopApi;
  return { mockDesktop };
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: false,
  desktop: () => hoisted.mockDesktop,
}));

import { CodingMain } from "../src/pages/coding/coding-main.tsx";
import {
  buildQueuedPromptPatchFromDraft,
  CodingQueuedPrompts,
  countQueuedPromptAttachments,
  extractQueuedPromptDraft,
  extractQueuedPromptEditableText,
  extractQueuedPromptFallbackBlocks,
} from "../src/pages/coding/coding-queued-prompts.tsx";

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
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  resetComposerDrafts();
});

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
  it("extractQueuedPromptDraft 与 countQueuedPromptAttachments 优先读取草稿并兼容无草稿条目", () => {
    const withDraft = createSampleEntry({
      draft: {
        text: "带附件的文本",
        attachments: [{ path: "/tmp/shot.png", name: "shot.png", kind: "image" }],
      },
    });
    expect(extractQueuedPromptEditableText(withDraft)).toBe("带附件的文本");
    expect(extractQueuedPromptDraft(withDraft)).toEqual({
      text: "带附件的文本",
      attachments: [{ path: "/tmp/shot.png", name: "shot.png", kind: "image" }],
    });
    expect(countQueuedPromptAttachments(withDraft)).toBe(1);

    const fileBlock = formatLocalAttachmentsPromptBlock([
      { path: "/tmp/spec.md", name: "spec.md", kind: "file" },
    ]);
    const withoutDraft = createSampleEntry({
      draft: undefined,
      prompt: [
        { type: "text", text: `第一段\n\n${fileBlock}` },
        { type: "text", text: "第二段" },
        { type: "localImage", path: "/tmp/a.png" },
        { type: "image", data: "abc", mimeType: "image/png" },
      ],
    });
    expect(extractQueuedPromptEditableText(withoutDraft)).toBe("第一段\n\n第二段");
    expect(extractQueuedPromptDraft(withoutDraft)).toEqual({
      text: "第一段\n\n第二段",
      attachments: [
        { path: "/tmp/spec.md", name: "spec.md", kind: "file" },
        { path: "/tmp/a.png", name: "a.png", kind: "image" },
      ],
    });
    expect(extractQueuedPromptFallbackBlocks(withoutDraft)).toEqual([
      { type: "image", data: "abc", mimeType: "image/png" },
    ]);
    expect(countQueuedPromptAttachments(withoutDraft)).toBe(3);
  });

  it("buildQueuedPromptPatchFromDraft 保留内联标签和附件、降级本地斜杠命令，并在空内容时返回 null", () => {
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

    const updated = buildQueuedPromptPatchFromDraft({
      text: `${stepped.text}请补充单元测试`,
      tokens: stepped.tokens as ComposerInlineToken[],
      attachments: [{ path: "/tmp/pic.png", name: "pic.png", kind: "image" }],
      supportsImage: true,
    });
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
    const attachmentOnly = buildQueuedPromptPatchFromDraft({
      text: "   ",
      tokens: [],
      attachments: [{ path: "/tmp/pic.png", name: "pic.png", kind: "image" }],
      supportsImage: true,
    });
    expect(attachmentOnly).not.toBeNull();
    expect(attachmentOnly?.label).toBe("pic.png");
    expect(attachmentOnly?.prompt).toEqual([{ type: "localImage", path: "/tmp/pic.png" }]);

    // 无附件且文本清空返回 null；本地命令文本如 /new 不触发 localSlash 而保留为普通文本。
    expect(
      buildQueuedPromptPatchFromDraft({
        text: "   ",
        tokens: [],
        attachments: [],
        supportsImage: true,
      }),
    ).toBeNull();
    expect(
      buildQueuedPromptPatchFromDraft({
        text: "/new",
        tokens: [],
        attachments: [],
        supportsImage: true,
      }),
    ).toEqual({
      label: "/new",
      prompt: [{ type: "text", text: "/new" }],
      draft: { text: "/new", attachments: [] },
    });
  });
});

describe("CodingQueuedPrompts 单行展示交互", () => {
  function mount(
    entries: QueuedPrompt[],
    overrides: Partial<Parameters<typeof CodingQueuedPrompts>[0]> = {},
  ) {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    const onEdit = vi.fn((_entry: QueuedPrompt) => {});
    const onCancelEdit = vi.fn((_id: string) => {});
    const onSteer = vi.fn((_id: string) => {});
    const onRemove = vi.fn((_id: string) => {});
    const onRetry = vi.fn((_id: string) => {});

    act(() => {
      root.render(
        <CodingQueuedPrompts
          entries={entries}
          onEdit={onEdit}
          onCancelEdit={onCancelEdit}
          onSteer={onSteer}
          onRemove={onRemove}
          onRetry={onRetry}
          {...overrides}
        />,
      );
    });
    const unmount = () => {
      act(() => root.unmount());
      host.remove();
    };
    cleanups.push(unmount);

    return { host, unmount, onEdit, onCancelEdit, onSteer, onRemove, onRetry };
  }

  it("按状态展示插话、编辑、取消编辑、重试与取消按钮，且不在列表内渲染文本框", () => {
    const editingEntry = createSampleEntry({
      id: "q-editing",
      label: "编辑项",
      status: "editing",
      priority: "queue",
    });
    const waitEntry = createSampleEntry({
      id: "q-wait",
      label: "等待项",
      status: "waiting",
      priority: "queue",
    });
    const { host, onEdit, onCancelEdit, onSteer, onRemove, onRetry } = mount(
      [
        waitEntry,
        editingEntry,
        createSampleEntry({ id: "q-steer", label: "插话项", status: "waiting", priority: "steer" }),
        createSampleEntry({ id: "q-fail", label: "失败项", status: "failed", priority: "queue" }),
        createSampleEntry({ id: "q-send", label: "发送项", status: "sending", priority: "queue" }),
      ],
      { editingId: "q-editing" },
    );

    expect(host.querySelector("textarea")).toBeNull();

    const rows = Array.from(host.querySelectorAll("li"));
    expect(rows).toHaveLength(5);

    // waiting + queue: 插话、编辑、取消
    expect(
      Array.from(rows[0]?.querySelectorAll("button") ?? []).map((b) => b.textContent?.trim()),
    ).toEqual(["插话", "编辑", "取消"]);

    // editing: 取消编辑、移除（不展开内联输入框）
    expect(rows[1]?.getAttribute("data-editing")).toBe("true");
    expect(
      Array.from(rows[1]?.querySelectorAll("button") ?? []).map((b) => b.textContent?.trim()),
    ).toEqual(["取消编辑", "移除"]);

    // waiting + steer: 隐藏 插话
    expect(
      Array.from(rows[2]?.querySelectorAll("button") ?? []).map((b) => b.textContent?.trim()),
    ).toEqual(["编辑", "取消"]);

    // failed: 重试、编辑、取消
    expect(
      Array.from(rows[3]?.querySelectorAll("button") ?? []).map((b) => b.textContent?.trim()),
    ).toEqual(["重试", "编辑", "取消"]);

    // sending: 取消按钮禁用
    const sendCancel = rows[4]?.querySelector<HTMLButtonElement>('button[aria-label="取消排队"]');
    expect(sendCancel?.disabled).toBe(true);

    act(() => {
      rows[0]?.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
      rows[0]?.querySelector<HTMLButtonElement>('button[aria-label="插话发送"]')?.click();
      rows[1]?.querySelector<HTMLButtonElement>('button[aria-label="取消编辑排队消息"]')?.click();
      rows[2]?.querySelector<HTMLButtonElement>('button[aria-label="取消排队"]')?.click();
      rows[3]?.querySelector<HTMLButtonElement>('button[aria-label="重试发送"]')?.click();
    });
    expect(onEdit).toHaveBeenCalledWith(waitEntry);
    expect(onSteer).toHaveBeenCalledWith("q-wait");
    expect(onCancelEdit).toHaveBeenCalledWith("q-editing");
    expect(onRemove).toHaveBeenCalledWith("q-steer");
    expect(onRetry).toHaveBeenCalledWith("q-fail");
  });
});

function createStubAgentApi(): AgentApi {
  return {
    setConfigOption: vi.fn(async () => ({ configOptions: [] })),
    setMode: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
  } as unknown as AgentApi;
}

function CodingMainQueueHarness({
  initialEntries,
  draftKey,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onSteerQueued,
  onRemove,
}: {
  initialEntries: QueuedPrompt[];
  draftKey: string;
  onStartEdit: (id: string) => boolean;
  onSaveEdit: (id: string, patch: QueuedPromptPatch) => boolean;
  onCancelEdit: (id: string) => void;
  onSteerQueued: (id: string, patch?: QueuedPromptPatch) => Promise<void>;
  onRemove: (id: string) => void;
}) {
  const [entries, setEntries] = useState(initialEntries);
  return (
    <CodingMain
      api={createStubAgentApi()}
      agentName="Antigravity CLI"
      project="/tmp/demo"
      projectMenuDisabled={false}
      projects={["/tmp/demo"]}
      onSelectProject={vi.fn()}
      onChooseProject={vi.fn()}
      sessionId="sess-1"
      draftKey={draftKey}
      sessionState={{
        ...createSessionState(),
        turns: [
          {
            id: "turn-1",
            status: "inProgress",
            items: [{ id: "u-1", type: "userMessage", blocks: [{ type: "text", text: "hi" }] }],
          },
        ],
      }}
      approvals={[]}
      onRespondPermission={vi.fn(async () => {})}
      queuedPrompts={entries}
      onQueuePrompt={vi.fn()}
      onSteerPrompt={vi.fn(async () => {})}
      onStartEditQueuedPrompt={(id) => {
        const ok = onStartEdit(id);
        if (!ok) return false;
        setEntries((curr) =>
          curr.map((item) => (item.id === id ? { ...item, status: "editing" } : item)),
        );
        return true;
      }}
      onUpdateQueuedPrompt={(id, patch) => {
        const ok = onSaveEdit(id, patch);
        if (!ok) return false;
        setEntries((curr) =>
          curr.map((item) => (item.id === id ? { ...item, ...patch, status: "waiting" } : item)),
        );
        return true;
      }}
      onCancelEditQueuedPrompt={(id) => {
        onCancelEdit(id);
        setEntries((curr) =>
          curr.map((item) => (item.id === id ? { ...item, status: "waiting" } : item)),
        );
      }}
      onSteerQueuedPrompt={async (id, patch) => {
        await onSteerQueued(id, patch);
        setEntries((curr) =>
          curr.map((item) =>
            item.id === id
              ? { ...item, ...(patch ?? {}), status: "waiting", priority: "steer" }
              : item,
          ),
        );
      }}
      onRemoveQueuedPrompt={(id) => {
        onRemove(id);
        setEntries((curr) => curr.filter((item) => item.id !== id));
      }}
      onRetryQueuedPrompt={vi.fn()}
      onSendPrompt={vi.fn(async () => true)}
      onConfigOptionsUpdated={vi.fn()}
      onModeUpdated={vi.fn()}
      onAuthRequired={vi.fn()}
      onSlashAction={vi.fn(async () => {})}
      canCreateDraft={false}
    />
  );
}

describe("CodingMain 排队消息回到主输入框编辑", () => {
  function mountCodingMain(initialEntries: QueuedPrompt[], initialDraft = "") {
    const draftKey = "session:sess-1";
    if (initialDraft) {
      writeComposerDraft(draftKey, { text: initialDraft, attachments: [] });
    }
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const onStartEdit = vi.fn((_id: string) => true);
    const onSaveEdit = vi.fn((_id: string, _patch: QueuedPromptPatch) => true);
    const onCancelEdit = vi.fn((_id: string) => {});
    const onSteerQueued = vi.fn(async (_id: string, _patch?: QueuedPromptPatch) => {});
    const onRemove = vi.fn((_id: string) => {});

    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingMainQueueHarness
            initialEntries={initialEntries}
            draftKey={draftKey}
            onStartEdit={onStartEdit}
            onSaveEdit={onSaveEdit}
            onCancelEdit={onCancelEdit}
            onSteerQueued={onSteerQueued}
            onRemove={onRemove}
          />
        </QueryClientProvider>,
      );
    });

    const unmount = () => {
      act(() => root.unmount());
      queryClient.clear();
      host.remove();
    };
    cleanups.push(unmount);

    return {
      host,
      draftKey,
      unmount,
      onStartEdit,
      onSaveEdit,
      onCancelEdit,
      onSteerQueued,
      onRemove,
    };
  }

  function getComposerEditor(host: HTMLElement): HTMLElement {
    const editor = host.querySelector<HTMLElement>('[role="textbox"]');
    if (!editor) throw new Error("未找到主输入框编辑器");
    return editor;
  }

  function setComposerEditorText(editor: HTMLElement, text: string) {
    const view = EditorView.findFromDOM(editor);
    if (!view) throw new Error("未找到 CodeMirror EditorView");
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
    });
  }

  it("点击编辑把内容和附件还原到主输入框，支持保存、Esc 取消还原原草稿以及保存并插话", () => {
    const entry = createSampleEntry({
      id: "q-edit",
      label: "原排队消息",
      prompt: [
        { type: "text", text: "原排队消息" },
        { type: "localImage", path: "/tmp/shot.png" },
      ],
      draft: {
        text: "原排队消息",
        attachments: [{ path: "/tmp/shot.png", name: "shot.png", kind: "image" }],
      },
    });
    const { host, onStartEdit, onSaveEdit, onCancelEdit, onSteerQueued, onRemove } =
      mountCodingMain([entry], "原本未发完的草稿");

    const editor = getComposerEditor(host);
    expect(editor.textContent).toBe("原本未发完的草稿");

    // 点击排队条中的「编辑」：内容和附件回到主输入框，排队区不再渲染 textarea。
    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    expect(onStartEdit).toHaveBeenCalledWith("q-edit");
    expect(host.querySelector('[data-slot="coding-queued-prompts"] textarea')).toBeNull();
    expect(editor.textContent).toBe("原排队消息");
    expect(
      host.querySelector('ul[aria-label="附件"] button[aria-label="移除 shot.png"]'),
    ).not.toBeNull();

    // 按 Esc 取消编辑：不移除排队消息，同时无损恢复进入编辑前的草稿。
    act(() => {
      editor.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(onCancelEdit).toHaveBeenCalledWith("q-edit");
    expect(onRemove).not.toHaveBeenCalled();
    expect(editor.textContent).toBe("原本未发完的草稿");
    expect(host.querySelector('ul[aria-label="附件"]')).toBeNull();

    // 再次点击编辑，在主输入框中修改文字并点击保存修改按钮。
    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    expect(editor.textContent).toBe("原排队消息");
    act(() => {
      setComposerEditorText(editor, "在主输入框里改好的消息");
    });
    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="保存修改"]')?.click();
    });
    expect(onSaveEdit).toHaveBeenCalledTimes(1);
    const savedPatch = onSaveEdit.mock.calls[0]?.[1] as QueuedPromptPatch;
    expect(savedPatch.label).toBe("在主输入框里改好的消息");
    expect(savedPatch.draft?.attachments).toHaveLength(1);
    expect(savedPatch.prompt.some((block) => block.type === "localImage")).toBe(true);
    // 保存后恢复原来的草稿。
    expect(editor.textContent).toBe("原本未发完的草稿");

    // 再次编辑并按 ⌘Enter 保存并立即插话（顺便在主输入框里移除附件）。
    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    act(() => {
      host
        .querySelector<HTMLButtonElement>(
          'ul[aria-label="附件"] button[aria-label="移除 shot.png"]',
        )
        ?.click();
      setComposerEditorText(editor, "改完立刻插话");
    });
    act(() => {
      editor.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          metaKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(onSteerQueued).toHaveBeenCalledWith(
      "q-edit",
      expect.objectContaining({
        label: "改完立刻插话",
        draft: expect.objectContaining({ text: "改完立刻插话", attachments: [] }),
      }),
    );
    expect(editor.textContent).toBe("原本未发完的草稿");
  });

  it("编辑态卸载时主动还原排队状态，且不污染会话原有草稿", () => {
    const { host, draftKey, unmount, onCancelEdit } = mountCodingMain(
      [
        createSampleEntry({
          id: "q-plain",
          label: "排队消息正文",
          draft: { text: "排队消息正文", attachments: [] },
        }),
      ],
      "会话原草稿",
    );

    act(() => {
      host.querySelector<HTMLButtonElement>('button[aria-label="编辑排队消息"]')?.click();
    });
    expect(getComposerEditor(host).textContent).toBe("排队消息正文");

    unmount();
    expect(onCancelEdit).toHaveBeenCalledWith("q-plain");
    expect(readComposerDraft(draftKey).text).toBe("会话原草稿");
  });
});
