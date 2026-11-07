import type { CodexTransport } from "@sololab/codex-protocol";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export class TauriCodexTransport implements CodexTransport {
  #messages = new Set<(line: string) => void>();
  #closes = new Set<(reason: string) => void>();
  #unlisten: UnlistenFn[] = [];
  #writes = Promise.resolve();
  #stop?: Promise<void>;
  #reason?: string;

  private constructor() {}

  static async start(): Promise<TauriCodexTransport> {
    const transport = new TauriCodexTransport();
    try {
      transport.#unlisten.push(
        await listen<string>("codex://message", ({ payload }) => {
          for (const listener of transport.#messages) listener(payload);
        }),
      );
      transport.#unlisten.push(
        await listen<string>("codex://closed", ({ payload }) => transport.#finish(payload)),
      );
      await invoke("codex_start");
      return transport;
    } catch (error) {
      transport.#finish(String(error));
      throw error;
    }
  }

  send(message: string): void {
    // initialize 后的 initialized 通知必须先于后续请求写入 stdin。
    this.#writes = this.#writes
      .then(async () => {
        if (!this.#reason) await invoke("codex_send", { message });
      })
      .catch((error: unknown) => {
        if (this.#reason) return;
        this.#finish(String(error));
        this.close();
      });
  }

  onMessage(listener: (message: string) => void): () => void {
    if (!this.#reason) this.#messages.add(listener);
    return () => this.#messages.delete(listener);
  }

  onClose(listener: (reason: string) => void): () => void {
    // CodexClient 要先完成构造，才能处理启动期间到达的关闭通知。
    if (this.#reason) queueMicrotask(() => listener(this.#reason ?? "Codex 已停止"));
    else this.#closes.add(listener);
    return () => this.#closes.delete(listener);
  }

  close(): void {
    this.#stop ??= invoke<void>("codex_stop");
    void this.#stop.catch(() => {});
    this.#finish("Codex 已停止");
  }

  async stop(): Promise<void> {
    this.close();
    await this.#stop;
  }

  #finish(reason: string): void {
    if (this.#reason) return;
    this.#reason = reason || "Codex 已停止";
    for (const unlisten of this.#unlisten.splice(0)) unlisten();
    this.#messages.clear();
    for (const listener of this.#closes) listener(this.#reason);
    this.#closes.clear();
  }
}
