import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { CanvasMcp } from "../src/main/canvas-mcp.ts";
import { CanvasStore } from "../src/main/canvas-store.ts";
import type { CanvasEvent } from "../src/shared/canvas.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function connect() {
  const store = new CanvasStore(mkdtempSync(join(tmpdir(), "sololab-canvas-mcp-")));
  const events: CanvasEvent[] = [];
  const off = store.subscribe((event) => events.push(event));
  const mcp = new CanvasMcp(() => store);
  const url = await mcp.start(0);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  cleanups.push(async () => {
    off();
    await client.close();
    await mcp.stop();
    store.close();
  });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { type: string; text: string }[];
    return { text: content.map((part) => part.text).join("\n"), isError: result.isError === true };
  };
  return { store, client, call, url, events };
}

describe("画布的 MCP 服务", () => {
  it("暴露完整工具集，支持创建、标签图形与连线绑定、局部更新和删除", async () => {
    const { store, client, call, events } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "canvas_add_elements",
      "canvas_create",
      "canvas_delete_elements",
      "canvas_list",
      "canvas_read",
      "canvas_rename",
      "canvas_set_elements",
      "canvas_update_elements",
    ]);

    const created = await call("canvas_create", {
      title: "调用链",
      elements: [
        { id: "n1", type: "rectangle", x: 0, y: 0, width: 160, height: 70, label: "Web" },
        { id: "n2", type: "rectangle", x: 300, y: 0, width: 160, height: 70, label: "MCP" },
        { id: "e1", type: "arrow", fromId: "n1", toId: "n2", label: "HTTP" },
      ],
    });
    expect(created.isError).toBe(false);
    const id = created.text.match(/id: ([^，)]+)/)?.[1] ?? "";
    expect(id).not.toBe("");

    const doc = store.read(id);
    expect(doc).not.toBeNull();
    // 2 个矩形 + 2 个绑定文字 + 1 个箭头 + 1 个箭头文字 = 6 个元素
    expect(doc?.elements).toHaveLength(6);
    const arrow = doc?.elements.find((el) => el.id === "e1");
    expect(arrow?.startBinding).toMatchObject({ elementId: "n1" });
    expect(arrow?.endBinding).toMatchObject({ elementId: "n2" });

    const updated = await call("canvas_update_elements", {
      id,
      updates: [{ id: "n1", label: "Electron UI" }],
    });
    expect(updated.isError).toBe(false);
    const boundText = store.read(id)?.elements.find((el) => el.containerId === "n1");
    expect(boundText?.text).toBe("Electron UI");

    const deleted = await call("canvas_delete_elements", {
      id,
      element_ids: ["n1"],
    });
    expect(deleted.isError).toBe(false);
    // n1 及其绑定文字均被级联删除
    expect(store.read(id)?.elements.some((el) => el.id === "n1")).toBe(false);
    expect(store.read(id)?.elements.some((el) => el.containerId === "n1")).toBe(false);

    expect(events.some((event) => event.kind === "changed" && event.source === "mcp")).toBe(true);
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
