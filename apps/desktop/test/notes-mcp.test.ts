import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { NotesMcp, withNotesMcp } from "../src/main/notes-mcp.ts";
import { NotesStore } from "../src/main/notes-store.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** 起一个笔记服务，用官方的 MCP 客户端连上去：跟真的 agent 走的是同一条路。 */
async function connect(getStore?: () => NotesStore) {
  const store = new NotesStore(mkdtempSync(join(tmpdir(), "sololab-mcp-")));
  const mcp = new NotesMcp(getStore ?? (() => store));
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
  return { store, client, call, url, mcp };
}

describe("withNotesMcp", () => {
  const launch = {
    bin: "codex",
    args: ["app-server", "--listen", "stdio://"],
    env: { HOME: "/h" },
  };

  it("把笔记服务的地址加进启动参数，紧跟在子命令后面", () => {
    expect(withNotesMcp(launch, "http://127.0.0.1:47821/mcp").args).toEqual([
      "app-server",
      "-c",
      'mcp_servers.sololab_notes.url="http://127.0.0.1:47821/mcp"',
      "--listen",
      "stdio://",
    ]);
  });

  it("让 Codex 连本机时不走代理，原来的环境变量都留着", () => {
    expect(withNotesMcp(launch, "http://127.0.0.1:47821/mcp").env).toEqual({
      HOME: "/h",
      NO_PROXY: "127.0.0.1,localhost,::1",
      no_proxy: "127.0.0.1,localhost,::1",
    });
  });

  it("原来就有 NO_PROXY 的话，在它后面补上本机地址，不重复", () => {
    const withProxy = { ...launch, env: { NO_PROXY: "*.corp, localhost" } };
    expect(withNotesMcp(withProxy, "http://127.0.0.1:47821/mcp").env?.NO_PROXY).toBe(
      "*.corp,localhost,127.0.0.1,::1",
    );
  });

  it("服务没起来就不加，Codex 照常启动", () => {
    expect(withNotesMcp(launch, undefined)).toBe(launch);
  });
});

describe("笔记的 MCP 服务", () => {
  it("连上以后能看到说明和全部工具", async () => {
    const { client } = await connect();
    expect(client.getInstructions()).toContain("<!-- block:ID -->");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "notes_append",
      "notes_create",
      "notes_delete_block",
      "notes_list",
      "notes_move",
      "notes_read",
      "notes_rename",
      "notes_replace_block",
      "notes_search",
    ]);
  });

  it("走一遍：新建、列出、读、追加、按块改、按块删、改名、移动", async () => {
    const { store, call } = await connect();

    const created = (await call("notes_create", { title: "周会", markdown: "# 议题\n\n进度" }))
      .text;
    const id = created.match(/\(id: (.+)\)$/)?.[1] ?? "";
    expect(created).toBe(`已新建：周会 (id: ${id})`);
    expect((await call("notes_list")).text).toBe(`- 周会 (id: ${id})`);

    const read = (await call("notes_read", { id })).text;
    const ids = [...read.matchAll(/<!-- block:(.+?) -->/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);

    await call("notes_append", { id, markdown: "- [ ] 跟进", after_block_id: ids[0] });
    await call("notes_replace_block", { id, block_id: ids[1], markdown: "进度正常" });
    await call("notes_delete_block", { id, block_id: ids[0] });

    const blocks = store.read(id).blocks;
    expect(blocks.map((block) => block.type)).toEqual(["checkListItem", "paragraph"]);

    expect((await call("notes_search", { query: "进度" })).text).toBe(
      `周会 (id: ${id}) — 跟进 进度正常`,
    );
    expect((await call("notes_search", { query: "没有这个词" })).text).toBe("（没搜到）");

    expect((await call("notes_rename", { id, title: "周会 11-14" })).text).toBe("已改名");
    const archive = store.create({ title: "归档" });
    expect((await call("notes_move", { id, parent_id: archive.id })).text).toBe("已移动");
    expect(store.read(id)).toMatchObject({ title: "周会 11-14", parentId: archive.id, blocks });
    expect((await call("notes_move", { id })).text).toBe("已移动");
    expect(store.read(id).parentId).toBeNull();
  });

  it("出错时把原因告诉 agent，不是断开连接", async () => {
    const { call } = await connect();
    const missing = await call("notes_read", { id: "没有这一页" });
    expect(missing).toEqual({ text: "找不到页面：没有这一页", isError: true });
    // 出过错以后还能接着用。
    expect((await call("notes_list")).isError).toBe(false);
  });

  it("笔记中心拿不到时，工具返回原因", async () => {
    const { call } = await connect(() => {
      throw new Error("笔记的数据库打不开");
    });
    expect(await call("notes_list")).toEqual({ text: "笔记的数据库打不开", isError: true });
  });

  it("网页发来的请求（带 Origin）、不是本机的 Host 都拒绝", async () => {
    const { url } = await connect();
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const headers = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };

    const fromPage = await fetch(url, {
      method: "POST",
      body,
      headers: { ...headers, origin: "https://evil.example" },
    });
    expect(fromPage.status).toBe(403);

    const get = await fetch(url);
    expect(get.status).toBe(405);

    const wrongPath = await fetch(url.replace("/mcp", "/other"), { method: "POST", body, headers });
    expect(wrongPath.status).toBe(404);
  });

  it("想要的端口被占了，换一个空的", async () => {
    const first = await connect();
    const port = Number(new URL(first.url).port);
    const second = new NotesMcp(() => first.store);
    const url = await second.start(port);
    cleanups.push(() => second.stop());
    expect(Number(new URL(url).port)).not.toBe(port);
  });

  it("兼容 agy acp 握手前的 server/discover 与 OAuth 探测，不阻断后续工具调用", async () => {
    const { store, url, call } = await connect();
    store.create({ title: "联调笔记" });

    const discover = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", params: {} }),
    });
    expect(discover.status).toBe(200);
    expect(await discover.text()).toContain("-32601");

    const wellKnown = await fetch(url.replace("/mcp", "/.well-known/oauth-protected-resource"));
    expect(wellKnown.status).toBe(404);

    // 探测之后正常 MCP 工具调用不受影响
    expect((await call("notes_list")).text).toContain("联调笔记");
  });
});
