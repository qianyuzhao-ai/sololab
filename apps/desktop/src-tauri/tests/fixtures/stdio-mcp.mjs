import { createInterface } from "node:readline";

const lines = createInterface({ input: process.stdin });
for await (const line of lines) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  let result;
  switch (method) {
    case "initialize":
      result = {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fixture", version: "1" },
      };
      break;
    case "tools/list":
      result = {
        tools: [
          { name: "read", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
          {
            name: "write",
            inputSchema: { type: "object" },
            annotations: { destructiveHint: true },
          },
          { name: "crash", inputSchema: { type: "object" } },
        ],
      };
      break;
    case "tools/call":
      if (params.name === "crash") process.exit(1);
      result = {
        content: [{ type: "text", text: process.env.SOLOLAB_MCP_FIXTURE ?? "fixture OK" }],
      };
      break;
    default:
      process.stdout.write(
        JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method" } }) +
          "\n",
      );
      continue;
  }
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}
