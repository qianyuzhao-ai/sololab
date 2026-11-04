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

// 4. 登录后：cookie 和 Bearer 都能用，UserDO 按用户分开
const meCookie = (await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()) as {
  user?: { id?: string; email?: string };
  userDo?: { name?: string };
};
check(
  "用 cookie 调 /api/me → 当前用户，UserDO 名字就是用户 id",
  meCookie.user?.email === email && meCookie.userDo?.name === meCookie.user?.id,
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

// 6. 退出登录：会话作废
const signOut = await post("/api/auth/sign-out", {}, { cookie });
const afterOut = await fetch(`${base}/api/me`, { headers: { cookie } });
check("退出登录后 cookie 失效 → 401", signOut.ok && afterOut.status === 401, {
  signOut: signOut.status,
  me: afterOut.status,
});

console.log(failed === 0 ? "\n全部通过" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
