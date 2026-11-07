/**
 * P2 第 0 块 V2 补充：几个 Workers AI 嵌入模型的中文检索效果对比（单模型验证见 chinese-embeddings.ts）。
 *
 * 20 条中文记忆、15 个问法（后 5 个更难），看每个问法的正确答案是否排在前 3。
 * 走 Cloudflare REST API，需要 apps/server/.env 里的 CLOUDFLARE_API_TOKEN 和 CLOUDFLARE_ACCOUNT_ID。
 * 用法（在 apps/server 下）：node --env-file=.env scripts/spikes/compare-embeddings.ts
 * 只是验证脚本，不进主代码。
 */

const memories = [
  "用户下周三要去上海出差，住在静安区",
  "用户对花生过敏，点外卖要避开",
  "用户的猫叫年糕，是一只橘猫",
  "用户喜欢回答先给结论，再讲理由",
  "SoloLab 的服务端部署在 Cloudflare Workers 上",
  "用户的周报每周五下午五点前要交给老板",
  "用户在学日语，目标是明年考 N2",
  "用户的生日是 3 月 14 日",
  "项目里 TypeScript 先不要升到 7",
  "用户早上习惯喝美式咖啡，不加糖",
  "用户的车是一辆白色的 Model 3",
  "用户的妈妈住在杭州，每个月回去一次",
  "用户不喜欢开会超过半小时",
  "用户在用 Figma 做设计稿，变量按 shadcn 命名",
  "用户每周二和周四晚上去健身房",
  "用户的护照明年 6 月到期，需要提前续",
  "用户偏好用中文交流，代码注释也用中文",
  "用户最近在读《置身事内》",
  "用户的办公电脑是 M4 的 MacBook Pro",
  "用户打算年底换一个更大的显示器",
];

/** 问法 → 正确答案在 memories 里的下标。问法故意不跟原文用同样的词。 */
const queries: [string, number][] = [
  ["我哪天出差？", 0],
  ["我有什么东西不能吃？", 1],
  ["我家宠物叫什么", 2],
  ["跟我说话时应该怎么组织答案", 3],
  ["周报什么时候截止", 5],
  ["我在准备什么考试", 6],
  ["我平时喝什么饮料", 9],
  ["我的证件有没有快过期的", 15],
  ["我健身是哪几天", 14],
  ["我用的是什么电脑", 18],
  // 下面 5 个更难：要靠意思联想，字面几乎不重合
  ["我下个月要回哪个城市看家人", 11],
  ["给我订个早餐，注意什么", 1],
  ["约会议的话时长怎么安排", 12],
  ["我的工作代码有哪些版本限制", 8],
  ["我最近在看什么书", 17],
];

const models = [
  "@cf/baai/bge-m3",
  "@cf/qwen/qwen3-embedding-0.6b",
  "@cf/google/embeddinggemma-300m",
  "@cf/baai/bge-base-en-v1.5",
];

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) throw new Error("缺 CLOUDFLARE_ACCOUNT_ID 或 CLOUDFLARE_API_TOKEN");

async function embed(model: string, text: string[]): Promise<number[][]> {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    },
  );
  const body = (await res.json()) as {
    success: boolean;
    errors?: { message: string }[];
    result?: { data?: number[][]; response?: number[][] };
  };
  if (!body.success)
    throw new Error(body.errors?.map((e) => e.message).join("; ") ?? `HTTP ${res.status}`);
  const data = body.result?.data ?? body.result?.response;
  if (!data) throw new Error(`返回里没有向量：${JSON.stringify(body.result).slice(0, 200)}`);
  return data;
}

const cosine = (a: number[], b: number[]) => {
  let dot = 0;
  let na = 0;
  let nb = 0;
  a.forEach((x, i) => {
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  });
  return dot / Math.sqrt(na * nb);
};

for (const model of models) {
  try {
    const started = Date.now();
    const docs = await embed(model, memories);
    const qs = await embed(
      model,
      queries.map(([q]) => q),
    );
    let top1 = 0;
    let top3 = 0;
    let margin = 0;
    const misses: string[] = [];
    queries.forEach(([q, answer], i) => {
      const query = qs[i] ?? [];
      const scores = docs.map((d) => cosine(query, d));
      const ranked = scores
        .map((s, j) => ({ j, s }))
        .sort((x, y) => y.s - x.s)
        .map((r) => r.j);
      const rank = ranked.indexOf(answer);
      const bestWrong = Math.max(...scores.filter((_, j) => j !== answer));
      margin += (scores[answer] ?? 0) - bestWrong;
      if (rank === 0) top1++;
      if (rank < 3) top3++;
      else misses.push(`「${q}」→ 排第 ${rank + 1}，前 1 是「${memories[ranked[0] ?? 0]}」`);
    });
    console.log(
      `${model}：维度 ${docs[0]?.length ?? 0}，前 1 命中 ${top1}/${queries.length}，前 3 命中 ${top3}/${queries.length}，平均间隔 ${(margin / queries.length).toFixed(3)}，耗时 ${Date.now() - started}ms`,
    );
    for (const m of misses) console.log(`  没进前 3：${m}`);
  } catch (e) {
    console.log(`${model}：失败（${(e as Error).message}）`);
  }
}
