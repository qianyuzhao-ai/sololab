import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const token = process.env.CLOUDFLARE_API_TOKEN;
assert(token, "需要 CLOUDFLARE_API_TOKEN（进程环境或 apps/server/.env）");
const model = "@cf/baai/bge-m3";
const memories = [
  "我下周三要去上海出差。",
  "我下周五要去北京参加技术大会。",
  "我住在杭州，平时在家远程办公。",
  "我喜欢简短的中文回答，先说结论。",
  "我不喝咖啡，下午一般喝乌龙茶。",
  "我对花生过敏，点餐时需要避开。",
  "我的猫叫团子，是一只橘猫。",
  "我家的狗叫可乐，是一只柴犬。",
  "SoloLab 用 pnpm 管理依赖，新依赖要锁死版本号。",
  "SoloLab 服务端部署在 Cloudflare Workers。",
  "SoloLab 的 Mac 客户端基于 Tauri，不是 Electron。",
  "API Key 只存密文，接口不能返回明文。",
  "我想等苹果和谷歌登录都接好以后再上生产环境。",
  "我周四下午三点要去看牙医。",
  "我每天早上七点跑步五公里。",
  "我的年度阅读目标是二十四本书。",
  "周报要包含本周进展、遇到的问题和下周计划。",
  "播客视频制作时要保持角色的长相一致。",
  "我买显示器的预算是五千元。",
  "长期记忆只在当前 agent 内使用，不跨 agent 共享。",
];
const queries = [
  { text: "我哪天去上海？", expected: 0 },
  { text: "我去北京是为了做什么？", expected: 1 },
  { text: "给我回复时应该用什么语言、写多长？", expected: 3 },
  { text: "下午帮我点杯饮料，应该选什么？", expected: 4 },
  { text: "订餐时有什么食物一定不能给我吃？", expected: 5 },
  { text: "我养的小猫叫什么名字？", expected: 6 },
  { text: "这个项目装包用什么工具，版本怎么写？", expected: 8 },
  { text: "SoloLab 的桌面应用采用什么技术？", expected: 10 },
  { text: "用户的密钥应该怎么保存？", expected: 11 },
  { text: "我看牙的预约在什么时候？", expected: 13 },
];
async function api(path: string, body?: unknown) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Cloudflare API HTTP ${response.status}`);
  const data = (await response.json()) as { success: boolean; result: unknown };
  assert(data.success, "Cloudflare API 返回 success=false");
  return data.result;
}
let account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!account) {
  const accounts = (await api("/accounts")) as { id: string }[];
  assert(accounts.length === 1, "账号不唯一，请显式设置 CLOUDFLARE_ACCOUNT_ID");
  account = accounts[0]?.id;
}
assert(account, "未找到 Cloudflare 账号");
const result = (await api(`/accounts/${account}/ai/run/${model}`, {
  text: [...memories, ...queries.map((query) => query.text)],
})) as { data: number[][] };
assert(result.data.length === 30, "返回的向量数量不匹配");
assert(
  result.data.every((v) => v.length === 1024 && v.every(Number.isFinite)),
  "向量格式错误",
);
function cosine(a: number[], b: number[]) {
  const dot = a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);
  const norm = (v: number[]) => Math.sqrt(v.reduce((sum, value) => sum + value * value, 0));
  return dot / (norm(a) * norm(b));
}
const rows = queries.map((query, i) => {
  const vector = result.data[memories.length + i];
  assert(vector);
  const top3 = memories
    .map((_, id) => ({ id, score: cosine(vector, result.data[id] ?? []) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  return {
    query: query.text,
    expected: query.expected,
    top3,
    hit: top3.some((r) => r.id === query.expected),
  };
});
console.log(
  JSON.stringify(
    { model, dimensions: 1024, hits: rows.filter((r) => r.hit).length, total: 10, rows },
    null,
    2,
  ),
);
