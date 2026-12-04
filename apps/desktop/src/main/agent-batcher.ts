/**
 * 把 AgentCenter 的事件攒一小会儿再批量推给界面。
 *
 * - `sessionUpdate`（高频流式文本/思考/工具输出）按 16ms（约一帧）合并发送；
 * - 其余事件（权限审批、状态变更、需要登录）立刻 flush，并带上之前攒着的 update，保证顺序不错乱；
 * - `session/load` / `session/prompt` 等 RPC 返回前也应调用 flush()，确保重放的 update 先到达界面。
 */
import type { AgentEvent } from "@sololab/agent-protocol";

export const AGENT_EVENT_BATCH_MS = 16;

export class AgentEventBatcher {
  readonly #send: (events: AgentEvent[]) => void;
  #buffer: AgentEvent[] = [];
  #timer: NodeJS.Timeout | undefined;

  constructor(send: (events: AgentEvent[]) => void) {
    this.#send = send;
  }

  push(event: AgentEvent): void {
    this.#buffer.push(event);
    if (event.kind !== "sessionUpdate") this.flush();
    else this.#timer ??= setTimeout(() => this.flush(), AGENT_EVENT_BATCH_MS);
  }

  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#buffer.length === 0) return;
    const events = this.#buffer;
    this.#buffer = [];
    this.#send(events);
  }

  clear(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#buffer = [];
  }
}
