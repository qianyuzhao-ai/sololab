/**
 * 冒烟测试：连上本地跑着的服务，把主流程走一遍。
 *
 * 用法：先在 apps/server 下 `pnpm db:migrate`、`pnpm dev`，再开一个终端执行 `pnpm smoke`
 * 也可以指定地址：`pnpm smoke http://localhost:8787`
 *
 * 要用到只在本地开放的 /api/dev/last-otp 拿验证码，所以只能对本地跑。
 */
import {
  decodeServerMessage,
  encodeMessage,
  messageText,
  PROTOCOL_VERSION,
  type ServerMessage,
} from "@sololab/protocol";

const base = process.argv[2] ?? "http://localhost:8787";
let failed = 0;

function check(name: string, pass: boolean, detail?: unknown): void {
  console.log(`${pass ? "✅" : "❌"} ${name}${pass ? "" : `  →  ${JSON.stringify(detail)}`}`);
  if (!pass) failed++;
}

/** Better Auth 会核对 Origin，脚本里装成从网页发出的请求。 */
async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, ...headers },
    body: JSON.stringify(body),
  });
}

// 1. 健康检查
const health = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
check("GET /api/health 返回 ok", health.ok === true && health.d1 === true, health);

// 2. 没登录：接口和 WebSocket 都进不去
const anon = await fetch(`${base}/api/me`);
check("没登录调 /api/me → 401", anon.status === 401, anon.status);
const anonTask = await fetch(`${base}/api/agents/missing/tasks/missing`);
check("没登录查任务 → 401", anonTask.status === 401, anonTask.status);
const usageDate = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const usagePath = `/api/usage?from=${usageDate}&to=${usageDate}`;
check("没登录查用量 → 401", (await fetch(`${base}${usagePath}`)).status === 401);

const wsBase = `${base.replace(/^http/, "ws")}/api/agents/smoke-agent/ws`;
const anonWs = await new Promise<boolean>((resolve) => {
  const s = new WebSocket(wsBase);
  s.addEventListener("open", () => {
    s.close();
    resolve(false);
  });
  s.addEventListener("error", () => resolve(true));
});
check("没登录连 WebSocket → 被拒绝", anonWs);

// 3. 邮箱验证码登录
const email = `smoke-${Date.now()}@example.com`;
const sent = await post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
if (sent.status === 429) {
  console.log("❌ 发送验证码被限流：同一个 IP 一分钟最多发 3 次。等一分钟再跑。");
  process.exit(1);
}
check("发送验证码", sent.ok, sent.status);

const otpRes = (await (
  await fetch(`${base}/api/dev/last-otp?email=${encodeURIComponent(email)}`)
).json()) as { otp?: string };
const otp = otpRes.otp ?? "";
check("本地拿到 6 位验证码", /^\d{6}$/.test(otp), otpRes);

const wrongCode = otp === "000000" ? "111111" : "000000";
const wrong = await post("/api/auth/sign-in/email-otp", { email, otp: wrongCode });
const wrongBody = (await wrong.json()) as { code?: string };
check("验证码不对 → 拒绝", !wrong.ok && wrongBody.code === "INVALID_OTP", wrongBody);

const signIn = await post("/api/auth/sign-in/email-otp", { email, otp });
const signInBody = (await signIn.json()) as { token?: string; user?: { email?: string } };
const cookie = signIn.headers
  .getSetCookie()
  .map((c) => c.split(";")[0])
  .join("; ");
const bearer = signIn.headers.get("set-auth-token") ?? signInBody.token ?? "";
check("验证码正确 → 登录成功", signIn.ok && signInBody.user?.email === email, signInBody);
check("网页拿到会话 cookie，App 拿到 Bearer token", cookie.length > 0 && bearer.length > 0, {
  cookie: cookie.length,
  bearer: bearer.length,
});

// 4. 登录后：cookie 和 Bearer 都能用
const meCookie = (await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()) as {
  user?: { id?: string; email?: string };
  onboarding?: { hasProvider?: boolean; primaryAgentId?: string | null };
};
check(
  "用 cookie 调 /api/me → 当前用户，新用户引导还没开始",
  meCookie.user?.email === email &&
    meCookie.onboarding?.hasProvider === false &&
    meCookie.onboarding?.primaryAgentId === null,
  meCookie,
);

const meBearer = await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${bearer}` } });
check("用 Bearer 调 /api/me → 200", meBearer.status === 200, meBearer.status);

// 5. WebSocket：带上会话，握手 + 心跳
const ws = new WebSocket(wsBase, { headers: { authorization: `Bearer ${bearer}` } } as never);
const inbox: ServerMessage[] = [];
let waiter: (() => void) | undefined;
let foreign = 0; // 收到的非协议消息数量

ws.addEventListener("message", (e) => {
  const r = decodeServerMessage(String(e.data));
  if (r.ok) inbox.push(r.message);
  else {
    foreign++;
    console.log("   （收到非协议消息）", String(e.data).slice(0, 80));
  }
  waiter?.();
});

async function next(timeoutMs = 3000): Promise<ServerMessage | undefined> {
  if (inbox.length === 0) {
    await new Promise<void>((resolve) => {
      waiter = resolve;
      setTimeout(resolve, timeoutMs);
    });
  }
  return inbox.shift();
}

await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve);
  ws.addEventListener("error", reject);
});

ws.send(encodeMessage({ type: "ping", id: "early", sentAt: Date.now() }));
const early = await next();
check(
  "握手前 ping → handshake_required",
  early?.type === "error" && early.code === "handshake_required",
  early,
);

ws.send(
  encodeMessage({ type: "hello", protocol: PROTOCOL_VERSION, app: "web", appVersion: "smoke" }),
);
const ok = await next();
check("hello → hello_ok", ok?.type === "hello_ok" && ok.protocol === PROTOCOL_VERSION, ok);

const sentAt = Date.now();
ws.send(encodeMessage({ type: "ping", id: "p1", sentAt }));
const pong = await next();
check("ping → pong", pong?.type === "pong" && pong.id === "p1" && pong.sentAt === sentAt, pong);

ws.send("{oops");
const err = await next();
check("坏 JSON → bad_message", err?.type === "error" && err.code === "bad_message", err);

ws.send(JSON.stringify({ type: "from_the_future" }));
const ignored = await next(500);
check("握手后不认识的类型 → 忽略", ignored === undefined, ignored);

check("全程没收到协议以外的消息（比如 SDK 自己的）", foreign === 0, foreign);
ws.close();

// 5b. Mac App：跨源只放行 tauri://localhost；WebSocket 用票据登录
const desktopOrigin = "tauri://localhost";
const preflight = await fetch(`${base}/api/me`, {
  method: "OPTIONS",
  headers: {
    origin: desktopOrigin,
    "access-control-request-method": "GET",
    "access-control-request-headers": "authorization",
  },
});
check(
  "App 的预检请求放行，允许带 Authorization",
  preflight.headers.get("access-control-allow-origin") === desktopOrigin &&
    (preflight.headers.get("access-control-allow-headers") ?? "").includes("authorization"),
  Object.fromEntries(preflight.headers),
);
const evilPreflight = await fetch(`${base}/api/me`, {
  method: "OPTIONS",
  headers: { origin: "https://evil.example.com", "access-control-request-method": "GET" },
});
check(
  "别的来源不放行跨源",
  !evilPreflight.headers.get("access-control-allow-origin"),
  evilPreflight.headers.get("access-control-allow-origin"),
);
const meDesktop = await fetch(`${base}/api/me`, {
  headers: { origin: desktopOrigin, authorization: `Bearer ${bearer}` },
});
check(
  "App 跨源用 Bearer 调 /api/me → 200，并能读到登录 token 的响应头",
  meDesktop.status === 200 &&
    (meDesktop.headers.get("access-control-expose-headers") ?? "").includes("set-auth-token"),
  { status: meDesktop.status, expose: meDesktop.headers.get("access-control-expose-headers") },
);
const anonTicket = await post("/api/ws-ticket", {});
check("没登录换不到票据 → 401", anonTicket.status === 401, anonTicket.status);
const ticketRes = await fetch(`${base}/api/ws-ticket`, {
  method: "POST",
  headers: { origin: desktopOrigin, authorization: `Bearer ${bearer}` },
});
const ticketBody = (await ticketRes.json()) as { ticket?: string; expiresAt?: number };
check(
  "用 Bearer 换到 WebSocket 票据，60 秒左右过期",
  ticketRes.status === 200 &&
    typeof ticketBody.ticket === "string" &&
    Math.abs((ticketBody.expiresAt ?? 0) - Date.now() - 60_000) < 10_000,
  ticketBody,
);
/** 用票据连 WebSocket，看能不能握手成功。 */
async function ticketHello(path: string, ticket: string): Promise<string> {
  return new Promise((resolve) => {
    const s = new WebSocket(
      `${base.replace(/^http/, "ws")}${path}?ticket=${encodeURIComponent(ticket)}`,
    );
    const done = (r: string) => {
      resolve(r);
      s.close();
    };
    s.addEventListener("open", () =>
      s.send(
        encodeMessage({
          type: "hello",
          protocol: PROTOCOL_VERSION,
          app: "macos",
          appVersion: "smoke",
        }),
      ),
    );
    s.addEventListener("message", (e) => {
      const r = decodeServerMessage(String(e.data));
      done(r.ok ? r.message.type : "bad");
    });
    s.addEventListener("error", () => done("error"));
    s.addEventListener("close", () => done("closed"));
    setTimeout(() => done("timeout"), 3000);
  });
}
const ticket = ticketBody.ticket ?? "";
check(
  "带票据连 agent 的 WebSocket → hello_ok",
  (await ticketHello("/api/agents/smoke-agent/ws", ticket)) === "hello_ok",
);
check(
  "同一张票据在有效期内也能连 UserDO（重连用）",
  (await ticketHello("/api/me/ws", ticket)) === "hello_ok",
);
const [ticketPayload] = ticket.split(".");
check(
  "改过签名的票据连不上",
  (await ticketHello("/api/agents/smoke-agent/ws", `${ticketPayload}.AAAA`)) !== "hello_ok",
);

// 6. Provider：增删改查，Key 只进不出
async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { cookie, origin: base, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  // biome-ignore lint/suspicious/noExplicitAny: 冒烟脚本里随手读返回的字段，不值得为每个接口写类型
  return { status: res.status, text, json: text ? (JSON.parse(text) as Record<string, any>) : {} };
}

const anonProviders = await fetch(`${base}/api/providers`);
check("没登录调 /api/providers → 401", anonProviders.status === 401, anonProviders.status);

const empty = await api("GET", "/api/providers");
check("新用户没有 Provider", empty.json.providers?.length === 0, empty.json);

const fakeKey = ["s", "k-smoke-not-a-real-key-wxyz"].join("");
const badUrl = await api("POST", "/api/providers", {
  kind: "openai_compatible",
  baseUrl: "http://relay.example.com/v1",
  apiKey: fakeKey,
});
check("中转站地址不是 https → 400", badUrl.status === 400, badUrl.json);

const unsaved = await api("POST", "/api/providers/test", {
  kind: "openai_compatible",
  baseUrl: "http://relay.example.com/v1",
  apiKey: fakeKey,
});
check(
  "测试未保存的配置：地址不对 → bad_base_url",
  unsaved.json.error === "bad_base_url",
  unsaved.json,
);

const first = await api("POST", "/api/providers", { kind: "deepseek", apiKey: fakeKey });
check(
  "新加 DeepSeek → 201，只返回 sk-…wxyz，自动成为默认",
  first.status === 201 && first.json.keyHint === "sk-…wxyz" && first.json.isDefault === true,
  first.json,
);
check("返回里没有明文 Key", !first.text.includes("not-a-real-key"), first.text.slice(0, 120));
const prices = await api("GET", `/api/providers/${first.json.id}/prices`);
check(
  "官方价格包含 DeepSeek 当前模型",
  prices.json.prices?.some((p: { model: string }) => p.model === "deepseek-flash"),
);
const priceInput = {
  model: "smoke-price",
  currency: "CNY",
  input: 1,
  output: 2,
  cacheRead: null,
  cacheWrite: null,
};
const savedPrice = await api("PUT", `/api/providers/${first.json.id}/prices`, priceInput);
check(
  "模型自定义单价保存",
  savedPrice.json.currency === "CNY" &&
    savedPrice.json.input === 1 &&
    savedPrice.json.source === "manual",
);
const resetPrice = await api("DELETE", `/api/providers/${first.json.id}/prices?model=smoke-price`);
check("模型单价恢复默认", resetPrice.status === 204);
check(
  "假 Key 去连真的 DeepSeek → 测试失败（Key 不对或连不上）",
  first.json.status === "failed" && ["unauthorized", "unreachable"].includes(first.json.lastError),
  { status: first.json.status, lastError: first.json.lastError },
);

const second = await api("POST", "/api/providers", { kind: "openai", apiKey: fakeKey });
check("再加一个 → 不是默认", second.status === 201 && second.json.isDefault === false, second.json);

const renamed = await api("PATCH", `/api/providers/${second.json.id}`, {
  name: "我的 OpenAI",
  isDefault: true,
});
const afterSwitch = await api("GET", "/api/providers");
const flags = (afterSwitch.json.providers as { id: string; isDefault: boolean }[]).map(
  (p) => p.isDefault,
);
check(
  "改名 + 设为默认 → 原来的默认自动取消",
  renamed.json.name === "我的 OpenAI" && flags.join() === "false,true",
  flags,
);

const removed = await api("DELETE", `/api/providers/${second.json.id}`);
const afterDelete = await api("GET", "/api/providers");
check(
  "删掉默认的 → 剩下的接班成默认",
  removed.status === 204 && afterDelete.json.providers?.[0]?.isDefault === true,
  afterDelete.json,
);

const missing = await api("DELETE", `/api/providers/${second.json.id}`);
check("删不存在的 → 404", missing.status === 404, missing.status);

// 7. 引导：关于你、创建主 agent
const savedProfile = await api("PUT", "/api/profile", {
  name: "Smoke",
  background: "冒烟测试",
  preferences: "",
});
const readProfile = await api("GET", "/api/profile");
check("「关于你」存进去读得回来", readProfile.json.name === "Smoke", {
  put: savedProfile.status,
  get: readProfile.json,
});

const providerId = first.json.id as string;
const badAgent = await api("POST", "/api/agents", {
  name: "管家",
  color: "purple",
  persona: "",
  model: { providerId: "not-mine", model: "deepseek-chat" },
});
check("选了不存在的 Provider → 400", badAgent.status === 400, badAgent.json);

const mainAgent = await api("POST", "/api/agents", {
  name: "管家",
  color: "purple",
  persona: "温和、靠谱，说话简洁。",
  model: { providerId, model: "deepseek-chat" },
});
check(
  "第一个 agent → 201，自动成为主 agent",
  mainAgent.status === 201 && mainAgent.json.isPrimary === true,
  mainAgent.json,
);

const detail = await api("GET", `/api/agents/${mainAgent.json.id}`);
check(
  "agent 详情里有人格和模型（写进了它自己的 AgentDO）",
  detail.json.persona === "温和、靠谱，说话简洁。" && detail.json.model?.providerId === providerId,
  detail.json,
);

const worker = await api("POST", "/api/agents", {
  name: "写作助手",
  color: "blue",
  persona: "",
  model: { providerId, model: "deepseek-chat" },
});
check("第二个 agent → 不是主 agent", worker.json.isPrimary === false, worker.json);
// MCP 连接归整个应用（设置 → 自定义），agent 的使用权限跟着 agent 保存（mcpIds）
const mcpRoot = "/api/mcp";
const mcpSecret = "smoke-mcp-secret-1234";
const mcpBody = {
  name: "测试连接",
  url: "https://mcp.example.com/mcp",
  transport: "http",
  enabled: false,
  auth: { type: "bearer", token: mcpSecret },
};
check("未登录读取 MCP → 401", (await fetch(`${base}${mcpRoot}`)).status === 401);
const mcpCreated = await api("POST", mcpRoot, mcpBody);
check(
  "MCP 配置保存，响应没有 Token，默认谁都不能用",
  mcpCreated.status === 201 &&
    !mcpCreated.text.includes(mcpSecret) &&
    mcpCreated.json.credentialHint === "…1234" &&
    Array.isArray(mcpCreated.json.agentIds) &&
    mcpCreated.json.agentIds.length === 0,
  mcpCreated.json,
);
const mcpId = mcpCreated.json.id as string;
const { auth: _mcpAuth, ...mcpFields } = mcpBody;
const mcpEdited = await api("PUT", `${mcpRoot}/${mcpId}`, { ...mcpFields, name: "改名连接" });
check(
  "编辑 MCP 可保留凭证",
  mcpEdited.status === 200 &&
    mcpEdited.json.credentialHint === "…1234" &&
    mcpEdited.json.name === "改名连接",
);
const movedMcp = await api("PUT", `${mcpRoot}/${mcpId}`, {
  ...mcpFields,
  url: "https://other.example.com/mcp",
});
check("MCP 改地址不自动转发旧凭证", movedMcp.status === 400);
check(
  "旧的按 agent 管理的接口已经没了",
  (await api("GET", `/api/agents/${worker.json.id}/mcp`)).status === 404,
);

// 给工作 agent 勾上这个连接
const workerDetail = (await api("GET", `/api/agents/${worker.json.id}`)).json;
const workerUpdate = {
  name: workerDetail.name,
  color: workerDetail.color,
  persona: workerDetail.persona,
  model: workerDetail.model,
  profileOverride: workerDetail.profileOverride,
};
const badGrant = await api("PUT", `/api/agents/${worker.json.id}`, {
  ...workerUpdate,
  mcpIds: ["not-mine"],
});
check("给 agent 勾不存在的 MCP → 400", badGrant.status === 400, badGrant.json);
const granted = await api("PUT", `/api/agents/${worker.json.id}`, {
  ...workerUpdate,
  mcpIds: [mcpId],
});
const mcpAfterGrant = (await api("GET", mcpRoot)).json.connections.find(
  (c: { id: string }) => c.id === mcpId,
);
check(
  "勾上以后：agent 详情里有 mcpIds，连接上有 agentIds",
  granted.status === 200 &&
    JSON.stringify(granted.json.mcpIds) === JSON.stringify([mcpId]) &&
    JSON.stringify(mcpAfterGrant?.agentIds) === JSON.stringify([worker.json.id]),
  { granted: granted.json, mcpAfterGrant },
);
const mainDetail = (await api("GET", `/api/agents/${mainAgent.json.id}`)).json;
check("别的 agent 没有被顺带授权", mainDetail.mcpIds?.length === 0, mainDetail.mcpIds);

const mcpRemoved = await api("DELETE", `${mcpRoot}/${mcpId}`);
const workerAfterRemove = (await api("GET", `/api/agents/${worker.json.id}`)).json;
check(
  "删除 MCP 连接：agent 对它的权限一起删掉",
  mcpRemoved.status === 204 && workerAfterRemove.mcpIds?.length === 0,
  workerAfterRemove.mcpIds,
);

const done = await api("GET", "/api/me");
check(
  "引导状态：有 Provider、填了关于你、主 agent 是第一个",
  done.json.onboarding?.hasProvider === true &&
    done.json.onboarding?.hasProfile === true &&
    done.json.onboarding?.primaryAgentId === mainAgent.json.id,
  done.json.onboarding,
);

// 修改、删除 agent（另建一个临时的，删掉它，不影响后面用到的两个）
const temp = await api("POST", "/api/agents", {
  name: "临时",
  color: "green",
  persona: "",
  model: { providerId, model: "deepseek-chat" },
});
const override = { name: "QY", background: "", preferences: "给出处" };
const edited = await api("PUT", `/api/agents/${temp.json.id}`, {
  name: "研究员",
  color: "pink",
  persona: "严谨",
  model: { providerId, model: "deepseek-chat" },
  profileOverride: override,
  mcpIds: [],
});
check(
  "PUT 修改 agent → 名字、颜色、人格、单独的「关于你」都改了",
  edited.status === 200 &&
    edited.json.name === "研究员" &&
    edited.json.color === "pink" &&
    edited.json.persona === "严谨" &&
    JSON.stringify(edited.json.profileOverride) === JSON.stringify(override),
  edited.json,
);
const cleared = await api("PUT", `/api/agents/${temp.json.id}`, {
  name: "研究员",
  color: "pink",
  persona: "严谨",
  model: { providerId, model: "deepseek-chat" },
  profileOverride: null,
  mcpIds: [],
});
check(
  "单独的「关于你」传 null → 恢复用默认的",
  cleared.json.profileOverride === null,
  cleared.json,
);
const delMain = await api("DELETE", `/api/agents/${mainAgent.json.id}`);
check("删主 agent → 400", delMain.status === 400, delMain.json);
const delTemp = await api("DELETE", `/api/agents/${temp.json.id}`);
const afterDel = await api("GET", `/api/agents/${temp.json.id}`);
const listAfterDel = await api("GET", "/api/agents");
check(
  "删工作 agent → 204，详情 404，列表里没了",
  delTemp.status === 204 &&
    afterDel.status === 404 &&
    !listAfterDel.json.agents.some((a: { id: string }) => a.id === temp.json.id),
  { delTemp: delTemp.status, afterDel: afterDel.status },
);

// 8. 对话：用上面那个假 Key 的 agent，走一遍协议（不花钱：真的 DeepSeek 会回 401）
const chatWs = new WebSocket(`${base.replace(/^http/, "ws")}/api/agents/${mainAgent.json.id}/ws`, {
  headers: { authorization: `Bearer ${bearer}` },
} as never);
const chatInbox: ServerMessage[] = [];
let chatWaiter: (() => void) | undefined;
chatWs.addEventListener("message", (e) => {
  const r = decodeServerMessage(String(e.data));
  if (r.ok) chatInbox.push(r.message);
  chatWaiter?.();
});
await new Promise((resolve, reject) => {
  chatWs.addEventListener("open", resolve);
  chatWs.addEventListener("error", reject);
});
/** 等到收到某种类型的消息（中间的其他消息留在 chatInbox 里）。 */
async function waitFor<T extends ServerMessage["type"]>(type: T, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const i = chatInbox.findIndex((m) => m.type === type);
    if (i >= 0) return chatInbox.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
    await new Promise<void>((resolve) => {
      chatWaiter = resolve;
      setTimeout(resolve, 500);
    });
  }
  return undefined;
}

chatWs.send(
  encodeMessage({ type: "hello", protocol: PROTOCOL_VERSION, app: "web", appVersion: "smoke" }),
);
await waitFor("hello_ok");
chatWs.send(encodeMessage({ type: "chat.sync", afterSeq: 0 }));
const emptyHistory = await waitFor("chat.history");
check("新 agent 的 chat.sync → 空的历史", emptyHistory?.messages.length === 0, emptyHistory);
const missingTask = await fetch(`${base}/api/agents/${mainAgent.json.id}/tasks/missing`, {
  headers: { authorization: `Bearer ${bearer}` },
});
check("不存在的任务详情 → 404", missingTask.status === 404, missingTask.status);
chatWs.send(encodeMessage({ type: "chat.sync", sessionId: "missing", afterSeq: 0 }));
const missingTaskHistory = await waitFor("chat.history");
check(
  "不存在的任务会话 → 明确报错，不返回其他会话",
  missingTaskHistory?.sessionId === "missing" &&
    !!missingTaskHistory.error &&
    missingTaskHistory.messages.length === 0,
  missingTaskHistory,
);

/** 再开一条连接（模拟另一个标签页 / 设备），握手好，带自己的收件箱。 */
async function connect(path: string) {
  const ws = new WebSocket(`${base.replace(/^http/, "ws")}${path}`, {
    headers: { authorization: `Bearer ${bearer}` },
  } as never);
  const inbox: ServerMessage[] = [];
  ws.addEventListener("message", (e) => {
    const r = decodeServerMessage(String(e.data));
    if (r.ok) inbox.push(r.message);
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  async function wait<T extends ServerMessage["type"]>(
    type: T,
    match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true,
    timeoutMs = 20_000,
  ) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const i = inbox.findIndex(
        (m) => m.type === type && match(m as Extract<ServerMessage, { type: T }>),
      );
      if (i >= 0) return inbox.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
      await new Promise((r) => setTimeout(r, 100));
    }
    return undefined;
  }
  ws.send(
    encodeMessage({ type: "hello", protocol: PROTOCOL_VERSION, app: "web", appVersion: "smoke" }),
  );
  await wait("hello_ok");
  return { ws, wait };
}

// 第二个标签页连同一个 agent；再开一条到 UserDO 的事件连接
const otherTab = await connect(`/api/agents/${mainAgent.json.id}/ws`);
const userEvents = await connect("/api/me/ws");
userEvents.ws.send(encodeMessage({ type: "user.sync" }));
const snapshot = await userEvents.wait("user.snapshot");
check(
  "UserDO 连接：user.sync → 每个 agent 的状态都是空闲，还没有任务",
  snapshot?.agents.length === 2 &&
    snapshot.agents.every((a) => !a.busy) &&
    Array.isArray(snapshot.tasks) &&
    snapshot.tasks.length === 0,
  snapshot,
);

chatWs.send(encodeMessage({ type: "chat.send", clientId: "c1", text: "你好" }));
const userEcho = await waitFor("chat.message");
const replyStart = await waitFor("chat.message");
check(
  "chat.send → 先回显用户消息，再出现一条正在生成的回复",
  userEcho?.message.role === "user" &&
    messageText(userEcho.message) === "你好" &&
    replyStart?.message.role === "assistant" &&
    replyStart.message.status === "streaming",
  { userEcho, replyStart },
);
const doneMsg = await waitFor("chat.done");
const otherEcho = await otherTab.wait("chat.message", (m) => m.message.role === "user");
const otherDone = await otherTab.wait("chat.done");
check(
  "另一个标签页也收到了这条消息和回复的结束",
  (otherEcho ? messageText(otherEcho.message) : "") === "你好" &&
    otherDone?.messageId === replyStart?.message.id,
  { otherEcho, otherDone },
);
const busyEvent = await userEvents.wait("user.activity", (m) => m.activity.busy);
const idleEvent = await userEvents.wait("user.activity", (m) => !m.activity.busy);
check(
  "UserDO 连接：先收到「正在回复」，再收到「回复完了」，带预览",
  busyEvent?.activity.agentId === mainAgent.json.id && idleEvent?.activity.preview?.text === "你好",
  { busyEvent, idleEvent },
);
otherTab.ws.close();
userEvents.ws.close();

check(
  "假 Key → 回复以出错结束，原因是 Key 不对或连不上",
  doneMsg?.status === "error" &&
    ["unauthorized", "unreachable"].includes(doneMsg.error?.code ?? ""),
  doneMsg,
);

chatWs.send(encodeMessage({ type: "chat.sync", afterSeq: 0 }));
const fullHistory = await waitFor("chat.history");
const [firstMsg, secondMsg] = fullHistory?.messages ?? [];
check(
  "再 sync 一次 → 两条消息都存下来了，seq 递增，回复是 error",
  fullHistory?.messages.length === 2 &&
    !!firstMsg &&
    !!secondMsg &&
    firstMsg.seq < secondMsg.seq &&
    secondMsg.status === "error",
  fullHistory?.messages.map((m) => [m.seq, m.role, m.status]),
);

chatWs.send(encodeMessage({ type: "chat.retry" }));
const removedReply = await waitFor("chat.removed");
const retried = await waitFor("chat.message");
await waitFor("chat.done");
check(
  "chat.retry → 删掉旧回复，重新生成一条",
  removedReply?.messageId === replyStart?.message.id && retried?.message.role === "assistant",
  { removedReply, retried: retried?.message.id },
);
chatWs.close();

const budgetPath = `/api/agents/${worker.json.id}/budget`;
const budget = await api("GET", budgetPath);
check(
  "预算默认无上限",
  budget.json.budget?.task.tokens === null &&
    budget.json.budget?.month.tokens === null &&
    budget.json.budget?.month.amount === null,
);
const zeroBudget = await api("PUT", budgetPath, {
  ...budget.json.budget,
  month: { tokens: 0, amount: null, currency: "USD" },
});
check("填写零上限保存为限制，不变成无限制", zeroBudget.json.budget?.month.tokens === 0);
const budgetChat = await connect(`/api/agents/${worker.json.id}/ws`);
budgetChat.ws.send(
  encodeMessage({
    type: "chat.send",
    clientId: "budget-check",
    text: "这个请求应在模型调用前被拦截",
  }),
);
const denied = await budgetChat.wait("chat.done");
check(
  "零预算在调用前拦截",
  denied?.status === "error" && denied.error?.code === "budget_exceeded",
  denied,
);
budgetChat.ws.close();
const clearedBudget = await api("PUT", budgetPath, budget.json.budget);
const usageReport = await api("GET", usagePath);
check(
  "清空预算仍能查询用量，失败调用也有记录",
  clearedBudget.json.budget?.month.tokens === null &&
    usageReport.status === 200 &&
    usageReport.json.rows?.some((r: { calls: number }) => r.calls > 0),
);
const invalidRange = await api("GET", "/api/usage?from=2026-11-05&to=2026-11-01");
check("倒序日期返回 400", invalidRange.status === 400);

// 9. 退出登录：会话作废
const signOut = await post("/api/auth/sign-out", {}, { cookie });
const afterOut = await fetch(`${base}/api/me`, { headers: { cookie } });
check("退出登录后 cookie 失效 → 401", signOut.ok && afterOut.status === 401, {
  signOut: signOut.status,
  me: afterOut.status,
});

console.log(failed === 0 ? "\n全部通过" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
