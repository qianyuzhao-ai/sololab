import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import type { McpToolView } from "@sololab/protocol";
import { type ToolSet, tool } from "ai";
import { limitOutput } from "../tools/index.ts";
import {
  authHeaders,
  guardedFetch,
  McpFailure,
  mcpError,
  type OAuthTokenLoader,
  redact,
  redactValue,
  withSignal,
} from "./security.ts";
import type { McpTarget } from "./store.ts";

export const MCP_CONNECT_TIMEOUT = 15_000;
export const MCP_TOOL_TIMEOUT = 60_000;
export interface McpSession {
  tools: ToolSet;
  labels: Record<string, string>;
  catalog: McpToolView[];
  close: () => Promise<void>;
}
export async function openMcp(
  target: McpTarget,
  options: {
    local?: boolean;
    signal?: AbortSignal;
    fetch?: typeof fetch;
    oauthToken?: OAuthTokenLoader;
    allowed?: () => Promise<boolean>;
    connectTimeout?: number;
    toolTimeout?: number;
  } = {},
): Promise<McpSession> {
  const lifetime = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([lifetime.signal, options.signal])
    : lifetime.signal;
  const discoverySignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(options.connectTimeout ?? MCP_CONNECT_TIMEOUT),
  ]);
  let client: MCPClient | undefined;
  const seen = new Set<string>();
  const close = async () => {
    const timer = setTimeout(() => lifetime.abort(), 1000);
    try {
      await client?.close();
    } catch {
      /* 清理失败不覆盖原操作结果；请求会随 lifetime 结束。 */
    } finally {
      clearTimeout(timer);
      lifetime.abort();
    }
  };
  try {
    client = await createMCPClient({
      clientName: "sololab",
      transport: {
        type: target.view.transport,
        url: target.view.url,
        headers: authHeaders(target.auth),
        fetch: guardedFetch(
          target.view.url,
          target.auth,
          signal,
          options.local,
          options.fetch,
          options.oauthToken ? { token: options.oauthToken, seen } : undefined,
        ),
      },
      initializationOptions: {
        timeout: options.connectTimeout ?? MCP_CONNECT_TIMEOUT,
        signal: discoverySignal,
      },
      onUncaughtError: () => {},
    });
    const definitions: Awaited<ReturnType<MCPClient["listTools"]>> = { tools: [] };
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.listTools({
        params: cursor ? { cursor } : undefined,
        options: {
          timeout: options.connectTimeout ?? MCP_CONNECT_TIMEOUT,
          signal: discoverySignal,
        },
      });
      definitions.tools.push(...page.tools);
      if (definitions.tools.length > 128)
        throw new McpFailure("MCP 工具超过 128 个，请在远端缩小工具集");
      cursor = page.nextCursor;
      if (cursor && cursors.has(cursor)) throw new McpFailure("MCP 工具列表返回了重复分页游标");
      if (cursor) cursors.add(cursor);
      if (cursors.size > 32) throw new McpFailure("MCP 工具列表分页过多");
    } while (cursor);
    const tools: ToolSet = Object.create(null),
      labels: Record<string, string> = Object.create(null),
      catalog: McpToolView[] = [];
    const names = new Set<string>();
    for (const definition of definitions.tools) {
      if (names.has(definition.name)) throw new McpFailure("MCP 返回了重复的工具名称");
      names.add(definition.name);
      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", new TextEncoder().encode(definition.name)),
        ),
      )
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
        .slice(0, 24);
      const alias = `mcp_${target.view.id.replace(/-/g, "")}_${hash}`;
      const safe = redactValue(definition, target.auth, seen);
      const baseTool = client.toolsFromDefinitions({ tools: [{ ...safe, name: alias }] })[alias];
      if (!baseTool) throw new McpFailure("MCP 工具的参数格式不受支持");
      const name = redact(definition.name, target.auth, seen).slice(0, 256);
      catalog.push({
        name,
        description: redact(definition.description ?? "", target.auth, seen).slice(0, 1000),
      });
      labels[alias] = `${target.view.name} / ${name}`.slice(0, 180);
      const activeClient = client;
      tools[alias] = tool({
        inputSchema: baseTool.inputSchema,
        description: `${target.view.name} / ${name}：${safe.description ?? ""}`.slice(0, 3000),
        execute: async (args, execution) => {
          const requestSignal = AbortSignal.any([
            signal,
            AbortSignal.timeout(options.toolTimeout ?? MCP_TOOL_TIMEOUT),
            ...(execution.abortSignal ? [execution.abortSignal] : []),
          ]);
          try {
            requestSignal.throwIfAborted();
            if (options.allowed && !(await withSignal(options.allowed(), requestSignal)))
              throw new McpFailure("MCP 连接已停用、删除或更新，请重新发起对话");
            const result = await activeClient.callTool({
              name: definition.name,
              arguments: args as Record<string, unknown>,
              options: { timeout: options.toolTimeout ?? MCP_TOOL_TIMEOUT, signal: requestSignal },
            });
            const safeResult = redactValue(result, target.auth, seen);
            if (result.isError)
              throw new McpFailure(
                `远端工具执行失败：${JSON.stringify(limitOutput(safeResult)).slice(0, 1000)}`,
              );
            return limitOutput(safeResult);
          } catch (error) {
            if (requestSignal.aborted && !signal.aborted && !execution.abortSignal?.aborted)
              throw new McpFailure("MCP 工具调用超时，操作结果可能未知，请先核对远端状态");
            throw new McpFailure(mcpError(error, signal.aborted || execution.abortSignal?.aborted));
          }
        },
      });
    }
    return { tools, labels, catalog, close };
  } catch (error) {
    await close();
    throw new McpFailure(mcpError(error, options.signal?.aborted));
  }
}
