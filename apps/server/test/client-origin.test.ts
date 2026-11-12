import { Hono } from "hono";
import { cors } from "hono/cors";
import { describe, expect, it } from "vitest";
import {
  authTrustedOrigins,
  DESKTOP_ORIGIN,
  IOS_ORIGIN,
  requireClientOrigin,
} from "../src/client-origin.ts";
import { localOnly } from "../src/local-only.ts";

const app = new Hono<{ Bindings: { ENVIRONMENT: string } }>();
app.use("/api/dev/*", localOnly);
app.use("/api/*", requireClientOrigin);
app.use(
  "/api/*",
  cors({ origin: DESKTOP_ORIGIN, allowHeaders: ["authorization", "content-type"] }),
);
app.get("/api/health", (c) => c.json({ ok: true }));
app.post("/api/auth/email-otp/send-verification-otp", (c) => c.json({ sent: true }));
app.get("/api/me", (c) => c.json({ ok: true }));
app.get("/api/dev/last-otp", (c) => c.json({ otp: "123456" }));

app.get("/api/mcp/oauth/callback", (c) => c.text("callback"));
app.post("/api/mcp/oauth/callback", (c) => c.text("unexpected"));
app.get("/api/mcp/oauth/callback/extra", (c) => c.text("unexpected"));

describe("客户端来源限制", () => {
  it.each([undefined, "http://localhost:5173", "http://localhost:8787", DESKTOP_ORIGIN])(
    "本地保留浏览器开发访问：%s",
    async (origin) => {
      const res = await app.request(
        "/api/auth/email-otp/send-verification-otp",
        { method: "POST", headers: origin ? { Origin: origin } : undefined },
        { ENVIRONMENT: "local" },
      );
      expect(res.status).toBe(200);
    },
  );

  it.each([
    undefined,
    "null",
    "http://localhost:5173",
    "https://sololab-staging.sololab-server.workers.dev",
    "https://example.com",
    "tauri://localhost.evil.test",
    "sololab-ios://app.evil.test",
    "sololab-ios://",
  ])("staging 拒绝浏览器和缺少来源的登录请求：%s", async (origin) => {
    const res = await app.request(
      "/api/auth/email-otp/send-verification-otp",
      { method: "POST", headers: origin ? { Origin: origin } : undefined },
      { ENVIRONMENT: "staging" },
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "forbidden" });
  });

  it("staging 放行 Mac 来源的登录请求", async () => {
    const res = await app.request(
      "/api/auth/email-otp/send-verification-otp",
      { method: "POST", headers: { Origin: DESKTOP_ORIGIN } },
      { ENVIRONMENT: "staging" },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(DESKTOP_ORIGIN);
  });

  it.each(["/api/auth/email-otp/send-verification-otp", "/api/me"])(
    "staging 放行 iOS 来源：%s",
    async (path) => {
      const res = await app.request(
        path,
        {
          method: path.includes("auth") ? "POST" : "GET",
          headers: { Origin: IOS_ORIGIN, Authorization: "Bearer example" },
        },
        { ENVIRONMENT: "staging" },
      );
      expect(res.status).toBe(200);
      // 原生 App 不看 CORS，不给 iOS 来源回 CORS 头
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    },
  );

  it("iOS 来源的 WebSocket 握手也放行", async () => {
    const res = await app.request(
      "/api/me/ws?ticket=example",
      { headers: { Origin: IOS_ORIGIN, Upgrade: "websocket" } },
      { ENVIRONMENT: "staging" },
    );
    expect(res.status).not.toBe(403);
  });

  it("浏览器只带 cookie 的同源 GET 也被拒绝", async () => {
    const res = await app.request(
      "/api/me",
      { headers: { Cookie: "better-auth.session_token=example" } },
      { ENVIRONMENT: "staging" },
    );
    expect(res.status).toBe(403);
  });

  it("WebSocket 握手也不能从线上网页来源发起", async () => {
    const res = await app.request(
      "/api/me/ws?ticket=example",
      { headers: { Origin: "https://example.com", Upgrade: "websocket" } },
      { ENVIRONMENT: "staging" },
    );
    expect(res.status).toBe(403);
  });

  it.each([undefined, DESKTOP_ORIGIN])("线上调试接口仍返回 404：%s", async (origin) => {
    const res = await app.request(
      "/api/dev/last-otp",
      { headers: origin ? { Origin: origin } : undefined },
      { ENVIRONMENT: "staging" },
    );
    expect(res.status).toBe(404);
  });

  it.each([undefined, "https://example.com", DESKTOP_ORIGIN])(
    "健康检查保留公开访问：%s",
    async (origin) => {
      const res = await app.request(
        "/api/health",
        { headers: origin ? { Origin: origin } : undefined },
        { ENVIRONMENT: "staging" },
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    },
  );

  it.each([
    [DESKTOP_ORIGIN, 204],
    ["https://example.com", 403],
  ])("预检请求同样校验来源：%s", async (origin, status) => {
    const res = await app.request(
      "/api/me",
      {
        method: "OPTIONS",
        headers: { Origin: origin, "Access-Control-Request-Headers": "authorization" },
      },
      { ENVIRONMENT: "staging" },
    );
    expect(res.status).toBe(status);
    expect(res.headers.get("access-control-allow-origin")).toBe(
      status === 204 ? DESKTOP_ORIGIN : null,
    );
  });

  it("没有配置运行环境时也限制来源", async () => {
    const res = await app.request("/api/me", {}, {});
    expect(res.status).toBe(403);
  });
});

describe("登录信任的来源", () => {
  it("本地允许 Vite、当前服务端、Mac 和 iOS", () => {
    expect(authTrustedOrigins("local", "http://localhost:8787")).toEqual([
      "http://localhost:8787",
      "http://localhost:5173",
      DESKTOP_ORIGIN,
      IOS_ORIGIN,
    ]);
  });
  it("staging 不再信任线上网页来源，只信两个 App", () => {
    expect(authTrustedOrigins("staging", "https://example.com")).toEqual([
      DESKTOP_ORIGIN,
      IOS_ORIGIN,
    ]);
  });
});

it("staging 只对精确的 GET OAuth 回调路径放行", async () => {
  const env = { ENVIRONMENT: "staging" };
  expect((await app.request("/api/mcp/oauth/callback?state=example", {}, env)).status).toBe(200);
  expect((await app.request("/api/mcp/oauth/callback", { method: "POST" }, env)).status).toBe(403);
  expect((await app.request("/api/mcp/oauth/callback/extra", {}, env)).status).toBe(403);
  expect((await app.request("/api/mcp/id/oauth/start", { method: "POST" }, env)).status).toBe(403);
});
