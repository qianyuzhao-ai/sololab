import { createMiddleware } from "hono/factory";
import { MCP_OAUTH_CALLBACK } from "./mcp/oauth-state.ts";

/** Mac WebView 跨源请求和 WebSocket 握手使用这个 Origin。 */
export const DESKTOP_ORIGIN = "tauri://localhost";
const LOCAL_WEB_ORIGIN = "http://localhost:5173";

export function authTrustedOrigins(environment: string, requestOrigin: string): string[] {
  return environment === "local"
    ? [requestOrigin, LOCAL_WEB_ORIGIN, DESKTOP_ORIGIN]
    : [DESKTOP_ORIGIN];
}

/** 来源限制不代替登录校验；本地预览和公开健康检查不受限制。 */
export const requireClientOrigin = createMiddleware<{ Bindings: { ENVIRONMENT: string } }>(
  async (c, next) => {
    if (
      c.env.ENVIRONMENT !== "local" &&
      c.req.path !== "/api/health" &&
      !(c.req.method === "GET" && c.req.path === MCP_OAUTH_CALLBACK) &&
      c.req.header("Origin") !== DESKTOP_ORIGIN
    ) {
      return c.json({ error: "forbidden", message: "请使用 SoloLab 客户端访问" }, 403);
    }
    await next();
  },
);
