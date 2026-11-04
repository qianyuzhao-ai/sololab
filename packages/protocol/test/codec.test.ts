import { describe, expect, it } from "vitest";
import {
  type ClientMessage,
  decodeClientMessage,
  decodeServerMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type ServerMessage,
} from "../src/index.ts";

describe("客户端消息", () => {
  it("能解析合法的握手", () => {
    const hello: ClientMessage = {
      type: "hello",
      protocol: PROTOCOL_VERSION,
      app: "ios",
      appVersion: "1.0.0",
    };
    expect(decodeClientMessage(encodeMessage(hello))).toEqual({ ok: true, message: hello });
  });

  it("不认识的多余字段直接丢掉，不报错（加可选字段不用升版本）", () => {
    const raw = JSON.stringify({ type: "ping", id: "p1", sentAt: 1, futureField: "x" });
    expect(decodeClientMessage(raw)).toEqual({
      ok: true,
      message: { type: "ping", id: "p1", sentAt: 1 },
    });
  });

  it("不认识的消息类型返回 unknown_type", () => {
    expect(decodeClientMessage(JSON.stringify({ type: "teleport" }))).toEqual({
      ok: false,
      reason: "unknown_type",
      type: "teleport",
    });
  });

  it("字段不对返回 invalid", () => {
    const raw = JSON.stringify({ type: "hello", protocol: 0, app: "android", appVersion: "" });
    expect(decodeClientMessage(raw)).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("不是 JSON 返回 invalid", () => {
    expect(decodeClientMessage("{oops")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("没有 type 字段返回 invalid", () => {
    expect(decodeClientMessage(JSON.stringify({ id: "x" }))).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });
});

describe("服务端消息", () => {
  it("能解析每一种消息", () => {
    const messages: ServerMessage[] = [
      { type: "hello_ok", protocol: 1, serverTime: 100 },
      { type: "upgrade_required", minProtocol: 2 },
      { type: "pong", id: "p1", sentAt: 1, serverTime: 2 },
      { type: "error", code: "bad_message", message: "坏了" },
    ];
    for (const m of messages) {
      expect(decodeServerMessage(encodeMessage(m))).toEqual({ ok: true, message: m });
    }
  });

  it("服务端新加的消息类型，旧客户端能识别出来并忽略", () => {
    expect(decodeServerMessage(JSON.stringify({ type: "brand_new_event" }))).toMatchObject({
      ok: false,
      reason: "unknown_type",
    });
  });
});
