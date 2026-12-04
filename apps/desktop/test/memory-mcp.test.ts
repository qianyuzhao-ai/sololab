import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryMcp } from "../src/main/memory-mcp.ts";
import { MemoryStore } from "../src/main/memory-store.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function connect() {
  const store = new MemoryStore(mkdtempSync(join(tmpdir(), "sololab-memory-mcp-")));
  store.create({ content: "回答简短直接，代码注释用中文", pinned: true });
  const mcp = new MemoryMcp(() => store);
  const url = await mcp.start(0);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  cleanups.push(async () => {
    await client.close();
    await mcp.stop();
    store.close();
  });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { type: string; text: string }[];
    return { text: content.map((part) => part.text).join("\n"), isError: result.isError === true };
  };
  return { store, client, call, url };
}

describe("记忆的 MCP 服务", () => {
  it("连上后能看到常驻记忆说明和 remember / recall / forget 工具", async () => {
    const { client } = await connect();
    expect(client.getInstructions()).toContain("回答简短直接，代码注释用中文");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["forget", "recall", "remember"]);
  });

  it("支持 remember 新增/更新、recall 检索、forget 删除以及暂停开关", async () => {
    const { store, call } = await connect();

    const created = await call("remember", {
      content: "测试框架默认用 Vitest",
      pinned: false,
    });
    expect(created.isError).toBe(false);
    const id = created.text.match(/id: ([^，)]+)/)?.[1] ?? "";
    expect(id).not.toBe("");

    const recalled = await call("recall", { query: "Vitest" });
    expect(recalled.text).toContain(`[id: ${id}] [按需] 测试框架默认用 Vitest`);

    const updated = await call("remember", {
      id,
      content: "单测优先用 Vitest",
      pinned: true,
    });
    expect(updated.text).toContain("已更新记忆");
    expect((await call("recall", { query: "Vitest" })).text).toContain("[常驻] 单测优先用 Vitest");

    const forgotten = await call("forget", { id });
    expect(forgotten.text).toBe(`已删除记忆 (id: ${id})`);
    expect((await call("recall", { query: "Vitest" })).text).toBe("（没有找到匹配的个人记忆）");

    store.saveSettings({ enabled: false });
    expect((await call("remember", { content: "不应写入" })).text).toContain("已暂停");
    expect((await call("recall", {})).text).toContain("已暂停");
  });

  it("拒绝带 Origin 头或非本机 Host 的请求", async () => {
    const { url } = await connect();
    const withOrigin = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://example.com" },
      body: "{}",
    });
    expect(withOrigin.status).toBe(403);

    const wrongHostStatus = await new Promise<number>((resolve, reject) => {
      const target = new URL(url);
      const req = httpRequest(
        {
          hostname: target.hostname,
          port: target.port,
          path: target.pathname,
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "evil.example:80",
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(wrongHostStatus).toBe(403);
  });
});
