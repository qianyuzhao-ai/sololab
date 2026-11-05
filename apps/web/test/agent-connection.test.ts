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
let urls: string[];
let now: number;

function makeConnection(url: string | (() => Promise<string>) = "ws://test/api/agents/a/ws") {
  return new AgentConnection({
    url,
    app: "web",
    appVersion: "0.0.0",
    heartbeatMs: 1000,
    createSocket: (u) => {
      const s = new FakeSocket();
      urls.push(u);
      sockets.push(s);
      return s;
    },
    now: () => now,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  urls = [];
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

describe("现取地址（Mac App 先换票据）", () => {
  it("每次连接都重新取一次地址", async () => {
    let n = 0;
    const c = makeConnection(async () => `ws://test/ws?ticket=t${++n}`);
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(urls).toEqual(["ws://test/ws?ticket=t1"]);
    last().close(1006);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(urls).toEqual(["ws://test/ws?ticket=t1", "ws://test/ws?ticket=t2"]);
  });

  it("取地址失败（比如换票据时断网）按退避时间重试", async () => {
    let fail = true;
    const c = makeConnection(async () => {
      if (fail) throw new Error("断网了");
      return "ws://test/ws?ticket=ok";
    });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(0);
    expect(c.getSnapshot().status.kind).toBe("disconnected");
    fail = false;
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(urls).toEqual(["ws://test/ws?ticket=ok"]);
  });

  it("地址还没回来就 stop，回来了也不再连", async () => {
    let resolve: (u: string) => void = () => {};
    const c = makeConnection(() => new Promise<string>((r) => (resolve = r)));
    c.start();
    c.stop();
    resolve("ws://test/ws?ticket=late");
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(0);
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
