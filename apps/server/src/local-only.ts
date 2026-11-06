/**
 * 只在本地开发时开放的接口。
 *
 * /api/dev/* 给本地调试和冒烟脚本用。
 * ENVIRONMENT 不是 local 就当这些路径不存在，直接 404。
 */
import { createMiddleware } from "hono/factory";

export const localOnly = createMiddleware<{ Bindings: { ENVIRONMENT: string } }>(
  async (c, next) => {
    if (c.env.ENVIRONMENT !== "local") return c.json({ error: "not found" }, 404);
    await next();
  },
);
