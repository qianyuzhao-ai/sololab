import { describe, expect, it } from "vitest";
import { McpAuth, UpdateMcpRequest } from "../src/mcp.ts";

describe("MCP 配置协议", () => {
  it("编辑时可不传凭证；空 Token 不等于保留旧凭证", () => {
    expect(
      UpdateMcpRequest.safeParse({
        name: "资料库",
        url: "https://mcp.example.com",
        transport: "http",
        enabled: true,
      }).success,
    ).toBe(true);
    expect(McpAuth.safeParse({ type: "bearer", token: "" }).success).toBe(false);
    expect(McpAuth.safeParse({ type: "bearer", token: "Bearer abcdefgh" }).success).toBe(false);
  });
  it("接受自定义认证头，拒绝重复、换行和协议头覆盖", () => {
    expect(
      McpAuth.safeParse({
        type: "headers",
        headers: [{ name: "X-API-Key", value: "secret-value" }],
      }).success,
    ).toBe(true);
    for (const headers of [
      [{ name: "Host", value: "evil" }],
      [{ name: "x-key", value: "a\r\nb" }],
      [
        { name: "x-key", value: "a" },
        { name: "X-Key", value: "b" },
      ],
    ])
      expect(McpAuth.safeParse({ type: "headers", headers }).success).toBe(false);
  });
});
