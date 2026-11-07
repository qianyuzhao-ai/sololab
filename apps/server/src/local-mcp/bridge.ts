import type { LocalCall, LocalResult } from "@sololab/protocol";

export type LocalReply = { ok: true; result: unknown } | { ok: false; error: string };
type Send = (message: LocalCall | { type: "local.cancel"; callId: string }) => void;
type Pending = {
  connectionId: string;
  awaitingConfirmation: boolean;
  timer: ReturnType<typeof setTimeout>;
  finish: (result: LocalReply) => void;
  send: Send;
};
export const LOCAL_OFFLINE = "运行这个工具的 Mac 不在线";

export class LocalBridge {
  private pending = new Map<string, Pending>();

  private readonly executionMs: number;
  private readonly confirmationMs: number;

  constructor(executionMs = 60_000, confirmationMs = 300_000) {
    this.executionMs = executionMs;
    this.confirmationMs = confirmationMs;
  }

  call(connectionId: string, send: Send, message: LocalCall): Promise<LocalReply> {
    if (this.pending.size >= 32 || this.pending.has(message.callId)) {
      return Promise.resolve({ ok: false, error: "本机 MCP 调用过多，请稍后重试" });
    }
    return new Promise((resolve) => {
      const { callId } = message;
      this.pending.set(callId, {
        connectionId,
        send,
        awaitingConfirmation: message.confirm,
        finish: resolve,
        timer: this.timer(callId, message.confirm),
      });
      try {
        send(message);
      } catch {
        this.end(callId, { ok: false, error: LOCAL_OFFLINE });
      }
    });
  }

  confirm(connectionId: string, callId: string, accepted: boolean): void {
    const pending = this.pending.get(callId);
    if (pending?.connectionId !== connectionId || !pending.awaitingConfirmation) return;
    if (!accepted) {
      this.end(callId, { ok: false, error: "用户拒绝了这次调用" });
      return;
    }
    clearTimeout(pending.timer);
    pending.awaitingConfirmation = false;
    pending.timer = this.timer(callId, false);
  }

  result(connectionId: string, message: LocalResult): void {
    const pending = this.pending.get(message.callId);
    if (pending?.connectionId !== connectionId || (pending.awaitingConfirmation && !message.error))
      return;
    this.end(
      message.callId,
      message.error
        ? { ok: false, error: message.error }
        : { ok: true, result: message.result ?? null },
    );
  }

  disconnect(connectionId: string): void {
    for (const [id, call] of this.pending) {
      if (call.connectionId === connectionId) this.end(id, { ok: false, error: LOCAL_OFFLINE });
    }
  }

  cancel(callId: string, error = "本机 MCP 调用已取消"): void {
    const pending = this.pending.get(callId);
    if (!pending) return;
    try {
      pending.send({ type: "local.cancel", callId });
    } catch {
      /* 已断开 */
    }
    this.end(callId, { ok: false, error });
  }

  private timer(callId: string, confirm: boolean) {
    return setTimeout(
      () => this.cancel(callId, confirm ? "等待 Mac 确认超时" : "本机 MCP 调用超时"),
      confirm ? this.confirmationMs : this.executionMs,
    );
  }

  private end(callId: string, result: LocalReply): void {
    const pending = this.pending.get(callId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(callId);
    pending.finish(result);
  }
}
