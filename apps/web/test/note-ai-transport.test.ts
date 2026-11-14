import type { NotesAIEvent, NotesAIPort } from "@sololab/desktop/api";
import { describe, expect, it, vi } from "vitest";
import { createNotesAITransport } from "../src/pages/notes/note-ai-transport.ts";

function fixture() {
  const listeners = new Map<string, (event: NotesAIEvent) => void>();
  const port: NotesAIPort = {
    start: vi.fn(async (id, _request, listener) => {
      listeners.set(id, listener);
    }),
    cancel: vi.fn(async () => {}),
  };
  const transport = createNotesAITransport(port);
  const send = (signal?: AbortSignal) =>
    transport.sendMessages({
      trigger: "submit-message",
      chatId: "note",
      messageId: undefined,
      messages: [{ id: "u", role: "user", parts: [{ type: "text", text: "润色" }] }],
      body: { toolDefinitions: { edit: {} } },
      abortSignal: signal,
    });
  return { port, listeners, send };
}

describe("笔记 AI 传输", () => {
  it("隔离并发请求，完成后忽略晚到事件", async () => {
    const { listeners, send } = fixture();
    const first = (await send()).getReader();
    const second = (await send()).getReader();
    const [a, b] = [...listeners.values()];
    a?.({ type: "chunk", chunk: { type: "text-start", id: "a" } });
    b?.({ type: "chunk", chunk: { type: "text-start", id: "b" } });
    a?.({ type: "end" });
    a?.({ type: "chunk", chunk: { type: "text-start", id: "late" } });
    b?.({ type: "end" });
    expect((await first.read()).value).toEqual({ type: "text-start", id: "a" });
    expect((await first.read()).done).toBe(true);
    expect((await second.read()).value).toEqual({ type: "text-start", id: "b" });
  });

  it("取消会通知主进程并终止待读取的流", async () => {
    const { port, send } = fixture();
    const abort = new AbortController();
    const reader = (await send(abort.signal)).getReader();
    const read = reader.read();
    abort.abort();
    await expect(read).rejects.toMatchObject({ name: "AbortError" });
    expect(port.cancel).toHaveBeenCalledOnce();
  });

  it("已经取消的请求不启动", async () => {
    const { port, send } = fixture();
    await expect(send(AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(port.start).not.toHaveBeenCalled();
  });

  it("主进程启动失败能回到调用方", async () => {
    const { port, send } = fixture();
    vi.mocked(port.start).mockRejectedValue(new Error("未配置模型"));
    const reader = (await send()).getReader();
    await expect(reader.read()).rejects.toThrow("未配置模型");
  });

  it("消费方关闭流会取消对应请求", async () => {
    const { port, send } = fixture();
    await (await send()).cancel();
    expect(port.cancel).toHaveBeenCalledOnce();
  });
});
