import { type ChatMessage, encodeMessage, type ServerMessage } from "@sololab/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentConnection, type SocketLike } from "../src/lib/agent-connection.ts";
import { applyChatEvent, EMPTY_CHAT } from "../src/lib/chat-state.ts";
import { watchTaskHistory } from "../src/lib/task-history.ts";

afterEach(() => vi.useRealTimers());

function setup() {
  vi.useFakeTimers();
  const sent: unknown[] = [];
  const socket: SocketLike = {
    readyState: 1,
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => sent.push(JSON.parse(data)),
    close: () => socket.onclose?.({ code: 1000, reason: "" }),
  };
  const connection = new AgentConnection({
    url: "ws://test",
    app: "web",
    appVersion: "test",
    createSocket: () => socket,
  });
  const receive = (message: ServerMessage) => socket.onmessage?.({ data: encodeMessage(message) });
  const ready = () => {
    socket.onopen?.({});
    receive({ type: "hello_ok", protocol: 3, serverTime: 0 });
  };
  connection.start();
  return { connection, sent, receive, ready, socket };
}

const message = (seq: number): ChatMessage => ({
  id: `m${seq}`,
  seq,
  sessionId: "task-1",
  role: "assistant",
  status: "done",
  parts: [{ type: "text", text: "结果" }],
  error: null,
  model: "test",
  createdAt: 0,
});

describe("任务历史订阅", () => {
  it("逐页补齐，忽略别的会话；普通同步不误报任务完成", () => {
    const { connection, sent, receive, ready } = setup();
    let state = EMPTY_CHAT;
    const status = vi.fn();
    const stop = watchTaskHistory(
      connection,
      "task-1",
      (e) => {
        state = applyChatEvent(state, e);
      },
      status,
    );
    ready();
    expect(sent).toContainEqual({ type: "chat.sync", sessionId: "task-1", afterSeq: 0 });
    receive({ type: "chat.history", messages: [] });
    receive({ type: "chat.history", sessionId: "other", messages: [] });
    expect(status).not.toHaveBeenCalledWith(true);
    receive({
      type: "chat.history",
      sessionId: "task-1",
      messages: [message(1), message(3)],
      hasMore: true,
    });
    expect(sent.at(-1)).toEqual({ type: "chat.sync", sessionId: "task-1", afterSeq: 3 });
    receive({ type: "chat.history", sessionId: "task-1", messages: [message(7)], hasMore: false });
    expect(state.messages.map((m) => m.seq)).toEqual([1, 3, 7]);
    expect(status).toHaveBeenLastCalledWith(true);
    stop();
    connection.stop();
  });

  it("中途断线从头补；卸载后迟到的响应不会修改状态", () => {
    const { connection, sent, receive, ready, socket } = setup();
    ready();
    const history = vi.fn();
    const stop = watchTaskHistory(connection, "task-1", history, vi.fn());
    receive({ type: "chat.history", sessionId: "task-1", messages: [message(3)], hasMore: true });
    socket.close();
    vi.advanceTimersByTime(1000);
    ready();
    expect(sent.at(-1)).toEqual({ type: "chat.sync", sessionId: "task-1", afterSeq: 0 });
    stop();
    history.mockClear();
    receive({ type: "chat.history", sessionId: "task-1", messages: [message(7)] });
    expect(history).not.toHaveBeenCalled();
    connection.stop();
  });

  it("任务读取失败显式报错，空会话可以正常结束", () => {
    const { connection, receive, ready } = setup();
    const status = vi.fn();
    const stop = watchTaskHistory(connection, "task-1", vi.fn(), status);
    ready();
    receive({
      type: "chat.history",
      sessionId: "task-1",
      messages: [],
      error: { code: "internal", detail: "找不到任务" },
    });
    expect(status).toHaveBeenLastCalledWith(false, "找不到任务");
    receive({ type: "chat.history", sessionId: "task-1", messages: [], hasMore: false });
    expect(status).toHaveBeenLastCalledWith(true);
    stop();
    connection.stop();
  });
});
