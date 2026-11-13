/**
 * 把中心的事件攒一小会儿再一起发给界面。
 *
 * 流式输出时每个 token 都是一条通知，一条一条发，界面每条都要重渲染一次。
 * 这里把通知攒 16ms（大约一帧）再一批发出去。
 * 不是通知的事件（审批请求、断开、就绪）要马上发，并且先把攒着的通知一起带上，保证顺序不乱。
 */
import type { CenterEvent } from "@sololab/codex-protocol";

export const BATCH_MS = 16;

export class EventBatcher {
  readonly #send: (events: CenterEvent[]) => void;
  #buffer: CenterEvent[] = [];
  #timer: NodeJS.Timeout | undefined;

  constructor(send: (events: CenterEvent[]) => void) {
    this.#send = send;
  }

  push(event: CenterEvent): void {
    this.#buffer.push(event);
    if (event.kind !== "notification") this.flush();
    else this.#timer ??= setTimeout(() => this.flush(), BATCH_MS);
  }

  /** 马上把攒着的发出去。请求的结果返回给界面之前也要调一次，免得结果跑到通知前面。 */
  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#buffer.length === 0) return;
    const events = this.#buffer;
    this.#buffer = [];
    this.#send(events);
  }

  /** 丢掉没发的（页面要换了）。 */
  clear(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#buffer = [];
  }
}
