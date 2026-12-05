/**
 * 全局个人记忆的本机 HTTP MCP 服务：让 ACP Agent 跨项目、跨对话读写用户的个人习惯与偏好。
 *
 * - 只听本机 `127.0.0.1`，拒绝带 Origin 头或非本机 Host 的请求；
 * - 每个请求独立建一份无状态 McpServer，重启或记忆变动后无需重新连线；
 * - 提供 `remember`、`recall`、`forget` 三个工具。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { MemoryItem } from "../shared/memory.ts";
import type { MemoryStore } from "./memory-store.ts";

/** 这个服务挂载给 ACP Agent 时的名字。 */
export const MEMORY_MCP_NAME = "sololab_memory";

const MCP_PATH = "/mcp";
const MAX_BODY_BYTES = 1024 * 1024;

const PREFIX = "SoloLab 个人记忆（跨所有项目与对话共享的用户习惯与偏好）：";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

async function result(run: () => Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: await run() }] };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text }], isError: true };
  }
}

function formatItemLine(item: MemoryItem): string {
  const scope = item.pinned ? "常驻" : "按需";
  return `- [id: ${item.id}] [${scope}] ${item.content}`;
}

function buildInstructions(store: MemoryStore): string {
  const settings = store.getSettings();
  const base = [
    "这是用户在 SoloLab 中的全局个人记忆库，跨所有项目、对话与不同 Agent 共享。",
    "何时调用 remember：",
    "- 当用户明确说「记住……」；或你在对话中发现用户跨项目通用的沟通偏好、工作习惯、常用技术选型或个人背景时，主动调用 remember 记录。",
    "- 如果是在纠正或更新已有的记忆，传入对应的 id 进行覆盖更新；尽量写精简短句（不超过 500 字）。",
    "不要写入的内容：",
    "- 仅限单个仓库/一次性任务的临时细节（项目规范应留在仓库的 CLAUDE.md / AGENTS.md），以及密码、API Key、Token 等敏感凭据。",
    "何时调用 recall / forget：",
    "- 需要查找未常驻的历史偏好或更多个人细节时调用 recall；用户明确要求忘掉某条记忆或某条记忆已过时失效时调用 forget。",
  ];

  if (!settings.enabled) {
    base.push("注意：用户当前在偏好设置中暂停了个人记忆功能，暂不读取或写入新记忆。");
    return base.join("\n");
  }

  const pinnedPrompt = store.promptContext();
  if (pinnedPrompt) {
    base.push("", pinnedPrompt);
  }
  return base.join("\n");
}

function buildServer(getStore: () => MemoryStore): McpServer {
  const store = getStore();
  const server = new McpServer(
    { name: "sololab-memory", title: "SoloLab 个人记忆", version: "1" },
    { instructions: buildInstructions(store) },
  );

  server.registerTool(
    "remember",
    {
      title: "保存记忆",
      description: `${PREFIX}新增或更新一条跨项目共享的个人记忆（习惯、偏好、背景）。传入 id 时更新已有记忆。`,
      inputSchema: {
        content: z.string().describe("精简的记忆正文，不超过 500 字"),
        id: z.string().optional().describe("要更新的已有记忆 id；不传则新增（相同内容会自动去重）"),
        pinned: z
          .boolean()
          .optional()
          .describe("是否设为常驻记忆（每次新对话自动带入）。默认 true"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const current = getStore();
        if (!current.getSettings().enabled) {
          return "个人记忆功能当前已暂停，未保存。";
        }
        if (args.id?.trim()) {
          const updated = current.update(args.id.trim(), {
            content: args.content,
            pinned: args.pinned,
          });
          return `已更新记忆 (id: ${updated.id}，${updated.pinned ? "常驻" : "按需检索"})`;
        }
        const outcome = current.record({
          content: args.content,
          pinned: args.pinned,
          source: "agent",
        });
        const modeText = outcome.item.pinned
          ? "常驻"
          : outcome.pinnedDemoted
            ? "按需检索（常驻已满 50 条，已自动降级为按需检索）"
            : "按需检索";
        const actionText = outcome.deduplicated ? "已有相同记忆，已刷新" : "已记住";
        return `${actionText} (id: ${outcome.item.id}，${modeText})`;
      }),
  );

  server.registerTool(
    "recall",
    {
      title: "查找记忆",
      description: `${PREFIX}按关键词检索已保存的个人记忆；不传 query 时列出最近记忆。`,
      inputSchema: {
        query: z.string().optional().describe("检索关键词，可用空格分隔多个词；留空则列出最近记忆"),
        limit: z.number().int().min(1).max(100).optional().describe("最多返回条数，默认 30"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const current = getStore();
        if (!current.getSettings().enabled) {
          return "个人记忆功能当前已暂停。";
        }
        const items = current.search(args.query ?? "", args.limit ?? 30);
        if (items.length === 0) return "（没有找到匹配的个人记忆）";
        return items.map(formatItemLine).join("\n");
      }),
  );

  server.registerTool(
    "forget",
    {
      title: "删除记忆",
      description: `${PREFIX}按 id 删除一条过时或不再需要的个人记忆。`,
      inputSchema: {
        id: z.string().describe("要删除的记忆 id，来自常驻列表或 recall 结果"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const current = getStore();
        current.remove(args.id.trim());
        return `已删除记忆 (id: ${args.id.trim()})`;
      }),
  );

  return server;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error("请求太大");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function reject(response: ServerResponse, status: number, text: string, allowPost = false) {
  response.writeHead(status, {
    "content-type": "application/json",
    ...(allowPost ? { allow: "POST" } : {}),
  });
  response.end(
    JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: text }, id: null }),
  );
}

export class MemoryMcp {
  readonly #getStore: () => MemoryStore;
  #http: Server | undefined;
  #url: string | undefined;

  constructor(getStore: () => MemoryStore) {
    this.#getStore = getStore;
  }

  get url(): string | undefined {
    return this.#url;
  }

  async start(preferredPort: number): Promise<string> {
    if (this.#url) return this.#url;
    const http = createServer((request, response) => void this.#handle(request, response));
    const listen = (port: number) =>
      new Promise<void>((resolve, fail) => {
        http.once("error", fail);
        http.listen(port, "127.0.0.1", () => {
          http.off("error", fail);
          resolve();
        });
      });
    try {
      await listen(preferredPort).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EADDRINUSE") throw error;
        return listen(0);
      });
    } catch (error) {
      http.close();
      throw error;
    }
    this.#http = http;
    this.#url = `http://127.0.0.1:${(http.address() as AddressInfo).port}${MCP_PATH}`;
    return this.#url;
  }

  async stop(): Promise<void> {
    const http = this.#http;
    this.#http = undefined;
    this.#url = undefined;
    if (!http) return;
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  }

  async #handle(request: IncomingMessage, response: ServerResponse) {
    const port = (this.#http?.address() as AddressInfo | null)?.port;
    const host = request.headers.host;
    if (request.headers.origin !== undefined) return reject(response, 403, "不接受来自网页的请求");
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
      return reject(response, 403, "只接受本机的请求");
    }
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname !== MCP_PATH) return reject(response, 404, "没有这个地址");
    if (request.method !== "POST") return reject(response, 405, "只支持 POST", true);

    let body: unknown;
    try {
      body = await readBody(request);
    } catch {
      return reject(response, 400, "请求内容读不出来");
    }
    const server = buildServer(this.#getStore);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    response.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, body);
    } catch {
      if (!response.headersSent) reject(response, 500, "记忆服务出错了");
    }
  }
}
