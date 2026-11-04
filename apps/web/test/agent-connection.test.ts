import { encodeMessage, type ServerMessage } from "@sololab/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentConnection, retryDelay, type SocketLike } from "../src/lib/agent-connection.ts";

/** 假的 WebSocket：记录发出去的消息，由测试手动触发 open / message / close。 */
class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  onopen: SocketLike["onopen"] = null;
  onmessage: SocketLike["onmessage"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;

  send(data: string) {
    this.sent.push(data);
  }
  close(code = 1000, reason = "") {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
  // ---- 测试用 ----
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(message: ServerMessage | string) {
    this.onmessage?.({ data: typeof message === "string" ? message : encodeMessage(message) });
  }
  sentTypes() {
    return this.sent.map((s) => JSON.parse(s).type as string);
  }
}

let sockets: FakeSocket[];
let now: number;

function makeConnection() {
  return new AgentConnection({
    url: "ws://test/api/agents/a/ws",
    app: "web",
    appVersion: "0.0.0",
    heartbeatMs: 1000,
    createSocket: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    now: () => now,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  now = 1_000_000;
});
afterEach(() => vi.useRealTimers());

const last = () => sockets[sockets.length - 1] as FakeSocket;

describe("握手", () => {
  it("连上后先发 hello", () => {
    const c = makeConnection();
    c.start();
    expect(c.getSnapshot().status.kind).toBe("connecting");
    last().open();
    expect(c.getSnapshot().status.kind).toBe("handshaking");
    expect(last().sentTypes()).toEqual(["hello"]);
  });

  it("收到 hello_ok 后进入 ready，并立刻发一次 ping", () => {
    const c = makeConnection();
    c.start();
    last().open();
    last().receive({ type: "hello_ok", protocol: 1, serverTime: now });
    expect(c.getSnapshot().status).toEqual({ kind: "ready", protocol: 1, rttMs: null });
    expect(last().sentTypes()).toEqual(["hello", "ping"]);
  });
});

describe("心跳", () => {
  it("收到 pong 后算出往返延迟", () => {
    const c = makeConnection();
    c.start();
    last().open();
    last().receive({ type: "hello_ok", protocol: 1, serverTime: now });
    const sentAt = JSON.parse(last().sent[1] as string).sentAt as number;
    now += 42;
    last().receive({ type: "pong", id: "p1", sentAt, serverTime: now });
    expect(c.getSnapshot().status).toMatchObject({ kind: "ready", rttMs: 42 });
  });

  it("按间隔持续发 ping", () => {
    const c = makeConnection();
    c.start();
    last().open();
    last().receive({ type: "hello_ok", protocol: 1, serverTime: now });
    for (let i = 0; i < 2; i++) {
      now += 1000;
      last().receive({ type: "pong", id: "x", sentAt: now, serverTime: now });
      vi.advanceTimersByTime(1000);
    }
    expect(
      last()
        .sentTypes()
        .filter((t) => t === "ping"),
    ).toHaveLength(3);
  });

  it("太久没收到 pong 就主动断开，然后重连", () => {
    const c = makeConnection();
    c.start();
    last().open();
    last().receive({ type: "hello_ok", protocol: 1, serverTime: now });
    now += 3000; // 超过 2.5 个心跳周期
    vi.advanceTimersByTime(1000);
    expect(c.getSnapshot().status.kind).toBe("disconnected");
  });
});

describe("断线重连", () => {
  it("断开后按退避时间重连", () => {
    const c = makeConnection();
    c.start();
    last().open();
    last().close(1006);
    expect(c.getSnapshot().status).toEqual({ kind: "disconnected", retryInMs: 1000 });
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    expect(c.getSnapshot().status).toEqual({ kind: "connecting", attempt: 2 });
  });

  it("退避时间 1s、2s、4s……最多 30s", () => {
    expect([1, 2, 3, 4, 10].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 30000]);
  });

  it("握手成功后重置退避计数", () => {
    const c = makeConnection();
    c.start();
    last().close(1006);
    vi.advanceTimersByTime(1000);
    last().open();
    last().receive({ type: "hello_ok", protocol: 1, serverTime: now });
    last().close(1006);
    expect(c.getSnapshot().status).toEqual({ kind: "disconnected", retryInMs: 1000 });
  });

  it("收到 upgrade_required 后不再重连", () => {
    const c = makeConnection();
    c.start();
    last().open();
    last().receive({ type: "upgrade_required", minProtocol: 2 });
    last().close(4426);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(c.getSnapshot().status).toEqual({ kind: "upgrade_required", minProtocol: 2 });
  });

  it("主动 stop 后不再重连", () => {
    const c = makeConnection();
    c.start();
    last().open();
    c.stop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(c.getSnapshot().status.kind).toBe("idle");
  });
});

describe("容错", () => {
  it("不认识的消息类型直接忽略，状态不变", () => {
    const c = makeConnection();
    c.start();
    last().open();
    last().receive({ type: "hello_ok", protocol: 1, serverTime: now });
    const before = c.getSnapshot().status;
    last().receive(JSON.stringify({ type: "from_the_future" }));
    expect(c.getSnapshot().status).toBe(before);
  });
});
