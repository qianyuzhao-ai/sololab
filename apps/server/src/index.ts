/**
 * Worker 入口：所有请求先到这里，再按路径分给对应的 Durable Object。
 *
 * ⚠️ 现在还没有登录，/api/users、/api/agents 谁都能调，所以用 localOnly
 * 挡着，只在本地开发时开放，staging 上返回 404。
 * 做登录那一步时，要给这些接口加上身份校验，去掉 localOnly，
 * 并且 DO 的名字要带上用户 id，防止访问到别人的数据。
 */
import { getAgentByName } from "agents";
import { Hono } from "hono";
import { localOnly } from "./local-only.ts";
import { readProtocolPolicy } from "./protocol/session.ts";

export { AgentDO } from "./agents/agent-do.ts";
export { UserDO } from "./agents/user-do.ts";

const app = new Hono<{ Bindings: Env }>();

/** DO 名字只允许字母、数字、横线、下划线，最长 64 位。 */
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

app.use("/api/users/*", localOnly);
app.use("/api/agents/*", localOnly);

app.get("/api/health", async (c) => {
  const policy = readProtocolPolicy(c.env.MIN_PROTOCOL_VERSION);
  const row = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return c.json({
    ok: true,
    protocol: policy.current,
    minProtocol: policy.minSupported,
    d1: row?.ok === 1,
  });
});

/** 临时接口：验证 UserDO 通了。做登录时换掉。 */
app.get("/api/users/:userId/ping", async (c) => {
  const userId = c.req.param("userId");
  if (!NAME_PATTERN.test(userId)) return c.json({ error: "bad user id" }, 400);
  const user = await getAgentByName(c.env.USER_DO, userId);
  return c.json(await user.ping());
});

/** 客户端连某个 agent 的 WebSocket。 */
app.get("/api/agents/:agentId/ws", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("需要 WebSocket 连接", 426);
  }
  const agentId = c.req.param("agentId");
  if (!NAME_PATTERN.test(agentId)) return c.json({ error: "bad agent id" }, 400);
  const agent = await getAgentByName(c.env.AGENT_DO, agentId);
  return agent.fetch(c.req.raw);
});

app.notFound((c) => c.json({ error: "not found" }, 404));

export default app;
