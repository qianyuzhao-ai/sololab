/**
 * 只在本地开发时开放的接口。
 *
 * 现在还没有登录，/api/users、/api/agents 谁都能调。部署到 staging 时
 * 先把它们关掉：ENVIRONMENT 不是 local 就当这些路径不存在，直接 404。
 * 做完登录、接口加上身份校验以后，再把这层去掉。
 */
import { createMiddleware } from "hono/factory";

export const localOnly = createMiddleware<{ Bindings: { ENVIRONMENT: string } }>(
  async (c, next) => {
    if (c.env.ENVIRONMENT !== "local") return c.json({ error: "not found" }, 404);
    await next();
  },
);
