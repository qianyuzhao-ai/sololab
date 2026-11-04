import { describe, expect, it } from "vitest";
import { checkProvider, normalizeBaseUrl } from "../src/providers/check.ts";

const KEY = "test-key-0123456789";

/** 记下请求，返回指定的结果。 */
function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return respond();
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const modelList = () =>
  new Response(JSON.stringify({ data: [{ id: "deepseek-chat" }, { id: "deepseek-reasoner" }] }));

describe("测试连接", () => {
  it("拿到模型列表就算成功，模型去重、排序", async () => {
    const { impl, calls } = fakeFetch(modelList);
    const r = await checkProvider({ kind: "deepseek", apiKey: KEY }, impl);
    expect(r).toEqual({ ok: true, models: ["deepseek-chat", "deepseek-reasoner"] });
    expect(calls[0]?.url).toBe("https://api.deepseek.com/models");
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it("Claude 用 x-api-key 头", async () => {
    const { impl, calls } = fakeFetch(modelList);
    await checkProvider({ kind: "anthropic", apiKey: KEY }, impl);
    expect(calls[0]?.url).toBe("https://api.anthropic.com/v1/models");
    expect(calls[0]?.headers["x-api-key"]).toBe(KEY);
    expect(calls[0]?.headers.authorization).toBeUndefined();
  });

  it("中转站用自己填的地址，末尾斜杠去掉", async () => {
    const { impl, calls } = fakeFetch(modelList);
    await checkProvider(
      { kind: "openai_compatible", baseUrl: "https://relay.example.com/v1/", apiKey: KEY },
      impl,
    );
    expect(calls[0]?.url).toBe("https://relay.example.com/v1/models");
  });

  it("401 / 403 → Key 不对", async () => {
    for (const status of [401, 403]) {
      const { impl } = fakeFetch(() => new Response("{}", { status }));
      const r = await checkProvider({ kind: "openai", apiKey: KEY }, impl);
      expect(r).toMatchObject({ ok: false, error: "unauthorized" });
    }
  });

  it("连不上 → unreachable", async () => {
    const { impl } = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    const r = await checkProvider({ kind: "openai", apiKey: KEY }, impl);
    expect(r).toMatchObject({ ok: false, error: "unreachable" });
  });

  it("通了但不是模型列表 → bad_response", async () => {
    const { impl } = fakeFetch(() => new Response("<html>hi</html>"));
    const r = await checkProvider({ kind: "openai", apiKey: KEY }, impl);
    expect(r).toMatchObject({ ok: false, error: "bad_response" });
  });

  it("中转站地址不是 https，不发请求直接拒绝", async () => {
    const { impl, calls } = fakeFetch(modelList);
    const r = await checkProvider(
      { kind: "openai_compatible", baseUrl: "http://relay.example.com/v1", apiKey: KEY },
      impl,
    );
    expect(r).toMatchObject({ ok: false, error: "bad_base_url" });
    expect(calls).toHaveLength(0);
  });
});

describe("Base URL", () => {
  it("只接受 https，不能带用户名密码", () => {
    expect(normalizeBaseUrl(" https://relay.example.com/v1/ ")).toBe(
      "https://relay.example.com/v1",
    );
    expect(normalizeBaseUrl("http://relay.example.com")).toBeNull();
    expect(normalizeBaseUrl("https://user:pass@relay.example.com")).toBeNull();
    expect(normalizeBaseUrl("not a url")).toBeNull();
  });
});
