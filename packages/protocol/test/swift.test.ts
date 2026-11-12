import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSwift, SWIFT_OUT } from "../scripts/swift.ts";
import { PROTOCOL_VERSION } from "../src/version.ts";

describe("生成的 Swift 代码", () => {
  const swift = buildSwift();

  it("iOS 工程里提交的 Swift 是最新的（改了协议记得跑 pnpm schema）", () => {
    expect(readFileSync(SWIFT_OUT, "utf8")).toBe(swift);
  });

  it("带上当前协议版本", () => {
    expect(swift).toContain(`public let protocolVersion = ${PROTOCOL_VERSION}\n`);
  });

  it("导出的名字就是 Swift 类型名，同一个类型只生成一次", () => {
    for (const name of [
      "ChatMessage",
      "TaskView",
      "ServerMessage",
      "ClientMessage",
      "MessagePart",
    ]) {
      const decl = new RegExp(`^public (struct|enum) ${name}:`, "gm");
      expect(swift.match(decl), name).toHaveLength(1);
    }
  });

  it("枚举和联合类型都有兜底，不认识的值不会解码失败", () => {
    expect(swift).toMatch(/public enum ChatErrorCode:[\s\S]*?case unrecognized\(String\)/);
    expect(swift).toMatch(/public enum ServerMessage:[\s\S]*?case unrecognized\(type: String\)/);
  });

  it("联合类型的成员编码时自己写上判别字段", () => {
    expect(swift).toMatch(
      /public struct ToolPart:[\s\S]*?try tag\.encode\("tool", forKey: DiscriminatorKey\("type"\)\)/,
    );
  });

  it("Swift 关键字当字段名时加反引号", () => {
    expect(swift).toContain("public var `protocol`: Int");
  });
});
