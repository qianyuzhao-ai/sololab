import { getDocument } from "@blocknote/server-util/dom";
import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NoteAISaveGuard } from "../src/pages/notes/note-ai-save-guard.ts";

const testDocument = getDocument();

beforeAll(() => {
  const document = testDocument;
  const window = document.defaultView;
  if (!window) throw new Error("测试 DOM 缺少 window");
  window.HTMLElement.prototype.scrollIntoView = () => {};
  // jsdom 不做布局；撤销触发的滚动只需要一个空几何结果。
  Object.defineProperties(window.Range.prototype, {
    getClientRects: { value: () => [], configurable: true },
    getBoundingClientRect: { value: () => new window.DOMRect(), configurable: true },
  });
  for (const name of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "Element",
    "Node",
    "Text",
    "MutationObserver",
    "DOMParser",
    "getComputedStyle",
  ] as const) {
    vi.stubGlobal(name, name === "window" ? window : name === "document" ? document : window[name]);
  }
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function fixture() {
  const document = testDocument;
  const { BlockNoteEditor } = await import("@blocknote/core");
  const { AIExtension, aiDocumentFormats } = await import("@blocknote/xl-ai");
  const transport: ChatTransport<UIMessage> = {
    async sendMessages() {
      const input = {
        operations: [
          { type: "update", id: "first$", block: "<p>今天完成了笔记 AI 接入验证。</p>" },
        ],
      };
      return new ReadableStream<UIMessageChunk>({
        start(controller) {
          controller.enqueue({ type: "start", messageId: "result" });
          controller.enqueue({
            type: "tool-input-start",
            toolCallId: "edit",
            toolName: "applyDocumentOperations",
          });
          controller.enqueue({
            type: "tool-input-delta",
            toolCallId: "edit",
            inputTextDelta: JSON.stringify(input),
          });
          controller.enqueue({
            type: "tool-input-available",
            toolCallId: "edit",
            toolName: "applyDocumentOperations",
            input,
          });
          controller.enqueue({ type: "finish" });
          controller.close();
        },
      });
    },
    async reconnectToStream() {
      return null;
    },
  };
  const editor = BlockNoteEditor.create({
    initialContent: [
      { id: "first", type: "paragraph", content: "今天做了测试。" },
      { id: "keep", type: "paragraph", content: "这段不要修改。" },
    ],
    extensions: [
      AIExtension({
        transport,
        streamToolsProvider: aiDocumentFormats.html.getStreamToolsProvider({ withDelays: false }),
      }),
    ],
  });
  const element = document.createElement("div");
  document.body.append(element);
  editor.mount(element);
  const ai = editor.getExtension(AIExtension);
  if (!ai) throw new Error("测试未加载官方 AI 扩展");
  const saved: string[] = [];
  const guard = new NoteAISaveGuard({
    isOpen: () => ai.store.state.aiMenuState !== "closed",
    abort: () => ai.abort(),
    reject: () => ai.rejectChanges(),
    save: () => saved.push(JSON.stringify(editor.document)),
  });
  const off = editor.onChange(() => guard.changed());
  const offState = ai.store.subscribe(({ currentVal }) => {
    if (currentVal.aiMenuState === "closed") guard.closed();
  });
  cleanups.push(() => {
    off();
    offState();
    guard.dispose();
    editor.unmount();
    element.remove();
  });
  editor.setTextCursorPosition("first", "end");
  ai.openAIMenuAtBlock("first");
  await ai.invokeAI({ userPrompt: "润色第一段", useSelection: false });
  expect(ai.store.state.aiMenuState).toMatchObject({ status: "user-reviewing" });
  expect(saved).toEqual([]);
  return { editor, ai, saved, guard };
}

describe("官方 BlockNote AI 建议生命周期（离线模型）", () => {
  it("接受后保存最终正文，保留未修改块", async () => {
    const { editor, ai, saved } = await fixture();
    ai.acceptChanges();
    await vi.waitFor(() => expect(saved.length).toBeGreaterThan(0));
    expect(saved.at(-1)).toContain("今天完成了笔记 AI 接入验证。");
    expect(saved.at(-1)).not.toContain("今天做了测试。");
    expect(JSON.stringify(editor.getBlock("keep"))).toContain("这段不要修改。");
    expect(editor.undo()).toBe(true);
    expect(JSON.stringify(editor.getBlock("first"))).toContain("今天做了测试。");
  });
  it("拒绝后恢复原文，不保存建议", async () => {
    const { ai, saved } = await fixture();
    ai.rejectChanges();
    await vi.waitFor(() => expect(saved.length).toBeGreaterThan(0));
    expect(saved.at(-1)).toContain("今天做了测试。");
    expect(saved.join()).not.toContain("今天完成了笔记 AI 接入验证。");
  });
  it("MCP 更新先拒绝建议，再保存外部最新内容", async () => {
    const { editor, saved, guard } = await fixture();
    await guard.external(() => editor.updateBlock("first", { content: "MCP 新内容" }));
    expect(saved.at(-1)).toContain("MCP 新内容");
    expect(saved.join()).not.toContain("今天完成了笔记 AI 接入验证。");
  });
});
