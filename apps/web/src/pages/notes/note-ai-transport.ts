import type { NotesAIPort } from "@sololab/desktop/api";
import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";
import { t } from "../../lib/i18n/index.ts";

/** 将官方 AI SDK 的流转到桌面 IPC；凭据不经过这里。 */
export function createNotesAITransport(port: NotesAIPort): ChatTransport<UIMessage> {
  return {
    async sendMessages({ messages, body, abortSignal }) {
      const definitions = body && "toolDefinitions" in body ? body.toolDefinitions : undefined;
      if (!definitions || typeof definitions !== "object" || Array.isArray(definitions)) {
        throw new Error(t("notes.ai.missingToolDefs"));
      }
      if (abortSignal?.aborted) throw new DOMException(t("notes.ai.cancelled"), "AbortError");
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
        finish(new DOMException(t("notes.ai.cancelled"), "AbortError"));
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
          finish(error instanceof Error ? error : new Error(t("notes.ai.requestFailed")));
        });
      return stream;
    },
    async reconnectToStream() {
      return null;
    },
  };
}
