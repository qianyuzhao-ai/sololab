/** 本地 MCP 验收服务：只监听 loopback，不部署到 Worker。 */
import { createServer, type ServerResponse } from "node:http";

const token = process.env.MCP_FIXTURE_TOKEN ?? "sololab-mcp-fixture-token";
const streams = new Map<string, ServerResponse>();
let calls = 0;
const toolList = [
  {
    name: "add",
    description: "Add two numbers accurately",
    inputSchema: {
      type: "object",
      properties: { a: { type: "number" }, b: { type: "number" } },
      required: ["a", "b"],
    },
  },
  {
    name: "echo",
    description: "Echo the provided text",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "slow_echo",
    description: "Echo after a 10 second delay, for cancellation tests",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
];
function reply(frame: {
  id?: string | number;
  method: string;
  params?: { name?: string; arguments?: Record<string, unknown> };
}) {
  let result: unknown;
  if (frame.method === "initialize")
    result = {
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "SoloLab fixture", version: "1" },
    };
  if (frame.method === "tools/list") result = { tools: toolList };
  if (frame.method === "tools/call") {
    calls++;
    const args = frame.params?.arguments ?? {};
    result =
      frame.params?.name === "add"
        ? { content: [{ type: "text", text: String(Number(args.a) + Number(args.b)) }] }
        : { content: [{ type: "text", text: String(args.text ?? "") }] };
  }
  return result
    ? { jsonrpc: "2.0", id: frame.id, result }
    : { jsonrpc: "2.0", id: frame.id, error: { code: -32601, message: "Method not found" } };
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1:8899");
  if (url.pathname === "/health") {
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ ok: true, calls }));
    return;
  }
  if (req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401).end("Unauthorized");
    return;
  }
  if (req.method === "DELETE") {
    res.writeHead(204).end();
    return;
  }
  if (url.pathname === "/sse" && req.method === "GET") {
    const id = crypto.randomUUID();
    streams.set(id, res);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    res.write(`event: endpoint\ndata: /messages?sid=${id}\n\n`);
    res.on("close", () => streams.delete(id));
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(405).end();
    return;
  }
  let raw = "";
  for await (const chunk of req) {
    raw += String(chunk);
    if (raw.length > 65536) {
      res.writeHead(413).end();
      return;
    }
  }
  try {
    const frame = JSON.parse(raw);
    if (frame.id === undefined) {
      res.writeHead(202).end();
      return;
    }
    const result = reply(frame);
    if (url.pathname === "/messages") {
      const stream = streams.get(url.searchParams.get("sid") ?? "");
      if (!stream) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(202).end();
      stream.write(`event: message\ndata: ${JSON.stringify(result)}\n\n`);
    } else if (frame.method === "tools/call" && frame.params?.name === "slow_echo") {
      const timer = setTimeout(
        () =>
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result)),
        10000,
      );
      res.on("close", () => clearTimeout(timer));
    } else res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
  } catch {
    res.writeHead(400).end("Invalid request");
  }
});
server.listen(8899, "127.0.0.1", () =>
  console.log("MCP fixture: http://127.0.0.1:8899/mcp 或 /sse"),
);
process.on("SIGINT", () => {
  for (const s of streams.values()) s.end();
  server.close();
});
