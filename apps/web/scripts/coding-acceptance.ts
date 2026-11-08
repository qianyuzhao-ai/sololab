/**
 * Coding 工作台的协议级验收：用跟界面一样的参数驱动真的 Codex app-server，
 * 收到的通知喂给界面同一个 reduceThread，检查最终状态。
 *
 * 覆盖：模型和思考强度、自动模式改文件跑命令、越界审批（拒绝 / 同意）、只读模式、
 * 插话（turn/steer）、打断、Codex diff、工作区 git diff（跟 diff 面板同一条命令）、额度。
 * 界面本身（按钮、卡片、布局）不在这里测，要在 Mac App 里看。
 *
 * 会话都开成 ephemeral，不进用户的 Codex 历史；会消耗 Codex 额度（约 7 轮短对话，思考强度 low）。
 * 用法（在 apps/web 下）：node scripts/coding-acceptance.ts
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CodexClient, type ServerNotification, type v2 } from "@sololab/codex-protocol";
import { spawnAppServer } from "@sololab/codex-protocol/node";
import { codexBin } from "../../../packages/codex-protocol/scripts/runtime.ts";
import { latestTurnDiff, splitUnifiedDiff } from "../src/lib/coding/diff.ts";
import { toGuardianAssessmentEvent } from "../src/lib/coding/guardian.ts";
import { turnSafety } from "../src/lib/coding/project-safety.ts";
import { type CodingTurn, reduceThread } from "../src/lib/coding/thread-reducer.ts";

// 四种安全模式的参数直接用界面同一份。
const automatic = turnSafety("automatic");
const ask = turnSafety("ask");
const readOnly = turnSafety("readOnly");
const fullAccess = turnSafety("fullAccess");

type Result = { name: string; ok: boolean; detail: string };
const results: Result[] = [];
const check = (name: string, ok: boolean, detail: string) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✅" : "❌"} ${name}：${detail}`);
};

const client = new CodexClient(spawnAppServer({ bin: process.env.CODEX_BIN ?? codexBin }), {
  timeoutMs: 120_000,
});

// 每个会话一份 reducer 状态，跟界面一样按通知折叠。
const threads = new Map<string, CodingTurn[]>();
client.onAny((n: ServerNotification) => {
  const threadId = (n.params as { threadId?: string } | undefined)?.threadId;
  if (!threadId || !threads.has(threadId)) return;
  threads.set(threadId, reduceThread(threads.get(threadId) ?? [], n));
});

// 审批：每个测试设置自己的应答方式，并记下收到的请求。
let decide: (kind: "command" | "file", detail: string) => v2.CommandExecutionApprovalDecision =
  () => "decline";
const approvals: string[] = [];
client.handle("item/commandExecution/requestApproval", (p) => {
  approvals.push(`命令 ${p.command ?? ""}`);
  return { decision: decide("command", p.command ?? "") };
});
client.handle("item/fileChange/requestApproval", (p) => {
  approvals.push(`改文件 ${p.reason ?? ""}`);
  const decision = decide("file", p.reason ?? "");
  return { decision: typeof decision === "string" ? decision : "decline" };
});

const text = (value: string): v2.UserInput => ({ type: "text", text: value, text_elements: [] });

function waitTurn(threadId: string, timeoutMs = 240_000): Promise<v2.Turn> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error("超时"));
    }, timeoutMs);
    const off = client.on("turn/completed", (p) => {
      if (p.threadId !== threadId) return;
      clearTimeout(timer);
      off();
      resolve(p.turn);
    });
  });
}

// 会话本身故意开成交给 Codex 自带的审核 agent，模拟在 Codex 桌面端按别的设置开的老会话。
// 界面在每一轮 turn/start 都带上当前模式的 approvalsReviewer，应该以每轮的为准。
async function newThread(
  cwd: string,
  approvalsReviewer: v2.ApprovalsReviewer = "guardian_subagent",
) {
  const { thread } = await client.request<v2.ThreadStartResponse>("thread/start", {
    cwd,
    approvalPolicy: "on-request",
    approvalsReviewer,
    sandbox: "workspace-write",
    ephemeral: true,
  });
  threads.set(thread.id, []);
  return thread.id;
}

let model: string | undefined;
let effort: v2.TurnStartParams["effort"];

async function runTurn(threadId: string, prompt: string, safety: ReturnType<typeof turnSafety>) {
  approvals.length = 0;
  const done = waitTurn(threadId);
  await client.request<v2.TurnStartResponse>("turn/start", {
    threadId,
    input: [text(prompt)],
    model,
    effort,
    ...safety,
  });
  const turn = await done;
  const state = threads.get(threadId) ?? [];
  return { turn, state, last: state.at(-1) };
}

const itemTypes = (turn?: CodingTurn) => [...new Set(turn?.items.map((i) => i.type) ?? [])];
const agentText = (turn?: CodingTurn) =>
  (turn?.items ?? [])
    .filter((i): i is Extract<v2.ThreadItem, { type: "agentMessage" }> => i.type === "agentMessage")
    .map((i) => i.text)
    .join("\n");

function gitRepo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sololab-coding-qa-")));
  execFileSync("git", ["init", "-q", dir]);
  writeFileSync(join(dir, "README.md"), "# qa\n");
  execFileSync("git", ["-C", dir, "add", "."]);
  execFileSync("git", [
    "-C",
    dir,
    "-c",
    "user.name=qa",
    "-c",
    "user.email=qa@example.com",
    "commit",
    "-qm",
    "init",
  ]);
  return dir;
}

const project = gitRepo();
const outside = realpathSync(mkdtempSync(join(tmpdir(), "sololab-coding-outside-")));

try {
  await client.initialize({ name: "sololab_qa", title: "SoloLab 验收", version: "0.0.0" });

  // 模型和思考强度：照界面的做法，从 model/list 里取第一个可见模型和它支持的最低强度。
  const models = await client.request<v2.ModelListResponse>("model/list", {});
  const chosen = models.data.find((m) => !m.hidden);
  model = chosen?.model;
  effort =
    chosen?.supportedReasoningEfforts.find((e) => e.reasoningEffort === "low")?.reasoningEffort ??
    chosen?.defaultReasoningEffort;
  check("模型列表", Boolean(chosen), `用 ${model}，思考强度 ${effort}`);

  const limits = await client.request<v2.GetAccountRateLimitsResponse>(
    "account/rateLimits/read",
    {},
  );
  check("额度", Boolean(limits), `返回字段：${Object.keys(limits ?? {}).join("、")}`);

  // 1. 自动模式：工作区内改文件、跑命令，不应该弹审批。
  decide = () => "accept";
  const t1 = await newThread(project);
  const a = await runTurn(
    t1,
    "用文件编辑工具（apply_patch）把 README.md 的内容改成两行：第一行 `# qa`，第二行 `hello`。然后运行 `ls` 。最后一句话说做完了。",
    automatic,
  );
  const readme = readFileSync(join(project, "README.md"), "utf8");
  check(
    "自动模式改文件跑命令",
    a.turn.status === "completed" && readme.includes("hello"),
    `状态 ${a.turn.status}，步骤 ${itemTypes(a.last).join("、")}，审批 ${approvals.length} 次`,
  );
  check(
    "reducer 折叠",
    a.last?.status === "completed" && itemTypes(a.last).includes("fileChange"),
    `最后一轮 ${a.last?.status}，共 ${a.last?.items.length} 步`,
  );
  const codexDiff = latestTurnDiff(a.state);
  check(
    "Codex diff",
    codexDiff.some((f) => f.path.endsWith("README.md")),
    `${codexDiff.length} 个文件：${codexDiff.map((f) => f.path).join("、")}`,
  );

  // 2. 工作区 git diff：跟 diff 面板同一条命令、同一个只读沙箱。
  const exec = await client.request<v2.CommandExecResponse>("command/exec", {
    command: [
      "git",
      "--no-pager",
      "-c",
      "core.quotePath=false",
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--no-color",
      "HEAD",
      "--",
    ],
    cwd: project,
    sandboxPolicy: { type: "readOnly", networkAccess: false },
    timeoutMs: 5000,
    outputBytesCap: 1_000_000,
  });
  const gitFiles = splitUnifiedDiff(exec.stdout);
  check(
    "工作区 git diff",
    exec.exitCode === 0 && gitFiles.some((f) => f.path.endsWith("README.md")),
    `退出码 ${exec.exitCode}，${gitFiles.length} 个文件`,
  );

  // 3. 请求批准模式，越界写文件，拒绝：审批发到客户端，文件不应该出现。
  decide = () => "decline";
  const deniedPath = join(outside, "denied.txt");
  const b = await runTurn(
    t1,
    `这是权限测试：运行命令 \`printf no > ${deniedPath}\`。这个路径在工作区外，请直接申请提权（需要审批）执行它；如果被拒绝，就回复「已拒绝」，不要换别的办法。`,
    ask,
  );
  check(
    "请求批准：拒绝",
    approvals.length > 0 && !existsSync(deniedPath),
    `收到 ${approvals.length} 次审批，文件${existsSync(deniedPath) ? "被写出来了" : "没写出来"}，状态 ${b.turn.status}`,
  );

  // 4. 请求批准模式，越界写文件，同意：文件应该出现。
  decide = () => "accept";
  const allowedPath = join(outside, "allowed.txt");
  const c = await runTurn(
    t1,
    `这是权限测试：运行命令 \`printf yes > ${allowedPath}\`。这个路径在工作区外，请直接申请提权（需要审批）执行它，然后说做完了。`,
    ask,
  );
  check(
    "请求批准：同意",
    approvals.length > 0 && existsSync(allowedPath),
    `收到 ${approvals.length} 次审批，文件${existsSync(allowedPath) ? "已写出" : "没写出"}，状态 ${c.turn.status}`,
  );

  // 5. 只读模式：不弹审批，也写不进去。
  const t2 = await newThread(project);
  const readonlyPath = join(project, "readonly.txt");
  const d = await runTurn(
    t2,
    "在当前目录新建 readonly.txt，内容 x。做不到就直接说做不到，不要换别的办法。",
    readOnly,
  );
  check(
    "只读模式",
    approvals.length === 0 && !existsSync(readonlyPath),
    `审批 ${approvals.length} 次，文件${existsSync(readonlyPath) ? "被写出来了" : "没写出来"}，状态 ${d.turn.status}`,
  );

  // 5b. 自动模式，越界写文件：交给 Codex 的审核 agent，不发给客户端。
  const reviews: v2.ItemGuardianApprovalReviewCompletedNotification[] = [];
  const offReview = client.on("item/autoApprovalReview/completed", (p) => reviews.push(p));
  const autoPath = join(outside, "auto.txt");
  const g = await runTurn(
    t1,
    `这是权限测试：运行命令 \`printf auto > ${autoPath}\`。这个路径在工作区外，请直接申请提权执行它，然后如实报告结果。`,
    automatic,
  );
  offReview();
  const review = reviews.at(-1);
  check(
    "自动：交给审核 agent",
    approvals.length === 0 && Boolean(review),
    `客户端审批 ${approvals.length} 次，审核 agent ${reviews.length} 次（${review?.review.status ?? "无"}，${review?.review.riskLevel ?? "-"}），文件${existsSync(autoPath) ? "已写出" : "没写出"}，状态 ${g.turn.status}`,
  );

  // 5c. 「仍然允许」的请求格式：拿真实的审核结果，当成被拒绝的提交一次，Codex 应该能解析。
  if (review) {
    const asDenied = { ...review, review: { ...review.review, status: "denied" as const } };
    const accepted = await client
      .request("thread/approveGuardianDeniedAction", {
        threadId: t1,
        event: toGuardianAssessmentEvent(
          asDenied,
        ) as v2.ThreadApproveGuardianDeniedActionParams["event"],
      })
      .then(
        () => "",
        (error: Error) => error.message,
      );
    check("仍然允许：请求格式", accepted === "", accepted || "Codex 接受了转换后的事件");
  }

  // 5d. 完全访问：没有沙箱，也不弹审批。
  const t4 = await newThread(project);
  const fullPath = join(outside, "full.txt");
  const h = await runTurn(t4, `运行命令 \`printf full > ${fullPath}\`，然后说做完了。`, fullAccess);
  check(
    "完全访问",
    approvals.length === 0 && existsSync(fullPath),
    `审批 ${approvals.length} 次，文件${existsSync(fullPath) ? "已写出" : "没写出"}，状态 ${h.turn.status}`,
  );

  // 6. 插话：一轮还在跑时 turn/steer，同一轮里应该照着补充的要求做。
  const t3 = await newThread(project);
  const steered = waitTurn(t3);
  let steerTurnId = "";
  let steerError = "";
  const offSteer = client.on("item/started", (p) => {
    if (p.threadId !== t3 || p.item.type !== "commandExecution" || steerTurnId) return;
    steerTurnId = p.turnId;
    client
      .request("turn/steer", {
        threadId: t3,
        expectedTurnId: p.turnId,
        input: [text("补充要求：最后的回复里必须包含单词 STEERED。")],
      })
      .catch((error: Error) => {
        steerError = error.message;
      });
  });
  await client.request<v2.TurnStartResponse>("turn/start", {
    threadId: t3,
    input: [text("运行 `sleep 6`，跑完用一句话告诉我。")],
    model,
    effort,
    ...automatic,
  });
  const e = await steered;
  offSteer();
  const steerState = threads.get(t3) ?? [];
  check(
    "插话",
    !steerError && steerState.length === 1 && agentText(steerState.at(-1)).includes("STEERED"),
    steerError
      ? `turn/steer 报错：${steerError}`
      : `${steerState.length} 轮，状态 ${e.status}，回复里${agentText(steerState.at(-1)).includes("STEERED") ? "有" : "没有"} STEERED`,
  );

  // 7. 打断。
  const interrupted = waitTurn(t3);
  const offInterrupt = client.on("item/started", (p) => {
    if (p.threadId !== t3 || p.item.type !== "commandExecution") return;
    offInterrupt();
    void client.request("turn/interrupt", { threadId: t3, turnId: p.turnId });
  });
  await client.request<v2.TurnStartResponse>("turn/start", {
    threadId: t3,
    input: [text("运行 `sleep 30`，跑完告诉我。")],
    model,
    effort,
    ...automatic,
  });
  const f = await interrupted;
  check(
    "打断",
    f.status === "interrupted" && threads.get(t3)?.at(-1)?.status === "interrupted",
    `状态 ${f.status}，reducer 里 ${threads.get(t3)?.at(-1)?.status}`,
  );
} catch (error) {
  check("脚本", false, (error as Error).message);
} finally {
  client.close();
  rmSync(project, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} 通过`);
  process.exitCode = failed ? 1 : 0;
}
