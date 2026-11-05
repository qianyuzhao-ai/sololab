import type { McpView } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { mcpForm, mcpRequest } from "../src/lib/mcp-form.ts";

const existing: McpView = {
  id: "c",
  agentId: "a",
  name: "资料库",
  url: "https://mcp.example.com/",
  transport: "http",
  enabled: true,
  authType: "bearer",
  credentialHint: "…1234",
  status: "ready",
  tools: [],
  error: null,
  version: 1,
  checkedAt: 1,
};
describe("MCP 表单", () => {
  it("编辑不回填 Token，空输入保留旧凭证", () => {
    const f = mcpForm(existing);
    expect(f.token).toBe("");
    const result = mcpRequest(f, existing);
    expect(result.ok && result.body.auth).toBeUndefined();
  });
  it("新连接必须明确选择认证，改地址必须重新给凭证", () => {
    expect(mcpRequest({ ...mcpForm(), name: "n", url: existing.url }).ok).toBe(false);
    expect(mcpRequest({ ...mcpForm(existing), url: "https://new.example.com/" }, existing).ok).toBe(
      false,
    );
    expect(
      mcpRequest(
        { ...mcpForm(existing), authType: "none", url: "https://new.example.com/" },
        existing,
      ).ok,
    ).toBe(true);
  });
  it("请求头 JSON 转为协议格式，坏 JSON 不提交", () => {
    const base = { ...mcpForm(), name: "n", url: existing.url, authType: "headers" as const };
    const result = mcpRequest({ ...base, headers: '{"X-API-Key":"test-secret"}' });
    expect(result.ok && result.body.auth).toEqual({
      type: "headers",
      headers: [{ name: "X-API-Key", value: "test-secret" }],
    });
    for (const headers of ["{", "[]", '{"x":1}'])
      expect(mcpRequest({ ...base, headers }).ok).toBe(false);
  });
});
