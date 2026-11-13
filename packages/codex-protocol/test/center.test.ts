import { describe, expect, it, vi } from "vitest";
import type { InitializeResponse, ServerRequest } from "../generated/index.ts";
import {
  type CenterEvent,
  type CodexCenterPort,
  deserializeError,
  RemoteCodexClient,
  type RequestOutcome,
  serializeError,
  UNHANDLED_WAIT_MS,
} from "../src/center.ts";
import { CodexDisconnectedError, CodexError, METHOD_NOT_FOUND } from "../src/client.ts";

/** 假的中心：手动推事件，记下回复。 */
function fakePort(onConnect: (emit: (events: CenterEvent[]) => void) => void = () => {}) {
  const listeners = new Set<(events: CenterEvent[]) => void>();
  const emit = (events: CenterEvent[]) => {
    for (const listener of listeners) listener(events);
  };
  const port = {
    connect: vi.fn(async () => {
      onConnect(emit);
      return { userAgent: "codex" } as unknown as InitializeResponse;
    }),
    request: vi.fn<(method: string, params: unknown) => Promise<RequestOutcome>>(),
    respond: vi.fn(async () => {}),
    onEvents: (listener: (events: CenterEvent[]) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } satisfies CodexCenterPort;
  return { port, emit, listeners };
}

const approval = (id: number): ServerRequest =>
  ({
    id,
    method: "item/commandExecution/requestApproval",
    params: { threadId: "t", turnId: "u", itemId: "i" },
  }) as unknown as ServerRequest;

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("错误跨进程", () => {
  it("CodexError 和断开错误拆开再拼回来，类型和 code 不丢", () => {
    const busy = deserializeError(serializeError(new CodexError(-32001, "忙", { retry: true })));
    expect(busy).toBeInstanceOf(CodexError);
    expect((busy as CodexError).code).toBe(-32001);
    expect((busy as CodexError).data).toEqual({ retry: true });
    expect(deserializeError(serializeError(new CodexDisconnectedError("断了")))).toBeInstanceOf(
      CodexDisconnectedError,
    );
    expect(deserializeError(serializeError("怪东西")).message).toBe("怪东西");
  });
});

describe("RemoteCodexClient", () => {
  it("请求转给中心，结果和错误照原样还原", async () => {
    const { port } = fakePort();
    const client = await RemoteCodexClient.connect(port);
    port.request.mockResolvedValueOnce({ ok: true, result: { thread: { id: "t1" } } });
    await expect(client.request("thread/start", {} as never)).resolves.toEqual({
      thread: { id: "t1" },
    });
    expect(port.request).toHaveBeenCalledWith("thread/start", {});
    port.request.mockResolvedValueOnce({
      ok: false,
      error: { kind: "codex", code: -32001, message: "服务端忙" },
    });
    const error = await client.request("thread/start", {} as never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CodexError);
    expect((error as CodexError).code).toBe(-32001);
  });

  it("通知分发给 on 和 onAny", async () => {
    const { port, emit } = fakePort();
    const client = await RemoteCodexClient.connect(port);
    const deltas: unknown[] = [];
    const all: string[] = [];
    client.on("item/agentMessage/delta", (params) => deltas.push(params));
    client.onAny((notification) => all.push(notification.method));
    emit([
      {
        kind: "notification",
        notification: { method: "item/agentMessage/delta", params: { delta: "你" } } as never,
      },
      { kind: "notification", notification: { method: "turn/started", params: {} } as never },
    ]);
    expect(deltas).toEqual([{ delta: "你" }]);
    expect(all).toEqual(["item/agentMessage/delta", "turn/started"]);
  });

  it("审批交给 handler，结果回给中心；同一个请求补发时不重复处理", async () => {
    const { port, emit } = fakePort();
    const client = await RemoteCodexClient.connect(port);
    let decide!: (value: unknown) => void;
    const handler = vi.fn(
      () =>
        new Promise((resolve) => {
          decide = resolve;
        }),
    );
    client.handle("item/commandExecution/requestApproval", handler);
    emit([{ kind: "serverRequest", request: approval(7) }]);
    emit([{ kind: "serverRequest", request: approval(7) }]);
    await tick();
    expect(handler).toHaveBeenCalledTimes(1);
    decide({ decision: "accept" });
    await tick();
    expect(port.respond).toHaveBeenCalledWith(7, { result: { decision: "accept" } });
  });

  it("没人处理的服务端请求，等一会儿再回「方法不存在」", async () => {
    vi.useFakeTimers();
    try {
      const { port, emit } = fakePort();
      await RemoteCodexClient.connect(port);
      emit([{ kind: "serverRequest", request: approval(1) }]);
      await vi.advanceTimersByTimeAsync(UNHANDLED_WAIT_MS - 1);
      expect(port.respond).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(port.respond).toHaveBeenCalledWith(1, {
        error: { code: METHOD_NOT_FOUND, message: expect.stringContaining("没有处理") },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("页面刷新后补发的审批，等审批组件挂上再交给它", async () => {
    // 补发发生在 connect 期间，那时界面还没注册 handler。
    const { port } = fakePort((emit) => emit([{ kind: "serverRequest", request: approval(3) }]));
    const client = await RemoteCodexClient.connect(port);
    await tick();
    expect(port.respond).not.toHaveBeenCalled();
    client.handle("item/commandExecution/requestApproval", () => ({ decision: "decline" }));
    await tick();
    expect(port.respond).toHaveBeenCalledWith(3, { result: { decision: "decline" } });
  });

  it("中心报断开：替身关闭，之后的请求直接报错", async () => {
    const { port, emit, listeners } = fakePort();
    const client = await RemoteCodexClient.connect(port);
    const reasons: string[] = [];
    client.onClose((reason) => reasons.push(reason));
    emit([{ kind: "closed", reason: "Codex 已退出" }]);
    expect(client.closed).toBe(true);
    expect(reasons).toEqual(["Codex 已退出"]);
    expect(listeners.size).toBe(0);
    await expect(client.request("thread/start", {} as never)).rejects.toBeInstanceOf(
      CodexDisconnectedError,
    );
  });
});
