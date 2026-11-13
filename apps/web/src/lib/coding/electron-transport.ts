import type { CodexTransport } from "@sololab/codex-protocol";
import type { DesktopApi } from "@sololab/desktop/api";

/**
 * Electron 里的 Codex 传输：经预加载脚本把每一行交给主进程，主进程写进 app-server 的 stdin。
 * 行为跟 TauriCodexTransport 一样（同一套测试），第 3 块会把 CodexClient 整个挪进主进程。
 */
export class ElectronCodexTransport implements CodexTransport {
  #codex: DesktopApi["codex"];
  #messages = new Set<(line: string) => void>();
  #closes = new Set<(reason: string) => void>();
  #unsubscribe: (() => void)[] = [];
  #writes = Promise.resolve();
  #stop?: Promise<void>;
  #reason?: string;

  private constructor(codex: DesktopApi["codex"]) {
    this.#codex = codex;
  }

  static async start(codex: DesktopApi["codex"]): Promise<ElectronCodexTransport> {
    const transport = new ElectronCodexTransport(codex);
    // 先订阅再启动，免得漏掉启动后马上到的消息。
    transport.#unsubscribe.push(
      codex.onMessage((line) => {
        for (const listener of transport.#messages) listener(line);
      }),
      codex.onClosed((reason) => transport.#finish(reason)),
    );
    try {
      await codex.start();
      return transport;
    } catch (error) {
      transport.#finish(errorMessage(error));
      throw error;
    }
  }

  send(message: string): void {
    // initialize 后的 initialized 通知必须先于后续请求写入 stdin，所以排队一条条发。
    this.#writes = this.#writes
      .then(async () => {
        if (!this.#reason) await this.#codex.send(message);
      })
      .catch((error: unknown) => {
        if (this.#reason) return;
        this.#finish(errorMessage(error));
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
    this.#stop ??= this.#codex.stop();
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
    for (const unsubscribe of this.#unsubscribe.splice(0)) unsubscribe();
    this.#messages.clear();
    for (const listener of this.#closes) listener(this.#reason);
    this.#closes.clear();
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
