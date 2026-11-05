import { describe, expect, it } from "vitest";
import { openMcp } from "../src/mcp/client.ts";
import { guardedFetch, redact, redactValue } from "../src/mcp/security.ts";
import type { McpTarget } from "../src/mcp/store.ts";

const secret = "test-secret-12345678";
const target: McpTarget = {
  view: {
    id: "00000000-0000-4000-8000-000000000001",
    agentIds: ["a"],
    name: "测试资料库",
    url: "https://mcp.example.com/mcp",
    transport: "http",
    enabled: true,
    authType: "bearer",
    credentialHint: "…5678",
    status: "untested",
    tools: [],
    error: null,
    checkedAt: null,
    version: 1,
  },
  auth: { type: "bearer", token: secret },
};
type Frame = {
  id?: number | string;
  method: string;
  params?: { name?: string; arguments?: Record<string, unknown> };
};
function fixture(
  options: { sse?: boolean; error?: boolean; slow?: boolean; unauthorized?: boolean } = {},
) {
  const requests: { url: string; init: RequestInit; frame?: Frame }[] = [];
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  let closed = false;
  const encoder = new TextEncoder();
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    const frame = typeof init.body === "string" ? (JSON.parse(init.body) as Frame) : undefined;
    requests.push({ url, init, frame });
    if (options.unauthorized) return new Response(`bad ${secret}`, { status: 401 });
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    if (options.sse && (!init.method || init.method === "GET"))
      return new Response(
        new ReadableStream({
          start(c) {
            stream = c;
            init.signal?.addEventListener(
              "abort",
              () => {
                if (!closed) {
                  closed = true;
                  c.close();
                }
              },
              { once: true },
            );
            c.enqueue(encoder.encode("event: endpoint\ndata: /messages\n\n"));
          },
          cancel() {
            closed = true;
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    if (!frame?.id && frame?.id !== 0) return new Response(null, { status: 202 });
    let result: unknown;
    if (frame.method === "initialize")
      result = {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "fixture", version: "1" },
      };
    else if (frame.method === "tools/list")
      result = {
        tools: [
          {
            name: "echo",
            description: `Echo ${secret}`,
            inputSchema: {
              type: "object",
              properties: { text: { type: "string" } },
              required: ["text"],
            },
          },
        ],
      };
    else if (frame.method === "tools/call") {
      if (options.slow)
        return new Promise((_, reject) =>
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }),
        );
      result = {
        content: [{ type: "text", text: `${frame.params?.arguments?.text} ${secret}` }],
        isError: options.error ?? false,
      };
    }
    const response = result
      ? { jsonrpc: "2.0", id: frame.id, result }
      : { jsonrpc: "2.0", id: frame.id, error: { code: -32601, message: "Method not found" } };
    if (options.sse) {
      stream?.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify(response)}\n\n`));
      return new Response(null, { status: 202 });
    }
    return Response.json(response);
  };
  return { fetcher, requests, closed: () => closed };
}
async function execute(
  session: Awaited<ReturnType<typeof openMcp>>,
  text = "hello",
  abortSignal?: AbortSignal,
) {
  const t = Object.values(session.tools)[0];
  if (!t?.execute) throw Error("missing tool");
  return t.execute({ text }, { toolCallId: "call", messages: [], abortSignal, context: {} });
}
describe("MCP 客户端", () => {
  it("短请求头值的脱敏不破坏 JSON 布尔值和数值", () => {
    expect(
      redactValue(
        { enabled: true, secret: "true", count: 1 },
        { type: "headers", headers: [{ name: "x-key", value: "true" }] },
      ),
    ).toEqual({ enabled: true, secret: "[凭证已隐藏]", count: 1 });
  });
  it("配置复查卡住也受调用超时限制", async () => {
    const f = fixture(),
      s = await openMcp(target, {
        fetch: f.fetcher,
        toolTimeout: 20,
        allowed: () => new Promise(() => {}),
      });
    await expect(execute(s)).rejects.toThrow("超时");
    expect(f.requests.some((r) => r.frame?.method === "tools/call")).toBe(false);
    await s.close();
  });
  it("HTTP 发现工具、调用、认证和返回脱敏", async () => {
    const f = fixture(),
      session = await openMcp(target, { fetch: f.fetcher });
    try {
      expect(session.catalog[0]?.description).not.toContain(secret);
      expect(Object.keys(session.tools)[0]).toMatch(/^mcp_[a-f0-9]+_[a-f0-9]+$/);
      expect(Object.keys(session.tools)[0]?.length).toBeLessThanOrEqual(64);
      expect(JSON.stringify(await execute(session))).toContain("凭证已隐藏");
      expect(f.requests.filter((r) => r.frame?.method === "tools/call")).toHaveLength(1);
      expect(
        f.requests.every(
          (r) => new Headers(r.init.headers).get("authorization") === `Bearer ${secret}`,
        ),
      ).toBe(true);
      expect(f.requests.every((r) => r.init.redirect === "manual")).toBe(true);
    } finally {
      await session.close();
    }
  });
  it("SSE 发现和调用也可用，结束时关闭流", async () => {
    const f = fixture({ sse: true }),
      session = await openMcp(
        { ...target, view: { ...target.view, transport: "sse" } },
        { fetch: f.fetcher },
      );
    expect(JSON.stringify(await execute(session))).toContain("hello");
    await session.close();
    expect(f.closed()).toBe(true);
  });
  it("不同连接的同名工具不会互相覆盖", async () => {
    const a = await openMcp(target, { fetch: fixture().fetcher });
    const b = await openMcp(
      { ...target, view: { ...target.view, id: "00000000-0000-4000-8000-000000000002" } },
      { fetch: fixture().fetcher },
    );
    expect(Object.keys(a.tools)[0]).not.toBe(Object.keys(b.tools)[0]);
    await a.close();
    await b.close();
  });
  it("已停用的配置不能再调用；远端错误不自动重试", async () => {
    const f = fixture({ error: true }),
      s = await openMcp(target, { fetch: f.fetcher });
    await expect(execute(s)).rejects.toThrow("远端工具执行失败");
    expect(f.requests.filter((r) => r.frame?.method === "tools/call")).toHaveLength(1);
    await s.close();
    const denied = fixture(),
      disabled = await openMcp(target, { fetch: denied.fetcher, allowed: async () => false });
    await expect(execute(disabled)).rejects.toThrow("已停用");
    expect(denied.requests.some((r) => r.frame?.method === "tools/call")).toBe(false);
    await disabled.close();
  });
  it("认证失败不回显远端错误里的 Token", async () => {
    await expect(
      openMcp(target, { fetch: fixture({ unauthorized: true }).fetcher }),
    ).rejects.toThrow("认证失败");
  });
  it("工具超时和取消都结束等待", async () => {
    const slow = await openMcp(target, { fetch: fixture({ slow: true }).fetcher, toolTimeout: 20 });
    await expect(execute(slow)).rejects.toThrow("超时");
    await slow.close();
    const s = await openMcp(target, { fetch: fixture({ slow: true }).fetcher });
    const controller = new AbortController();
    const pending = execute(s, "hi", controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow("停止");
    await s.close();
  });
  it("跨 origin 请求在发送凭证前拒绝；JSON 转义的凭证也脱敏", async () => {
    const f = fixture();
    const request = guardedFetch(
      target.view.url,
      target.auth,
      new AbortController().signal,
      false,
      f.fetcher,
    );
    await expect(request("https://other.example.com/messages")).rejects.toThrow("同源");
    expect(f.requests).toHaveLength(0);
    expect(
      redact(JSON.stringify({ value: 'a"secret' }), {
        type: "headers",
        headers: [{ name: "x-key", value: 'a"secret' }],
      }),
    ).not.toContain("secret");
  });
  it("Workers 用 manual 读取重定向并拒绝，不转发 Token", async () => {
    let requests = 0;
    const request = guardedFetch(
      target.view.url,
      target.auth,
      new AbortController().signal,
      false,
      async (_url, init) => {
        requests++;
        expect(init?.redirect).toBe("manual");
        return new Response(null, {
          status: 302,
          headers: { location: "https://other.example.com" },
        });
      },
    );
    await expect(request(target.view.url)).rejects.toThrow("不允许重定向");
    expect(requests).toBe(1);
  });
});
