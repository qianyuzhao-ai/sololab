import type { LanguageModel } from "ai";
import type { NotesAIEvent, NotesAIRequest } from "../shared/notes-ai.ts";
import { mt } from "./i18n/index.ts";
import { streamNotesAI } from "./notes-ai-stream.ts";

export class NotesAIJobs {
  readonly #jobs = new Map<string, AbortController>();
  readonly #model: () => Promise<LanguageModel>;
  constructor(model: () => Promise<LanguageModel>) {
    this.#model = model;
  }

  start(id: string, request: NotesAIRequest, emit: (event: NotesAIEvent) => void) {
    if (typeof id !== "string" || !/^[\w-]{1,100}$/.test(id))
      throw new Error(mt("notesAi.invalidJobId"));
    if (this.#jobs.has(id)) throw new Error(mt("notesAi.duplicateJob"));
    if (this.#jobs.size >= 2) throw new Error(mt("notesAi.tooManyJobs"));
    if (JSON.stringify(request).length > 200_000) throw new Error(mt("notesAi.contextTooLong"));
    const controller = new AbortController();
    this.#jobs.set(id, controller);
    const timer = setTimeout(() => controller.abort(), 120_000);
    const send = (event: NotesAIEvent) => {
      if (this.#jobs.get(id) === controller) emit(event);
    };
    void (async () => {
      try {
        const model = await this.#model();
        const stream = await streamNotesAI(model, request, controller.signal);
        for await (const chunk of stream) send({ type: "chunk", chunk });
        if (controller.signal.aborted) send({ type: "error", message: mt("notesAi.aborted") });
        else send({ type: "end" });
      } catch {
        send({ type: "error", message: mt("notesAi.requestFailed") });
      } finally {
        clearTimeout(timer);
        if (this.#jobs.get(id) === controller) this.#jobs.delete(id);
      }
    })();
  }

  cancel(id: string) {
    const controller = this.#jobs.get(id);
    this.#jobs.delete(id);
    controller?.abort();
  }

  cancelAll() {
    for (const id of this.#jobs.keys()) this.cancel(id);
  }
}
