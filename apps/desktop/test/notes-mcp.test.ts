import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { NotesCenter } from "../src/main/notes-center.ts";
import { NotesMcp, withNotesMcp } from "../src/main/notes-mcp.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** 起一个笔记服务，用官方的 MCP 客户端连上去：跟真的 agent 走的是同一条路。 */
async function connect(getCenter?: () => Promise<NotesCenter>) {
  const center = new NotesCenter(mkdtempSync(join(tmpdir(), "sololab-mcp-")));
  const mcp = new NotesMcp(getCenter ?? (async () => center));
  const url = await mcp.start(0);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  cleanups.push(async () => {
    await client.close();
    await mcp.stop();
  });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { type: string; text: string }[];
    return { text: content.map((part) => part.text).join("\n"), isError: result.isError === true };
  };
  return { center, client, call, url, mcp };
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
    const { center, call } = await connect();

    expect(
      (
        await call("notes_create", {
          title: "周会",
          folder: "00-Inbox",
          markdown: "# 议题\n\n进度",
        })
      ).text,
    ).toBe("已新建：00-Inbox/周会");
    expect((await call("notes_list")).text).toBe("00-Inbox/\n00-Inbox/周会");

    const read = (await call("notes_read", { path: "00-Inbox/周会" })).text;
    const ids = [...read.matchAll(/<!-- block:(.+?) -->/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);

    await call("notes_append", {
      path: "00-Inbox/周会",
      markdown: "- [ ] 跟进",
      after_block_id: ids[0],
    });
    await call("notes_replace_block", {
      path: "00-Inbox/周会",
      block_id: ids[1],
      markdown: "进度正常",
    });
    await call("notes_delete_block", { path: "00-Inbox/周会", block_id: ids[0] });

    const blocks = (await center.read("00-Inbox/周会")).blocks;
    expect(blocks.map((block) => block.type)).toEqual(["checkListItem", "paragraph"]);

    expect((await call("notes_search", { query: "进度" })).text).toBe(
      "00-Inbox/周会 — 跟进 进度正常",
    );
    expect((await call("notes_search", { query: "没有这个词" })).text).toBe("（没搜到）");

    expect((await call("notes_rename", { path: "00-Inbox/周会", title: "周会 11-14" })).text).toBe(
      "新路径：00-Inbox/周会 11-14",
    );
    expect((await call("notes_move", { path: "00-Inbox/周会 11-14", folder: "归档" })).text).toBe(
      "新路径：归档/周会 11-14",
    );
    expect((await center.read("归档/周会 11-14")).blocks).toEqual(blocks);
  });

  it("出错时把原因告诉 agent，不是断开连接", async () => {
    const { call } = await connect();
    const missing = await call("notes_read", { path: "没有这篇" });
    expect(missing).toEqual({ text: "找不到笔记：没有这篇", isError: true });
    const outside = await call("notes_read", { path: "../外面" });
    expect(outside.isError).toBe(true);
    // 出过错以后还能接着用。
    expect((await call("notes_list")).isError).toBe(false);
  });

  it("没选笔记库时，工具返回原因", async () => {
    const { call } = await connect(async () => {
      throw new Error("还没有选笔记库文件夹");
    });
    expect(await call("notes_list")).toEqual({ text: "还没有选笔记库文件夹", isError: true });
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
    const second = new NotesMcp(async () => first.center);
    const url = await second.start(port);
    cleanups.push(() => second.stop());
    expect(Number(new URL(url).port)).not.toBe(port);
  });
});
