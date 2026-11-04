import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildJsonSchema } from "../scripts/json-schema.ts";

describe("JSON Schema", () => {
  it("仓库里提交的 schema 是最新的（改了协议记得跑 pnpm schema）", () => {
    const committed = readFileSync(
      new URL("../generated/protocol.schema.json", import.meta.url),
      "utf8",
    );
    expect(committed).toBe(buildJsonSchema());
  });

  it("schema 里包含所有消息类型", () => {
    const text = buildJsonSchema();
    for (const type of ["hello", "ping", "hello_ok", "upgrade_required", "pong", "error"]) {
      expect(text).toContain(`"${type}"`);
    }
  });
});

describe("向前兼容", () => {
  it("schema 不禁止多余字段，Swift 端才能容忍新加的字段", () => {
    expect(buildJsonSchema()).not.toContain('"additionalProperties": false');
  });
});
