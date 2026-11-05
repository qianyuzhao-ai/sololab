import { describe, expect, it } from "vitest";
import { normalizeMcpUrl } from "../src/mcp/url.ts";

describe("MCP 地址", () => {
  it("接受 HTTPS 域名及非凭证查询参数", () =>
    expect(normalizeMcpUrl(" https://MCP.example.com/mcp?tenant=demo ")).toBe(
      "https://mcp.example.com/mcp?tenant=demo",
    ));
  it("拒绝非 HTTPS、地址中的凭证、本机、IP 和常见内网域", () => {
    for (const url of [
      "http://mcp.example.com",
      "https://u:p@mcp.example.com",
      "https://mcp.example.com?api_key=secret",
      "https://localhost",
      "https://127.1",
      "https://2130706433",
      "https://[::ffff:127.0.0.1]",
      "https://169.254.169.254",
      "https://metadata.google.internal",
      "https://router.local",
    ])
      expect(() => normalizeMcpUrl(url)).toThrow();
  });
  it("开发环境只额外允许明确的 loopback 地址", () => {
    expect(normalizeMcpUrl("http://127.0.0.1:8899/mcp", true)).toContain(":8899/mcp");
    expect(() => normalizeMcpUrl("http://192.168.1.1/mcp", true)).toThrow();
  });
});
