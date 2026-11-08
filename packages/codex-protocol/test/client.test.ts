import { describe, expect, it } from "vitest";
import {
  CodexClient,
  CodexDisconnectedError,
  CodexError,
  type CodexTransport,
} from "../src/client.ts";

/** 假的传输：记下客户端发出去的消息，测试里手动"收到"服务端消息。 */
function fakeTransport() {
  const sent: Record<string, unknown>[] = [];
  const messageListeners = new Set<(message: string) => void>();
  const closeListeners = new Set<(reason: string) => void>();
  let closedByClient = false;
  const transport: CodexTransport = {
    send: (message) => sent.push(JSON.parse(message)),
    onMessage: (listener) => {
      messageListeners.add(listener);
      return () => messageListeners.delete(listener);
    },
    onClose: (listener) => {
      closeListeners.add(listener);
      return () => closeListeners.delete(listener);
    },
    close: () => {
      closedByClient = true;
    },
  };
  return {
    transport,
    sent,
    receive: (message: unknown) => {
      for (const listener of messageListeners) listener(JSON.stringify(message));
    },
    receiveRaw: (raw: string) => {
      for (const listener of messageListeners) listener(raw);
    },
    drop: (reason: string) => {
      for (const listener of closeListeners) listener(reason);
    },
    get closedByClient() {
      return closedByClient;
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("CodexClient", () => {
  it("握手先发 initialize，收到响应后发 initialized，消息里不带 jsonrpc 字段", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    const done = client.initialize({ name: "sololab", title: "SoloLab", version: "0.0.0" });

    expect(fake.sent).toEqual([
      {
        id: 1,
        method: "initialize",
        params: {
          clientInfo: { name: "sololab", title: "SoloLab", version: "0.0.0" },
          capabilities: null,
        },
      },
    ]);
    fake.receive({ id: 1, result: { userAgent: "codex/0.164.0" } });

    await expect(done).resolves.toMatchObject({ userAgent: "codex/0.164.0" });
    expect(fake.sent[1]).toEqual({ method: "initialized" });
  });

  it("按 id 对上响应，乱序也不会串", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    const first = client.request("thread/list", {});
    const second = client.request("model/list", {});

    fake.receive({ id: 2, result: { data: ["model"] } });
    fake.receive({ id: 1, result: { data: ["thread"] } });

    await expect(first).resolves.toEqual({ data: ["thread"] });
    await expect(second).resolves.toEqual({ data: ["model"] });
  });

  it("服务端回 error 时抛 CodexError，带上 code", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    const request = client.request("thread/list", {});
    fake.receive({ id: 1, error: { code: -32001, message: "busy" } });

    const error = await request.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CodexError);
    expect(error).toMatchObject({ code: -32001, message: "busy" });
  });

  it("通知按方法分发，也能订阅全部；取消订阅后不再收到", () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    const deltas: unknown[] = [];
    const all: string[] = [];
    const off = client.on("item/agentMessage/delta", (params) => deltas.push(params));
    client.onAny((notification) => all.push(notification.method));

    fake.receive({ method: "item/agentMessage/delta", params: { delta: "你" } });
    fake.receive({ method: "turn/started", params: {} });
    off();
    fake.receive({ method: "item/agentMessage/delta", params: { delta: "好" } });

    expect(deltas).toEqual([{ delta: "你" }]);
    expect(all).toEqual(["item/agentMessage/delta", "turn/started", "item/agentMessage/delta"]);
  });

  it("服务端的请求交给 handler，返回值原样回给服务端", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    client.handle("item/commandExecution/requestApproval", async (params, id) => {
      expect(params).toMatchObject({ command: "ls" });
      expect(id).toBe(7);
      return { decision: "accept" };
    });

    fake.receive({
      id: 7,
      method: "item/commandExecution/requestApproval",
      params: { command: "ls" },
    });
    await tick();

    expect(fake.sent).toEqual([{ id: 7, result: { decision: "accept" } }]);
  });

  it("服务端已处理审批时，不再发送迟到的决定", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    let complete: (decision: { decision: "cancel" }) => void = () => {};
    client.handle(
      "item/fileChange/requestApproval",
      () =>
        new Promise<{ decision: "cancel" }>((resolve) => {
          complete = resolve;
        }),
    );
    fake.receive({ id: 7, method: "item/fileChange/requestApproval", params: {} });
    fake.receive({
      method: "serverRequest/resolved",
      params: { threadId: "thread", requestId: 7 },
    });
    complete({ decision: "cancel" });
    await tick();
    expect(fake.sent).toEqual([]);
  });

  it("录制通知与审批请求保持收包顺序，不影响审批回复", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    const events: unknown[] = [];
    const offNotification = client.onAny((event) => events.push(event));
    const offRequest = client.onServerRequest((event) => events.push(event));
    client.handle("item/fileChange/requestApproval", () => ({ decision: "decline" }));

    const started = { method: "turn/started", params: { threadId: "fixture" } };
    const approval = { id: "approval", method: "item/fileChange/requestApproval", params: {} };
    const resolved = { method: "serverRequest/resolved", params: { requestId: "approval" } };
    fake.receive(started);
    fake.receive(approval);
    await tick();
    fake.receive(resolved);
    offNotification();
    offRequest();
    fake.receive(started);
    fake.receive(approval);

    expect(events).toEqual([started, approval, resolved]);
    expect(fake.sent[0]).toEqual({ id: "approval", result: { decision: "decline" } });
  });

  it("handler 抛错就回 error；没注册的方法回「方法不存在」，不让服务端干等", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    client.handle("item/fileChange/requestApproval", () => {
      throw new Error("界面已关闭");
    });

    fake.receive({ id: "a", method: "item/fileChange/requestApproval", params: {} });
    fake.receive({ id: "b", method: "item/tool/requestUserInput", params: {} });
    await tick();

    expect(fake.sent).toEqual([
      { id: "a", error: { code: -32603, message: "界面已关闭" } },
      { id: "b", error: { code: -32601, message: "没有处理 item/tool/requestUserInput" } },
    ]);
  });

  it("连接断了，没回的请求都失败，之后的请求直接拒绝", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    const pending = client.request("thread/list", {});
    fake.drop("codex 已退出（退出码 1）");

    await expect(pending).rejects.toBeInstanceOf(CodexDisconnectedError);
    await expect(client.request("thread/list", {})).rejects.toThrow("codex 已退出");
    expect(client.closed).toBe(true);
  });

  it("超时的请求会失败，晚到的响应被丢掉", async () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport, { timeoutMs: 5 });
    const request = client.request("thread/list", {});

    await expect(request).rejects.toThrow("thread/list 超过 5ms 没有响应");
    expect(() => fake.receive({ id: 1, result: {} })).not.toThrow();
  });

  it("解析不了的消息交给 onProtocolError，不影响后面的消息", async () => {
    const fake = fakeTransport();
    const errors: string[] = [];
    const client = new CodexClient(fake.transport, {
      onProtocolError: (_error, raw) => errors.push(raw),
    });
    const request = client.request("thread/list", {});

    fake.receiveRaw("not json");
    fake.receiveRaw("[1,2]");
    fake.receive({ id: 1, result: { ok: true } });

    await expect(request).resolves.toEqual({ ok: true });
    expect(errors).toEqual(["not json", "[1,2]"]);
  });

  it("close 会关掉传输", () => {
    const fake = fakeTransport();
    const client = new CodexClient(fake.transport);
    client.close();
    expect(fake.closedByClient).toBe(true);
    expect(client.closed).toBe(true);
  });
});
