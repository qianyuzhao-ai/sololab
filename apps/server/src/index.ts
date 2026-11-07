/**
 * Worker 入口：所有请求先到这里，再按路径分给对应的 Durable Object。
 *
 * 登录相关的请求（/api/auth/*）交给 Better Auth。
 * 其他要用到用户数据的接口都挂 requireSession，没登录返回 401。
 * DO 的名字由服务端根据登录用户拼出来，客户端没法指定别人的。
 */
import {
  AgentBudget,
  type AgentDetail,
  type AgentListResponse,
  type AgentView,
  CreateAgentRequest,
  CreateMcpRequest,
  CreateProviderRequest,
  MemoryId,
  MemoryListQuery,
  type MeResponse,
  PinAgentRequest,
  type ProviderListResponse,
  type ProviderView,
  SaveModelPrice,
  SaveProviderModel,
  SaveSkillRequest,
  type SocketTicketResponse,
  TestProviderRequest,
  type TestProviderResponse,
  ToggleMcpRequest,
  ToggleSkillRequest,
  UpdateAgentRequest,
  UpdateMcpRequest,
  UpdateProviderRequest,
  UsageQuery,
  UserProfile,
  VerifyProviderModel,
} from "@sololab/protocol";
import { getAgentByName } from "agents";
import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import type { z } from "zod";
import { type Auth, type AuthSession, createAuth } from "./auth.ts";
import { authTrustedOrigins, DESKTOP_ORIGIN, requireClientOrigin } from "./client-origin.ts";
import { readLastOtp, sendOtpToLog } from "./dev-otp.ts";
import { buildOtpEmail, sendWithResend } from "./email.ts";
import { localOnly } from "./local-only.ts";
import {
  MCP_OAUTH_CALLBACK,
  newOAuthState,
  saveOAuthState,
  takeOAuthState,
} from "./mcp/oauth-state.ts";
import { AGENT_ID_PATTERN, agentObjectName } from "./names.ts";
import { readProtocolPolicy } from "./protocol/session.ts";
import { checkProvider } from "./providers/check.ts";
import { issueTicket, verifyTicket } from "./socket-ticket.ts";

export { AgentDO } from "./agents/agent-do.ts";
export { UserDO } from "./agents/user-do.ts";

type AppEnv = {
  Bindings: Env;
  /** userId：登录用户。普通接口来自会话；WebSocket 也可能来自票据（App 用）。 */
  Variables: { auth: Auth; session: AuthSession; userId: string };
};

const app = new Hono<AppEnv>();

// 先校验来源，再处理 CORS，OPTIONS 预检也要遵守同一套规则。
app.use("/api/dev/*", localOnly);
app.use("/api/*", requireClientOrigin);
app.use(
  "/api/*",
  cors({
    origin: (origin) => (origin === DESKTOP_ORIGIN ? origin : null),
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowHeaders: ["authorization", "content-type"],
    // Better Auth 登录成功时把会话 token 放在这个响应头里，App 要能读到。
    exposeHeaders: ["set-auth-token"],
    maxAge: 600,
  }),
);

/** 给这次请求现建一个 auth。env 只有收到请求时才拿得到，没法在顶层建全局的。 */
const withAuth = createMiddleware<AppEnv>(async (c, next) => {
  const origin = new URL(c.req.url).origin;
  const local = c.env.ENVIRONMENT === "local";
  c.set(
    "auth",
    createAuth({
      database: c.env.DB,
      secret: c.env.BETTER_AUTH_SECRET,
      baseURL: origin,
      trustedOrigins: authTrustedOrigins(c.env.ENVIRONMENT, origin),
      // 本地只打印到日志（冒烟脚本用的是 example.com 的假邮箱，真发会被退信）；线上走 Resend。
      sendOtp: local
        ? sendOtpToLog
        : async (email, otp) => {
            const key = c.env.RESEND_API_KEY;
            if (!key) throw new Error("没有配置 RESEND_API_KEY，发不了验证码邮件");
            await sendWithResend(key, buildOtpEmail(c.env.EMAIL_FROM, email, otp));
          },
    }),
  );
  await next();
});

/** 没登录返回 401；登录了把会话放进 c.var.session。网页用 cookie，App 用 Bearer。 */
const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const session = await c.var.auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "unauthorized" }, 401);
  c.set("session", session);
  c.set("userId", session.user.id);
  await next();
});

/**
 * WebSocket 的登录：网页靠 cookie（同 requireSession）；App 带不了请求头，
 * 就在地址上带 ticket（先调 /api/ws-ticket 换的）。
 */
const requireSocketUser = createMiddleware<AppEnv>(async (c, next) => {
  const ticket = c.req.query("ticket");
  if (ticket === undefined) return requireSession(c, next);
  const userId = await verifyTicket(c.env.BETTER_AUTH_SECRET, ticket);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  c.set("userId", userId);
  await next();
});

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

app.on(["GET", "POST"], "/api/auth/*", withAuth, (c) => c.var.auth.handler(c.req.raw));

/** 当前登录的用户，加上引导做到哪了（网页据此决定要不要进引导页）。 */
app.get("/api/me", withAuth, requireSession, async (c) => {
  const { user } = c.var.session;
  const onboarding = await (await userDo(c)).getOnboarding();
  return c.json({
    user: { id: user.id, email: user.email, name: user.name },
    onboarding,
  } satisfies MeResponse);
});

// ---- 关于你 ----

app.get("/api/profile", withAuth, requireSession, async (c) => {
  return c.json((await (await userDo(c)).getProfile()) satisfies UserProfile);
});

app.put("/api/profile", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, UserProfile);
  if (!body) return badRequest("请求格式不对");
  return c.json((await (await userDo(c)).setProfile(body)) satisfies UserProfile);
});

// ---- agent ----

app.get("/api/agents", withAuth, requireSession, async (c) => {
  const agents = await (await userDo(c)).listAgents();
  return c.json({ agents } satisfies AgentListResponse);
});

/**
 * 新建 agent，写两个地方：先在 UserDO 登记目录（第一个自动成为主 agent），
 * 再把人格和模型写进它自己的 AgentDO。两步不是一个事务，第二步失败时返回 500 让用户重试。
 */
app.post("/api/agents", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, CreateAgentRequest);
  if (!body) return badRequest("请求格式不对");
  const created = await (await userDo(c)).createAgent(body);
  if ("inputError" in created) return badRequest(created.inputError);
  const agent = await getAgentByName(
    c.env.AGENT_DO,
    agentObjectName(c.var.session.user.id, created.id),
  );
  await agent.configure({
    persona: body.persona,
    model: body.model,
    profileOverride: body.profileOverride ?? null,
  });
  return c.json(created satisfies AgentView, 201);
});

/** 修改 agent：目录里的名字、颜色在 UserDO；人格、模型、单独的「关于你」在它自己的 AgentDO。 */
app.put("/api/agents/:agentId", withAuth, requireSession, async (c) => {
  const agentId = c.req.param("agentId");
  const body = await readBody(c.req.raw, UpdateAgentRequest);
  if (!body) return badRequest("请求格式不对");
  const updated = await (await userDo(c)).updateAgent(agentId, body);
  if (!updated) return c.json({ error: "not found" }, 404);
  if ("inputError" in updated) return badRequest(updated.inputError);
  const agent = await getAgentByName(
    c.env.AGENT_DO,
    agentObjectName(c.var.session.user.id, agentId),
  );
  await agent.configure({
    persona: body.persona,
    model: body.model,
    profileOverride: body.profileOverride,
  });
  return c.json({
    ...updated,
    ...(await agent.getConfig()),
    mcpIds: await (await userDo(c)).agentMcpIds(agentId),
    skillIds: await (await userDo(c)).agentSkillIds(agentId),
    localMcpIds: await (await userDo(c)).agentLocalMcpIds(agentId),
  } satisfies AgentDetail);
});

/** 置顶或取消置顶（只改 UserDO 里的目录，不碰 AgentDO）。 */
app.put("/api/agents/:agentId/pin", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, PinAgentRequest);
  if (!body) return badRequest("请求格式不对");
  const agent = await (await userDo(c)).setAgentPinned(c.req.param("agentId"), body.pinned);
  if (!agent) return c.json({ error: "not found" }, 404);
  return c.json(agent satisfies AgentView);
});

/** 删除工作 agent：先从目录里删掉（主 agent 会被拒绝），再清掉它 AgentDO 里的数据。 */
app.delete("/api/agents/:agentId", withAuth, requireSession, async (c) => {
  const agentId = c.req.param("agentId");
  const result = await (await userDo(c)).deleteAgent(agentId);
  if (result === "not_found") return c.json({ error: "not found" }, 404);
  if (result === "primary") return badRequest("主 agent 不能删除");
  if (result === "busy") return badRequest("它还有没做完的任务，先取消或者等它做完");
  const agent = await getAgentByName(
    c.env.AGENT_DO,
    agentObjectName(c.var.session.user.id, agentId),
  );
  // destroy 会结束那个 DO，RPC 这边可能报连接断开，不影响结果。
  await agent.wipe().catch(() => {});
  return c.body(null, 204);
});

app.get("/api/agents/:agentId/memories", withAuth, requireSession, async (c) => {
  const query = MemoryListQuery.safeParse(c.req.query());
  if (!query.success) return badRequest("分页参数不正确");
  const result = await (await userDo(c)).listAgentMemories(
    c.req.param("agentId"),
    query.data.before,
  );
  return result ? c.json(result) : c.json({ message: "找不到这个 agent" }, 404);
});

app.delete("/api/agents/:agentId/memories/:memoryId", withAuth, requireSession, async (c) => {
  const id = MemoryId.safeParse(c.req.param("memoryId"));
  if (!id.success) return badRequest("记忆 ID 不正确");
  const removed = await (await userDo(c)).deleteAgentMemories(c.req.param("agentId"), id.data);
  return removed ? c.body(null, 204) : c.json({ message: "找不到这条记忆" }, 404);
});

app.delete("/api/agents/:agentId/memories", withAuth, requireSession, async (c) => {
  const removed = await (await userDo(c)).deleteAgentMemories(c.req.param("agentId"));
  return removed === null ? c.json({ message: "找不到这个 agent" }, 404) : c.body(null, 204);
});

app.get("/api/agents/:agentId", withAuth, requireSession, async (c) => {
  const agentId = c.req.param("agentId");
  const user = await userDo(c);
  const view = await user.getAgent(agentId);
  if (!view) return c.json({ error: "not found" }, 404);
  const agent = await getAgentByName(
    c.env.AGENT_DO,
    agentObjectName(c.var.session.user.id, agentId),
  );
  return c.json({
    ...view,
    ...(await agent.getConfig()),
    mcpIds: await user.agentMcpIds(agentId),
    skillIds: await user.agentSkillIds(agentId),
    localMcpIds: await user.agentLocalMcpIds(agentId),
  } satisfies AgentDetail);
});

/** 任务详情不依赖全局快照里最近的几十条任务。 */
app.get("/api/agents/:agentId/tasks/:taskId", withAuth, requireSession, async (c) => {
  const task = await (await userDo(c)).taskForAgent(c.req.param("taskId"), c.req.param("agentId"));
  if (!task) return c.json({ message: "找不到这个任务，或执行它的 agent 已被删除" }, 404);
  return c.json(task);
});

/** App 连 WebSocket 前先换一张票据，60 秒内有效。 */
app.post("/api/ws-ticket", withAuth, requireSession, async (c) => {
  if (!c.req.header("Authorization")?.startsWith("Bearer ")) {
    return c.json({ error: "forbidden", message: "WebSocket 票据只供桌面客户端使用" }, 403);
  }
  return c.json(
    (await issueTicket(c.env.BETTER_AUTH_SECRET, c.var.userId)) satisfies SocketTicketResponse,
  );
});

/** 客户端连自己的 UserDO，收全局事件（agent 状态、数据变化）。 */
app.get("/api/me/ws", withAuth, requireSocketUser, async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("需要 WebSocket 连接", 426);
  }
  return (await userDo(c)).fetch(c.req.raw);
});

/** 客户端连某个 agent 的 WebSocket。 */
app.get("/api/agents/:agentId/ws", withAuth, requireSocketUser, async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("需要 WebSocket 连接", 426);
  }
  const agentId = c.req.param("agentId");
  if (!AGENT_ID_PATTERN.test(agentId)) return c.json({ error: "bad agent id" }, 400);
  const name = agentObjectName(c.var.userId, agentId);
  const agent = await getAgentByName(c.env.AGENT_DO, name);
  return agent.fetch(c.req.raw);
});

// ---- Provider：都要登录，数据在当前用户的 UserDO 里 ----

app.get("/api/usage", withAuth, requireSession, async (c) => {
  const parsed = UsageQuery.safeParse(c.req.query());
  if (!parsed.success) return badRequest("日期范围不正确，最多查询一年");
  return c.json(await (await userDo(c)).usageReport(parsed.data));
});

app.get("/api/skills", withAuth, requireSession, async (c) =>
  c.json({ skills: await (await userDo(c)).listSkills() }),
);

app.get("/api/skills/:id", withAuth, requireSession, async (c) => {
  const skill = await (await userDo(c)).getSkill(c.req.param("id"));
  return skill ? c.json(skill) : c.json({ message: "找不到这份 Skill" }, 404);
});

app.post("/api/skills", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, SaveSkillRequest);
  if (!input) return badRequest("请提供有效的 Skill 文档");
  const result = await (await userDo(c)).saveSkill(input.markdown);
  if (!result) return c.json({ message: "Skill 保存失败" }, 500);
  return "inputError" in result ? badRequest(result.inputError) : c.json(result, 201);
});

app.put("/api/skills/:id", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, SaveSkillRequest);
  if (!input) return badRequest("请提供有效的 Skill 文档");
  const result = await (await userDo(c)).saveSkill(input.markdown, c.req.param("id"));
  if (!result) return c.json({ message: "找不到这份 Skill" }, 404);
  return "inputError" in result ? badRequest(result.inputError) : c.json(result);
});

app.patch("/api/skills/:id", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, ToggleSkillRequest);
  if (!input) return badRequest("启停设置不正确");
  const result = await (await userDo(c)).toggleSkill(c.req.param("id"), input.enabled);
  return result ? c.json(result) : c.json({ message: "找不到这份 Skill" }, 404);
});

app.delete("/api/skills/:id", withAuth, requireSession, async (c) => {
  const removed = await (await userDo(c)).removeSkill(c.req.param("id"));
  return removed ? c.body(null, 204) : c.json({ message: "找不到这份 Skill" }, 404);
});

// ---- MCP 连接：归整个应用（设置 → 自定义），agent 的使用权限跟着 agent 保存（mcpIds） ----

app.post("/api/mcp/:id/oauth/start", withAuth, requireSession, async (c) => {
  const id = c.req.param("id");
  const state = newOAuthState();
  const origin =
    c.env.ENVIRONMENT === "local"
      ? "http://localhost:5173"
      : "https://sololab-staging.sololab-server.workers.dev";
  const result = await (await userDo(c)).startMcpOAuth(id, state, origin + MCP_OAUTH_CALLBACK);
  if (!result.authorizationUrl) return badRequest(result.inputError ?? "无法开始 OAuth 授权");
  await saveOAuthState(c.env.DB, state, c.var.session.user.id, id);
  return c.json({ authorizationUrl: result.authorizationUrl });
});

app.get(MCP_OAUTH_CALLBACK, async (c) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  const state = c.req.query("state") ?? "";
  const code = c.req.query("code");
  let complete = false;
  try {
    const pending = await takeOAuthState(c.env.DB, state);
    if (pending && code && code.length <= 8192 && !c.req.query("error")) {
      const owner = await getAgentByName(c.env.USER_DO, pending.user_id);
      complete = await owner.completeMcpOAuth(
        pending.connection_id,
        state,
        code,
        c.req.query("iss"),
      );
    }
  } catch {
    // 回调不回显远端错误或查询参数。
  }
  const title = complete ? "授权完成" : "授权未完成";
  const detail = complete ? "可以关闭这个页面并返回 SoloLab。" : "请返回 SoloLab 重新发起授权。";
  return c.html(
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${title}</title><h1>${title}</h1><p>${detail}</p></html>`,
    complete ? 200 : 400,
  );
});

app.get("/api/local-mcp", withAuth, requireSession, async (c) =>
  c.json({ servers: await (await userDo(c)).listLocalMcp() }),
);

app.get("/api/mcp", withAuth, requireSession, async (c) => {
  return c.json({ connections: await (await userDo(c)).listMcp() });
});
app.post("/api/mcp", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, CreateMcpRequest);
  if (!input) return badRequest("MCP 配置不正确，请检查地址、Token 和请求头");
  const saved = await (await userDo(c)).createMcp(input);
  return "inputError" in saved ? badRequest(saved.inputError) : c.json(saved, 201);
});
app.put("/api/mcp/:id", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, UpdateMcpRequest);
  if (!input) return badRequest("MCP 配置不正确，请检查地址、Token 和请求头");
  const saved = await (await userDo(c)).updateMcp(c.req.param("id"), input);
  if (!saved) return c.json({ message: "找不到这个 MCP 连接" }, 404);
  return "inputError" in saved ? badRequest(saved.inputError) : c.json(saved);
});
app.patch("/api/mcp/:id", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, ToggleMcpRequest);
  if (!input) return badRequest("启停设置不正确");
  const saved = await (await userDo(c)).toggleMcp(c.req.param("id"), input.enabled);
  return saved ? c.json(saved) : c.json({ message: "找不到这个 MCP 连接" }, 404);
});
app.delete("/api/mcp/:id", withAuth, requireSession, async (c) => {
  const removed = await (await userDo(c)).deleteMcp(c.req.param("id"));
  return removed ? c.body(null, 204) : c.json({ message: "找不到这个 MCP 连接" }, 404);
});
app.post("/api/mcp/:id/test", withAuth, requireSession, async (c) => {
  const result = await (await userDo(c)).testMcp(c.req.param("id"));
  return result ? c.json(result) : c.json({ message: "找不到这个 MCP 连接" }, 404);
});
app.get("/api/providers/:providerId/prices", withAuth, requireSession, async (c) => {
  const prices = await (await userDo(c)).modelPrices(c.req.param("providerId"));
  return prices ? c.json({ prices }) : c.json({ message: "找不到这个 Provider" }, 404);
});
app.put("/api/providers/:providerId/prices", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, SaveModelPrice);
  if (!input) return badRequest("模型单价格式不正确");
  const price = await (await userDo(c)).saveModelPrice(c.req.param("providerId"), input);
  return price ? c.json(price) : c.json({ message: "找不到这个 Provider" }, 404);
});
app.delete("/api/providers/:providerId/prices", withAuth, requireSession, async (c) => {
  const model = SaveModelPrice.shape.model.safeParse(c.req.query("model"));
  if (!model.success) return badRequest("缺少模型名称");
  const reset = await (await userDo(c)).resetModelPrice(c.req.param("providerId"), model.data);
  return reset ? c.body(null, 204) : c.json({ message: "找不到这个 Provider" }, 404);
});
app.get("/api/agents/:agentId/budget", withAuth, requireSession, async (c) => {
  const budget = await (await userDo(c)).agentBudget(c.req.param("agentId"));
  return budget ? c.json(budget) : c.json({ message: "找不到这个 agent" }, 404);
});
app.put("/api/agents/:agentId/budget", withAuth, requireSession, async (c) => {
  const input = await readBody(c.req.raw, AgentBudget);
  if (!input) return badRequest("预算格式不正确，上限必须是非负数或留空");
  const budget = await (await userDo(c)).saveAgentBudget(c.req.param("agentId"), input);
  return budget ? c.json(budget) : c.json({ message: "找不到这个 agent" }, 404);
});

/** 按协议里的定义校验请求体。不合格返回 null，路由里回 400。 */
async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<T | null> {
  const parsed = schema.safeParse(await req.json().catch(() => undefined));
  return parsed.success ? parsed.data : null;
}

const badRequest = (message: string) =>
  Response.json({ error: "bad_request", message }, { status: 400 });

/** 当前登录用户的 UserDO。 */
const userDo = (c: Context<AppEnv>) => getAgentByName(c.env.USER_DO, c.var.userId);

app.get("/api/providers", withAuth, requireSession, async (c) => {
  const providers = await (await userDo(c)).listProviders();
  return c.json({ providers } satisfies ProviderListResponse);
});

app.post("/api/providers", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, CreateProviderRequest);
  if (!body) return badRequest("请求格式不对");
  const result = await (await userDo(c)).createProvider(body);
  if ("inputError" in result) return badRequest(result.inputError);
  return c.json(result satisfies ProviderView, 201);
});

/** 测一份还没保存的配置。Key 只在这次请求里用一下，不存。 */
app.post("/api/providers/test", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, TestProviderRequest);
  if (!body) return badRequest("请求格式不对");
  return c.json((await checkProvider(body)) satisfies TestProviderResponse);
});

app.patch("/api/providers/:id", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, UpdateProviderRequest);
  if (!body) return badRequest("请求格式不对");
  const result = await (await userDo(c)).updateProvider(c.req.param("id"), body);
  if (!result) return c.json({ error: "not found" }, 404);
  if ("inputError" in result) return badRequest(result.inputError);
  return c.json(result satisfies ProviderView);
});

app.post("/api/providers/:id/verify-model", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, VerifyProviderModel);
  if (!body) return badRequest("模型格式不对");
  const result = await (await userDo(c)).verifyProviderModel(c.req.param("id"), body.model);
  return result ? c.json(result) : c.json({ message: "找不到这个模型" }, 404);
});

app.put("/api/providers/:id/models", withAuth, requireSession, async (c) => {
  const body = await readBody(c.req.raw, SaveProviderModel);
  if (!body) return badRequest("模型资料格式不对");
  const result = await (await userDo(c)).saveProviderModel(c.req.param("id"), body);
  if (!result) return c.json({ message: "找不到这个服务商" }, 404);
  if ("inputError" in result) return badRequest(result.inputError);
  return c.json(result);
});

app.delete("/api/providers/:id", withAuth, requireSession, async (c) => {
  const deleted = await (await userDo(c)).deleteProvider(c.req.param("id"));
  return deleted ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

app.post("/api/providers/:id/test", withAuth, requireSession, async (c) => {
  const tested = await (await userDo(c)).testProvider(c.req.param("id"));
  if (!tested) return c.json({ error: "not found" }, 404);
  return c.json(tested);
});

/** 只在本地：冒烟脚本拿最近一次发出的验证码。 */
app.get("/api/dev/last-otp", (c) => {
  const otp = readLastOtp(c.req.query("email") ?? "");
  return otp ? c.json({ otp }) : c.json({ error: "not found" }, 404);
});

app.notFound((c) => c.json({ error: "not found" }, 404));

export default app;
