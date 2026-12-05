/**
 * 笔记的本机 MCP 服务：让 ACP 编码 Agent（默认 agy acp）和其他本机 agent 读写笔记。
 *
 * MCP 是 agent 调用外部工具的通用接口。这里开一个只听本机（127.0.0.1）的 HTTP 服务，
 * 工具就是 notes-agent.ts 里那几个动作。agent 看到的、写进来的都是 Markdown。
 *
 * - 用官方的 MCP 库。每个请求单独建一份服务，不记会话，SoloLab 重启后 agent 那边不用重连。
 * - 只在 SoloLab 开着的时候能用。
 * - 网页不能用：浏览器发的请求都带 Origin 头，带了就拒绝；Host 也只认本机地址。
 * - 删除整页不给 agent。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  appendToNote,
  createNote,
  editNoteBlocks,
  listNotes,
  type NoteBatchEditOp,
  readNote,
  removeBlock,
  replaceBlock,
  searchNotes,
} from "./notes-agent.ts";
import type { NotesStore } from "./notes-store.ts";

/** 这个服务挂载给 ACP Agent 时的名字。 */
export const NOTES_MCP_NAME = "sololab_notes";

const MCP_PATH = "/mcp";
const MAX_BODY_BYTES = 8 * 1024 * 1024;

const INSTRUCTIONS = `这是用户在 SoloLab 里的笔记。笔记是一页一页的，页面里可以再放页面。每一页用 id 指代（标题可以重名、可以是空的，认不准）；id 从 notes_list 或 notes_search 的结果里拿。

读和写都用 Markdown。notes_read 返回的正文里，每个块前面有一行 <!-- block:ID -->，改某个块、在某个块后面插入内容时用这个 ID。

修改已有的页面时，只改需要改的块（notes_edit_blocks、notes_replace_block、notes_append、notes_delete_block），不要把整页重写一遍：笔记里有 Markdown 表示不了的格式，没动的块会原样保留。同一页有多处改动时优先用 notes_edit_blocks 一次批量提交（可同时替换、插入、删除多个块，并可选顺手改标题），减少来回调用。

支持的 Markdown：标题、加粗斜体、链接、列表、待办（- [ ]）、有序列表、引用、表格、代码块、图片。地址是 asset: 开头的图片是存在这一页名下的本地文件，改这个块时原样保留地址。思维导图写成语言名是 mindmap 的代码块，里面是缩进的列表。

页面之间的链接写成 [[标题|页面id]]，比如 [[周会记录|3f2a…]]。认的是 | 后面的 id，标题写不写对都行，只写 [[页面id]] 也可以。id 对不上已有页面的会被当成普通文字。`;

/**
 * 每个工具的说明都以这句开头。编码 Agent 接的工具很多，它是按说明里的字去搜的，
 * 不写清楚「这是 SoloLab 的笔记」，问它笔记相关的事时它搜不到这几个，只会想到 Notion 之类。
 */
const PREFIX = "SoloLab 笔记（SoloLab notes，用户本机的笔记库）：";

const id = z.string().describe("页面的 id，来自 notes_list 或 notes_search");
const markdown = z.string().describe("Markdown 内容");

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

/** 工具出错不抛，把原因当结果还给 agent，它能看懂、能自己改。 */
async function result(run: () => Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: await run() }] };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text }], isError: true };
  }
}

function buildServer(getStore: () => NotesStore): McpServer {
  const server = new McpServer(
    { name: "sololab-notes", title: "SoloLab 笔记", version: "2" },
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
  const destructiveEditAnnotations = {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  };

  server.registerTool(
    "notes_list",
    {
      description: `${PREFIX}列出所有页面，一行一页，子页面缩进两格。每行是「- 标题 (id: …)」。`,
      annotations: readOnlyAnnotations,
    },
    () => result(async () => listNotes(getStore())),
  );
  server.registerTool(
    "notes_search",
    {
      description: `${PREFIX}按标题和正文搜笔记。空格隔开的几个词要都出现。一条结果一行：标题 (id: …) — 命中处的一小段。`,
      inputSchema: { query: z.string().describe("要搜的词，可以用空格隔开几个") },
      annotations: readOnlyAnnotations,
    },
    (args) => result(async () => searchNotes(getStore(), args.query)),
  );
  server.registerTool(
    "notes_read",
    {
      description: `${PREFIX}读一页，返回 Markdown。开头是标题、id、上级页面，后面每个块前面有一行 <!-- block:ID -->。`,
      inputSchema: { id },
      annotations: readOnlyAnnotations,
    },
    (args) => result(async () => readNote(getStore(), args.id)),
  );
  server.registerTool(
    "notes_create",
    {
      description: `${PREFIX}新建一页，返回它的 id。标题可以跟别的页面重名。`,
      inputSchema: {
        title: z.string().describe("标题"),
        parent_id: z.string().optional().describe("建在哪一页下面（它的 id）。不给就建在最外层"),
        markdown: markdown.optional().describe("正文，Markdown。不给就是空的"),
      },
      annotations: createAnnotations,
    },
    (args) =>
      result(async () => {
        const page = await createNote(getStore(), {
          title: args.title,
          parentId: args.parent_id,
          markdown: args.markdown,
        });
        return `已新建：${page.title} (id: ${page.id})`;
      }),
  );
  server.registerTool(
    "notes_append",
    {
      description: `${PREFIX}往一页里加内容。默认加在最后；给了 after_block_id 就加在那个块后面。`,
      inputSchema: {
        id,
        markdown,
        after_block_id: z.string().optional().describe("加在哪个块后面，ID 来自 notes_read"),
      },
      annotations: createAnnotations,
    },
    (args) =>
      result(async () => {
        await appendToNote(getStore(), args.id, args.markdown, args.after_block_id);
        return "已添加";
      }),
  );
  server.registerTool(
    "notes_replace_block",
    {
      description: `${PREFIX}把一页里的一个块换成新内容，别的块不动。新内容可以是好几段。`,
      inputSchema: { id, block_id: z.string().describe("块的 ID，来自 notes_read"), markdown },
      annotations: destructiveEditAnnotations,
    },
    (args) =>
      result(async () => {
        await replaceBlock(getStore(), args.id, args.block_id, args.markdown);
        return "已修改";
      }),
  );
  server.registerTool(
    "notes_delete_block",
    {
      description: `${PREFIX}删掉一页里的一个块。`,
      inputSchema: { id, block_id: z.string().describe("块的 ID，来自 notes_read") },
      annotations: destructiveEditAnnotations,
    },
    (args) =>
      result(async () => {
        removeBlock(getStore(), args.id, args.block_id);
        return "已删除这个块";
      }),
  );
  server.registerTool(
    "notes_edit_blocks",
    {
      title: "批量修改笔记块",
      description: `${PREFIX}一次按顺序对同一页执行多处块级修改（insert 插入、replace 替换块、delete 删除块），并可选顺手改标题。整批原子生效，任一步失败会回滚；修改多处时优先用它。`,
      inputSchema: {
        id,
        operations: z
          .array(
            z.object({
              op: z
                .enum(["insert", "replace", "delete"])
                .describe("操作类型：insert（插入）、replace（替换指定块）、delete（删除指定块）"),
              block_id: z
                .string()
                .optional()
                .describe("replace / delete 必填：目标块的 ID，来自 notes_read"),
              after_block_id: z
                .string()
                .optional()
                .describe("insert 可选：插在哪个块后面（来自 notes_read）；不传则追加到末尾"),
              markdown: z
                .string()
                .optional()
                .describe("insert / replace 必填：要写入的 Markdown 内容"),
            }),
          )
          .min(1)
          .describe("按顺序执行的修改操作列表"),
        title: z.string().optional().describe("可选：顺手修改页面标题"),
      },
      annotations: destructiveEditAnnotations,
    },
    (args) =>
      result(async () => {
        const mappedOps: NoteBatchEditOp[] = args.operations.map((item) => {
          if (item.op === "insert") {
            if (item.markdown === undefined) {
              throw new Error("insert 操作必须提供 markdown");
            }
            return {
              op: "insert",
              markdown: item.markdown,
              afterBlockId: item.after_block_id,
            };
          }
          if (item.op === "replace") {
            if (!item.block_id?.trim()) {
              throw new Error("replace 操作必须提供 block_id");
            }
            if (item.markdown === undefined) {
              throw new Error("replace 操作必须提供 markdown");
            }
            return {
              op: "replace",
              blockId: item.block_id,
              markdown: item.markdown,
            };
          }
          if (!item.block_id?.trim()) {
            throw new Error("delete 操作必须提供 block_id");
          }
          return {
            op: "delete",
            blockId: item.block_id,
          };
        });
        await editNoteBlocks(
          getStore(),
          args.id,
          mappedOps,
          args.title !== undefined ? { title: args.title } : undefined,
        );
        return args.title !== undefined
          ? `已批量应用 ${args.operations.length} 处修改并更新标题`
          : `已批量应用 ${args.operations.length} 处修改`;
      }),
  );
  server.registerTool(
    "notes_rename",
    {
      description: `${PREFIX}改一页的标题。id 不变。`,
      inputSchema: { id, title: z.string().describe("新标题") },
      annotations: idempotentWriteAnnotations,
    },
    (args) =>
      result(async () => {
        getStore().rename(args.id, args.title);
        return "已改名";
      }),
  );
  server.registerTool(
    "notes_move",
    {
      description: `${PREFIX}把一页挪到另一页下面，它下面的页面跟着走，排在最后。id 不变。`,
      inputSchema: {
        id,
        parent_id: z.string().optional().describe("挪到哪一页下面（它的 id）。不给就挪到最外层"),
      },
      annotations: idempotentWriteAnnotations,
    },
    (args) =>
      result(async () => {
        getStore().move(args.id, args.parent_id ?? null);
        return "已移动";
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

export class NotesMcp {
  readonly #getStore: () => NotesStore;
  #http: Server | undefined;
  #url: string | undefined;

  /** getStore：拿笔记中心。拿不到时让它抛错，agent 会看到原因。 */
  constructor(getStore: () => NotesStore) {
    this.#getStore = getStore;
  }

  get url(): string | undefined {
    return this.#url;
  }

  /**
   * 开始听，返回给 agent 用的地址。
   * 优先用 preferredPort，这样别的 agent 配一次地址就一直能用；被占了就随便挑一个空的。
   */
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
    // 不记会话，所以没有「服务端主动推消息」的长连接，只收 POST。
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
      if (!response.headersSent) reject(response, 500, "笔记服务出错了");
    }
  }
}
