/**
 * fixtures/wire 里的原样消息：TS 端要能解析 server-*.json；
 * future-*.json 只有新消息类型那一份在 TS 端算「不认识的类型」，其余只给 Swift 测容错。
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeServerMessage } from "../src/codec.ts";

const dir = new URL("../../../fixtures/wire/", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

describe("共用样例：服务端消息", () => {
  const serverFiles = files.filter((f) => f.startsWith("server-"));

  it("每种服务端消息都有一个样例", () => {
    const types = new Set(serverFiles.map((f) => JSON.parse(read(f)).type));
    for (const type of [
      "hello_ok",
      "upgrade_required",
      "pong",
      "error",
      "chat.history",
      "chat.message",
      "chat.delta",
      "chat.tool",
      "chat.done",
      "chat.rejected",
      "chat.removed",
      "user.snapshot",
      "user.activity",
      "user.changed",
      "user.task",
      "local.call",
      "local.cancel",
    ]) {
      expect(types, type).toContain(type);
    }
  });

  for (const file of serverFiles) {
    it(`${file} 是合法的协议消息`, () => {
      const result = decodeServerMessage(read(file));
      expect(result.ok, JSON.stringify(result)).toBe(true);
    });
  }

  it("新的消息类型在 TS 端是「不认识」，不是出错", () => {
    expect(decodeServerMessage(read("future-message-type.json"))).toMatchObject({
      ok: false,
      reason: "unknown_type",
      type: "agent.renamed",
    });
  });
});
