import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { localOnly } from "../src/local-only.ts";

const app = new Hono<{ Bindings: { ENVIRONMENT: string } }>();
app.use("/debug/*", localOnly);
app.get("/debug/ping", (c) => c.text("pong"));

describe("只在本地开放的接口", () => {
  it("本地：正常放行", async () => {
    const res = await app.request("/debug/ping", {}, { ENVIRONMENT: "local" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("pong");
  });

  it("staging：当作不存在，返回 404", async () => {
    const res = await app.request("/debug/ping", {}, { ENVIRONMENT: "staging" });
    expect(res.status).toBe(404);
  });

  it("没配 ENVIRONMENT：也关掉，宁可多拦", async () => {
    const res = await app.request("/debug/ping", {}, {});
    expect(res.status).toBe(404);
  });
});
