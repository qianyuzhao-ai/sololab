import { describe, expect, it } from "vitest";
import {
  CLOSE_UPGRADE_REQUIRED,
  type FrameResult,
  handleClientFrame,
  INITIAL_SESSION,
  type ProtocolPolicy,
  readProtocolPolicy,
  type SessionState,
} from "../src/protocol/session.ts";

const NOW = 1_700_000_000_000;
const policy: ProtocolPolicy = { current: 3, minSupported: 2 };
const ready: SessionState = { phase: "ready", protocol: 3, app: "web", appVersion: "1.0.0" };

function send(state: SessionState, message: unknown, p = policy): FrameResult {
  return handleClientFrame(state, JSON.stringify(message), p, NOW);
}

const hello = (protocol: number) => ({ type: "hello", protocol, app: "ios", appVersion: "2.0.0" });

describe("握手", () => {
  it("版本在支持范围内：握手成功", () => {
    const r = send(INITIAL_SESSION, hello(2));
    expect(r.replies).toEqual([{ type: "hello_ok", protocol: 2, serverTime: NOW }]);
    expect(r.state).toEqual({ phase: "ready", protocol: 2, app: "ios", appVersion: "2.0.0" });
    expect(r.close).toBeUndefined();
  });

  it("版本太老：要求更新，并关闭连接", () => {
    const r = send(INITIAL_SESSION, hello(1));
    expect(r.replies).toEqual([{ type: "upgrade_required", minProtocol: 2 }]);
    expect(r.close?.code).toBe(CLOSE_UPGRADE_REQUIRED);
    expect(r.state).toEqual(INITIAL_SESSION);
  });

  it("客户端比服务端新：按服务端的版本说话", () => {
    const r = send(INITIAL_SESSION, hello(9));
    expect(r.replies).toEqual([{ type: "hello_ok", protocol: 3, serverTime: NOW }]);
  });
});

describe("心跳", () => {
  it("握手后 ping 收到 pong", () => {
    const r = send(ready, { type: "ping", id: "a", sentAt: 5 });
    expect(r.replies).toEqual([{ type: "pong", id: "a", sentAt: 5, serverTime: NOW }]);
  });

  it("握手前 ping 要求先握手", () => {
    const r = send(INITIAL_SESSION, { type: "ping", id: "a", sentAt: 5 });
    expect(r.replies).toMatchObject([{ type: "error", code: "handshake_required" }]);
  });
});

describe("异常输入", () => {
  it("二进制帧：bad_message", () => {
    const r = handleClientFrame(ready, null, policy, NOW);
    expect(r.replies).toMatchObject([{ type: "error", code: "bad_message" }]);
  });

  it("坏 JSON：bad_message，状态不变", () => {
    const r = handleClientFrame(ready, "{oops", policy, NOW);
    expect(r.replies).toMatchObject([{ type: "error", code: "bad_message" }]);
    expect(r.state).toBe(ready);
  });

  it("握手后收到不认识的类型：忽略，不回复", () => {
    expect(send(ready, { type: "future_thing" }).replies).toEqual([]);
  });

  it("握手前收到不认识的类型：要求先握手", () => {
    expect(send(INITIAL_SESSION, { type: "future_thing" }).replies).toMatchObject([
      { type: "error", code: "handshake_required" },
    ]);
  });
});

describe("读取协议策略", () => {
  it("没配：最低版本等于当前版本", () => {
    const p = readProtocolPolicy(undefined);
    expect(p.minSupported).toBe(p.current);
  });

  it("配了合法值", () => {
    expect(readProtocolPolicy("1").minSupported).toBe(1);
  });

  it.each(["0", "abc", "1.5", "999"])("配错了（%s）：直接抛错", (value) => {
    expect(() => readProtocolPolicy(value)).toThrow(/MIN_PROTOCOL_VERSION/);
  });
});
