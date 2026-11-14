import type { NotesAIPort } from "@sololab/desktop/api";
import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";

/** 将官方 AI SDK 的流转到桌面 IPC；凭据不经过这里。 */
export function createNotesAITransport(port: NotesAIPort): ChatTransport<UIMessage> {
  return {
    async sendMessages({ messages, body, abortSignal }) {
      const definitions = body && "toolDefinitions" in body ? body.toolDefinitions : undefined;
      if (!definitions || typeof definitions !== "object" || Array.isArray(definitions)) {
        throw new Error("缺少笔记 AI 编辑工具定义");
      }
      if (abortSignal?.aborted) throw new DOMException("已取消", "AbortError");
      const id = crypto.randomUUID();
      let done = false;
      let controller: ReadableStreamDefaultController<UIMessageChunk>;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        abortSignal?.removeEventListener("abort", abort);
        if (error) controller.error(error);
        else controller.close();
      };
      const abort = () => {
        finish(new DOMException("已取消", "AbortError"));
        void port.cancel(id).catch(() => {});
      };
      const stream = new ReadableStream<UIMessageChunk>({
        start(value) {
          controller = value;
        },
        cancel() {
          done = true;
          abortSignal?.removeEventListener("abort", abort);
          return port.cancel(id);
        },
      });
      abortSignal?.addEventListener("abort", abort, { once: true });
      void port
        .start(
          id,
          { messages, toolDefinitions: definitions as Record<string, unknown> },
          (event) => {
            if (done) return;
            if (event.type === "chunk") controller.enqueue(event.chunk);
            else if (event.type === "error") finish(new Error(event.message));
            else finish();
          },
        )
        .catch((error: unknown) => {
          finish(error instanceof Error ? error : new Error("笔记 AI 请求失败"));
        });
      return stream;
    },
    async reconnectToStream() {
      return null;
    },
  };
}
