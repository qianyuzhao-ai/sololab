import type { McpToolView } from "@sololab/protocol";
import type { ToolSet } from "ai";
import { type McpSession, openMcp } from "./client.ts";
import { McpFailure, mcpError, type OAuthTokenLoader } from "./security.ts";
import type { McpTarget } from "./store.ts";

export async function connectMcpTools(
  targets: McpTarget[],
  options: {
    signal: AbortSignal;
    local: boolean;
    oauthToken?: (
      id: string,
      version: number,
      rejected?: string,
      final?: boolean,
    ) => ReturnType<OAuthTokenLoader>;
    allowed: (id: string, version: number) => Promise<boolean>;
    checked: (
      id: string,
      version: number,
      tools: McpToolView[],
      error: string | null,
    ) => Promise<unknown>;
  },
): Promise<{ tools: ToolSet; labels: Record<string, string>; close: () => Promise<void> }> {
  const sessions: McpSession[] = [];
  const close = async () => {
    await Promise.allSettled(sessions.map((s) => s.close()));
  };
  const results = await Promise.allSettled(
    targets.map(async (target) => {
      try {
        const { oauthToken } = options;
        const session = await openMcp(target, {
          signal: options.signal,
          local: options.local,
          oauthToken: oauthToken
            ? (rejected, final) => oauthToken(target.view.id, target.view.version, rejected, final)
            : undefined,
          allowed: () => options.allowed(target.view.id, target.view.version),
        });
        sessions.push(session);
        await options.checked(target.view.id, target.view.version, session.catalog, null);
        return session;
      } catch (error) {
        const detail = mcpError(error, options.signal.aborted);
        await options.checked(target.view.id, target.view.version, [], detail).catch(() => {});
        throw new McpFailure(`${target.view.name}：${detail}`);
      }
    }),
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed?.status === "rejected") {
    await close();
    throw failed.reason;
  }
  const tools: ToolSet = Object.create(null),
    labels: Record<string, string> = Object.create(null);
  for (const session of sessions) {
    Object.assign(tools, session.tools);
    Object.assign(labels, session.labels);
  }
  return { tools, labels, close };
}
