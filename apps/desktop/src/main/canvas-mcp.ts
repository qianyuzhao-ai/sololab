/**
 * Excalidraw 画布的本机 HTTP MCP 服务：让 ACP Agent 直接读写、绘制和修改 SoloLab 内置画布。
 *
 * - 只听本机 `127.0.0.1`，拒绝带 Origin 头或非本机 Host 的请求；
 * - 每个请求独立建一份无状态 McpServer；
 * - 写入时标记 `source: "mcp"`，触发界面实时刷新。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { CanvasElement } from "../shared/canvas.ts";
import {
  applyCanvasElementUpdates,
  deleteCanvasElements,
  normalizeCanvasElements,
} from "./canvas-elements.ts";
import type { CanvasStore } from "./canvas-store.ts";

/** 这个服务挂载给 ACP Agent 时的名字。 */
export const CANVAS_MCP_NAME = "sololab_canvas";

const MCP_PATH = "/mcp";
const MAX_BODY_BYTES = 8 * 1024 * 1024;

const PREFIX = "SoloLab 画布（SoloLab canvas / Excalidraw，用户本机的 Excalidraw 画布）：";

const INSTRUCTIONS = `这是用户在 SoloLab 里的内置 Excalidraw 画布。每个画布有唯一 id（来自 canvas_list 或 canvas_create）。

绘图建议：
- 图形类型支持 rectangle、ellipse、diamond、text、arrow、line、freedraw、frame。
- 给 rectangle / ellipse / diamond 传 label（字符串）会自动生成居中绑定的文字，无需单独画 text。
- 画连线（arrow）时可以传 fromId 和 toId（目标图形的 id），以及可选的 label，会自动计算起终点边缘坐标并绑定图形。
- 画流程图、架构图时建议给元素显式指定清晰的 id（如 "node-api"、"node-db"），方便后续连线或局部修改。
- 坐标单位是像素，常用卡片宽高约 160x70 ~ 220x90，间距保持 60 ~ 100px 更易读。`;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

async function result(run: () => Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: await run() }] };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text }], isError: true };
  }
}

const elementSchema = z.record(z.string(), z.unknown());

function buildServer(getStore: () => CanvasStore): McpServer {
  const server = new McpServer(
    { name: "sololab-canvas", title: "SoloLab 画布", version: "1" },
    { instructions: INSTRUCTIONS },
  );

  const readOnlyAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  const createAnnotations = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  };
  const idempotentWriteAnnotations = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  const destructiveIdempotentAnnotations = {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  };

  server.registerTool(
    "canvas_list",
    {
      title: "列出画布",
      description: `${PREFIX}列出所有 Excalidraw 画布（id、标题、元素数量、更新时间）。`,
      annotations: readOnlyAnnotations,
    },
    () =>
      result(async () => {
        const items = getStore().list();
        if (items.length === 0) return "（暂无画布）";
        return items
          .map(
            (item) =>
              `- ${item.title} (id: ${item.id}，${item.elementCount} 个元素，更新于 ${item.updatedAt})`,
          )
          .join("\n");
      }),
  );

  server.registerTool(
    "canvas_read",
    {
      title: "读取画布",
      description: `${PREFIX}按 id 读取画布的完整元素与背景色 JSON。`,
      inputSchema: {
        id: z.string().describe("画布 id，来自 canvas_list 或 canvas_create"),
      },
      annotations: readOnlyAnnotations,
    },
    (args) =>
      result(async () => {
        const doc = getStore().read(args.id.trim());
        if (!doc) throw new Error(`找不到画布：${args.id}`);
        return JSON.stringify(
          {
            id: doc.id,
            title: doc.title,
            elementCount: doc.elementCount,
            appState: doc.appState,
            elements: doc.elements,
          },
          null,
          2,
        );
      }),
  );

  server.registerTool(
    "canvas_create",
    {
      title: "新建画布",
      description: `${PREFIX}新建一张 Excalidraw 画布，可选初始元素列表，返回画布 id。`,
      inputSchema: {
        title: z.string().describe("画布标题"),
        elements: z.array(elementSchema).optional().describe("可选的初始 Excalidraw 元素数组"),
        background_color: z.string().optional().describe("可选的背景色（例如 #ffffff）"),
      },
      annotations: createAnnotations,
    },
    (args) =>
      result(async () => {
        const normalized = args.elements
          ? normalizeCanvasElements(args.elements as CanvasElement[])
          : [];
        const appState = args.background_color
          ? { viewBackgroundColor: args.background_color }
          : undefined;
        const created = getStore().create(
          {
            title: args.title,
            elements: normalized,
            appState,
          },
          "mcp",
        );
        return `已新建画布：${created.title} (id: ${created.id}，${created.elementCount} 个元素)`;
      }),
  );

  server.registerTool(
    "canvas_set_elements",
    {
      title: "覆盖画布元素",
      description: `${PREFIX}用新元素数组替换整张画布的内容。`,
      inputSchema: {
        id: z.string().describe("画布 id"),
        elements: z.array(elementSchema).describe("完整的 Excalidraw 元素数组"),
        background_color: z.string().optional().describe("可选的背景色"),
      },
      annotations: destructiveIdempotentAnnotations,
    },
    (args) =>
      result(async () => {
        const store = getStore();
        const existing = store.read(args.id.trim());
        if (!existing) throw new Error(`找不到画布：${args.id}`);
        const normalized = normalizeCanvasElements(args.elements as CanvasElement[]);
        const nextAppState = args.background_color
          ? { ...existing.appState, viewBackgroundColor: args.background_color }
          : existing.appState;
        const saved = store.save(
          existing.id,
          { elements: normalized, appState: nextAppState },
          "mcp",
        );
        return `已更新画布「${saved.title}」（共 ${saved.elementCount} 个元素）`;
      }),
  );

  server.registerTool(
    "canvas_add_elements",
    {
      title: "追加画布元素",
      description: `${PREFIX}向画布追加元素，保留已有图形；支持在 arrow 中通过 fromId/toId 引用已有或同批元素。`,
      inputSchema: {
        id: z.string().describe("画布 id"),
        elements: z.array(elementSchema).describe("要追加的元素数组"),
      },
      annotations: createAnnotations,
    },
    (args) =>
      result(async () => {
        const store = getStore();
        const existing = store.read(args.id.trim());
        if (!existing) throw new Error(`找不到画布：${args.id}`);
        const base = existing.elements.map((el) => ({ ...el }));
        const added = normalizeCanvasElements(args.elements as CanvasElement[], base);
        const saved = store.save(existing.id, { elements: [...base, ...added] }, "mcp");
        return `已向画布「${saved.title}」追加 ${added.length} 个元素（当前共 ${saved.elementCount} 个元素）`;
      }),
  );

  server.registerTool(
    "canvas_update_elements",
    {
      title: "局部修改元素",
      description: `${PREFIX}按元素 id 局部修改属性（坐标、宽高、颜色、label 等），未指定的字段保持不变。`,
      inputSchema: {
        id: z.string().describe("画布 id"),
        updates: z.array(elementSchema).describe("要更新的元素补丁数组，每项必须包含 id 字段"),
      },
      annotations: idempotentWriteAnnotations,
    },
    (args) =>
      result(async () => {
        const store = getStore();
        const existing = store.read(args.id.trim());
        if (!existing) throw new Error(`找不到画布：${args.id}`);
        const { elements, updatedCount } = applyCanvasElementUpdates(
          existing.elements,
          args.updates as CanvasElement[],
        );
        const saved = store.save(existing.id, { elements }, "mcp");
        return `已更新画布「${saved.title}」中的 ${updatedCount} 个元素`;
      }),
  );

  server.registerTool(
    "canvas_delete_elements",
    {
      title: "删除画布元素",
      description: `${PREFIX}按元素 id 删除指定元素（会同步清理绑定的文字和连线引用）。`,
      inputSchema: {
        id: z.string().describe("画布 id"),
        element_ids: z.array(z.string()).describe("要删除的元素 id 列表"),
      },
      annotations: destructiveIdempotentAnnotations,
    },
    (args) =>
      result(async () => {
        const store = getStore();
        const existing = store.read(args.id.trim());
        if (!existing) throw new Error(`找不到画布：${args.id}`);
        const { elements, deletedCount } = deleteCanvasElements(
          existing.elements,
          args.element_ids,
        );
        const saved = store.save(existing.id, { elements }, "mcp");
        return `已从画布「${saved.title}」删除 ${deletedCount} 个元素（剩余 ${saved.elementCount} 个）`;
      }),
  );

  server.registerTool(
    "canvas_rename",
    {
      title: "重命名画布",
      description: `${PREFIX}修改画布标题。`,
      inputSchema: {
        id: z.string().describe("画布 id"),
        title: z.string().describe("新标题"),
      },
      annotations: idempotentWriteAnnotations,
    },
    (args) =>
      result(async () => {
        const renamed = getStore().rename(args.id.trim(), args.title, "mcp");
        return `已重命名画布为「${renamed.title}」`;
      }),
  );

  return server;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error("请求体过大");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : undefined;
}

function sendJson(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

function isLocalHost(host: string | undefined): boolean {
  return Boolean(host && /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host));
}

export class CanvasMcp {
  readonly #getStore: () => CanvasStore;
  #server?: Server;
  #url?: string;

  constructor(getStore: () => CanvasStore) {
    this.#getStore = getStore;
  }

  get url(): string | undefined {
    return this.#url;
  }

  async start(preferredPort: number): Promise<string> {
    if (this.#url) return this.#url;
    const server = createServer((request, response) => {
      void this.#handle(request, response);
    });
    const listen = (port: number) =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
          server.removeListener("error", reject);
          resolve();
        });
      });
    try {
      await listen(preferredPort).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EADDRINUSE") throw error;
        return listen(0);
      });
    } catch (error) {
      server.close();
      throw error;
    }
    this.#server = server;
    const actualPort = (server.address() as AddressInfo).port;
    this.#url = `http://127.0.0.1:${actualPort}${MCP_PATH}`;
    return this.#url;
  }

  async stop(): Promise<void> {
    const server = this.#server;
    this.#server = undefined;
    this.#url = undefined;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.headers.origin !== undefined || !isLocalHost(request.headers.host)) {
      sendJson(response, 403, "Forbidden");
      return;
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== MCP_PATH) {
      sendJson(response, 404, "Not found");
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405, { allow: "POST" });
      response.end();
      return;
    }

    let body: unknown;
    try {
      body = await readBody(request);
    } catch (error) {
      sendJson(response, 400, error instanceof Error ? error.message : "Bad request");
      return;
    }

    const mcp = buildServer(this.#getStore);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    response.once("close", () => {
      void transport.close();
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(request, response, body);
    } catch (error) {
      if (!response.headersSent) {
        sendJson(response, 500, error instanceof Error ? error.message : "Internal error");
      }
    }
  }
}
