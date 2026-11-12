import { createMiddleware } from "hono/factory";
import { MCP_OAUTH_CALLBACK } from "./mcp/oauth-state.ts";

/** Mac WebView 跨源请求和 WebSocket 握手使用这个 Origin。 */
export const DESKTOP_ORIGIN = "tauri://localhost";
/**
 * iOS / iPadOS App 自己在每个请求上加的 Origin（原生请求默认不带）。
 * 不让它冒充 tauri://localhost：日志里分得清是哪端，以后也能单独限制。
 * 它不算 desktop：不能登记本机 MCP（UserDO.onConnect 只认 DESKTOP_ORIGIN）。
 */
export const IOS_ORIGIN = "sololab-ios://app";
/** 两个 App 的来源。原生 App 不受 CORS 限制，只有 Mac 的 WebView 需要 CORS 响应头。 */
const APP_ORIGINS: readonly string[] = [DESKTOP_ORIGIN, IOS_ORIGIN];
const LOCAL_WEB_ORIGIN = "http://localhost:5173";

export function authTrustedOrigins(environment: string, requestOrigin: string): string[] {
  return environment === "local"
    ? [requestOrigin, LOCAL_WEB_ORIGIN, ...APP_ORIGINS]
    : [...APP_ORIGINS];
}

/** 来源限制不代替登录校验；本地预览和公开健康检查不受限制。 */
export const requireClientOrigin = createMiddleware<{ Bindings: { ENVIRONMENT: string } }>(
  async (c, next) => {
    if (
      c.env.ENVIRONMENT !== "local" &&
      c.req.path !== "/api/health" &&
      !(c.req.method === "GET" && c.req.path === MCP_OAUTH_CALLBACK) &&
      !APP_ORIGINS.includes(c.req.header("Origin") ?? "")
    ) {
      return c.json({ error: "forbidden", message: "请使用 SoloLab 客户端访问" }, 403);
    }
    await next();
  },
);
