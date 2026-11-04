/**
 * 冒烟测试：连上本地跑着的服务，把主流程走一遍。
 *
 * 用法：先在 apps/server 下 `pnpm dev`，再开一个终端执行 `pnpm smoke`
 * 也可以指定地址：`pnpm smoke http://localhost:8787`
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

// 1. 健康检查
const health = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
check("GET /api/health 返回 ok", health.ok === true && health.d1 === true, health);

// 2. UserDO 能调通
const user = (await (await fetch(`${base}/api/users/smoke-user/ping`)).json()) as Record<
  string,
  unknown
>;
check("UserDO RPC 调用", user.ok === true && user.name === "smoke-user", user);

// 3. 非法 id 被拒绝
const bad = await fetch(`${base}/api/users/${encodeURIComponent("a/b")}/ping`);
check("非法 id 返回 400 或 404", bad.status === 400 || bad.status === 404, bad.status);

// 4. WebSocket：握手 + 心跳
const wsUrl = `${base.replace(/^http/, "ws")}/api/agents/smoke-agent/ws`;
const ws = new WebSocket(wsUrl);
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

console.log(failed === 0 ? "\n全部通过" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
