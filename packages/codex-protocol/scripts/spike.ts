/**
 * P2.5 验证：连真的 codex app-server，把 Coding 工作台要用的几条路走一遍。
 *
 * 1. 握手，读登录状态（只打印登录方式和套餐，不打印邮箱）、模型列表、最近的会话数；
 * 2. 在临时 git 目录里开一个不落盘的会话（ephemeral），让它新建文件、跑命令，
 *    审批请求一律同意，看流式事件、diff、审批是不是都按文档来；
 * 3. 再开一轮让它跑 sleep，命令一开始就打断，看能不能停下来。
 *
 * 会消耗 Codex 账号的额度（两轮很短的对话，思考强度设成 low）。
 * 用法：pnpm --filter @sololab/codex-protocol codex:spike
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InitializeResponse, v2 } from "../generated/index.ts";
import { CodexClient } from "../src/client.ts";
import { spawnAppServer } from "../src/node-transport.ts";
import { codexBin, pin } from "./runtime.ts";

const started = Date.now();
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
const log = (message: string) => console.log(`[${elapsed()}] ${message}`);

const stderr: string[] = [];
const client = new CodexClient(
  spawnAppServer({ bin: codexBin, onStderr: (line) => stderr.push(line) }),
  { onProtocolError: (error, raw) => log(`解析失败：${error.message} ${raw.slice(0, 120)}`) },
);

const counts = new Map<string, number>();
client.onAny((n) => counts.set(n.method, (counts.get(n.method) ?? 0) + 1));

const approvals: string[] = [];
client.handle("item/commandExecution/requestApproval", (params) => {
  approvals.push(`命令：${params.command ?? "(无)"}`);
  return { decision: "accept" } satisfies v2.CommandExecutionRequestApprovalResponse;
});
client.handle("item/fileChange/requestApproval", (params) => {
  approvals.push(`改文件：item ${params.itemId}`);
  return { decision: "accept" } satisfies v2.FileChangeRequestApprovalResponse;
});

/** 等某个 turn 结束，返回最终状态。 */
function waitTurn(threadId: string, timeoutMs = 180_000): Promise<v2.Turn> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`等了 ${timeoutMs / 1000} 秒还没结束`));
    }, timeoutMs);
    const off = client.on("turn/completed", (params) => {
      if (params.threadId !== threadId) return;
      clearTimeout(timer);
      off();
      resolve(params.turn);
    });
  });
}

const text = (value: string): v2.UserInput => ({ type: "text", text: value, text_elements: [] });

const workdir = realpathSync(mkdtempSync(join(tmpdir(), "sololab-codex-spike-")));
execFileSync("git", ["init", "-q", workdir]);

try {
  const init = await client.initialize({
    name: "sololab_spike",
    title: "SoloLab 验证脚本",
    version: "0.0.0",
  });
  log(
    `握手成功：${(init as InitializeResponse).userAgent}，系统 ${init.platformOs}（固定版本 ${pin.version}）`,
  );

  const account = await client.request<v2.GetAccountResponse>("account/read", {});
  const kind = account.account
    ? account.account.type === "chatgpt"
      ? `ChatGPT 账号（${account.account.planType}）`
      : account.account.type
    : "未登录";
  log(`登录状态：${kind}，requiresOpenaiAuth=${account.requiresOpenaiAuth}`);

  const models = await client.request<v2.ModelListResponse>("model/list", {});
  const visible = models.data.filter((m) => !m.hidden);
  log(`模型 ${visible.length} 个：${visible.map((m) => m.id).join("、")}`);

  const threads = await client.request<v2.ThreadListResponse>("thread/list", { limit: 5 });
  log(`thread/list 返回 ${threads.data.length} 条（只看数量，不打印内容）`);

  if (!account.account) {
    log("没登录，跳过需要调模型的两轮。登录走 account/login/start。");
  } else {
    const thread = await client.request<v2.ThreadStartResponse>("thread/start", {
      cwd: workdir,
      approvalPolicy: "untrusted",
      sandbox: "workspace-write",
      ephemeral: true,
    });
    const threadId = thread.thread.id;
    log(`开了会话：模型 ${thread.model}，审批 ${JSON.stringify(thread.approvalPolicy)}`);

    // 第一轮：建文件 + 跑命令。
    const itemTypes: string[] = [];
    const offItem = client.on("item/started", (p) => itemTypes.push(p.item.type));
    let lastDiff = "";
    const offDiff = client.on("turn/diff/updated", (p) => {
      lastDiff = p.diff;
    });
    const firstDone = waitTurn(threadId);
    await client.request<v2.TurnStartResponse>("turn/start", {
      threadId,
      effort: "low",
      input: [
        text(
          // 明确要它用改文件的工具（apply_patch），不然它常用 shell 重定向写文件，就测不到改文件的审批和 diff。
          "用你的文件编辑工具（apply_patch）在当前目录新建 hello.txt，内容只有一行 hi，不要用 shell 写文件。然后运行 `cat hello.txt` 确认。别的什么都不要做，最后用一句话说做完了。",
        ),
      ],
    });
    const first = await firstDone;
    offItem();
    offDiff();
    let file = "(没有)";
    try {
      file = readFileSync(join(workdir, "hello.txt"), "utf8").trim();
    } catch {}
    log(`第一轮结束：${first.status}，hello.txt 内容「${file}」`);
    log(`出现过的步骤：${[...new Set(itemTypes)].join("、")}`);
    log(`收到的审批：${approvals.length ? approvals.join("；") : "没有"}`);
    log(`最后一次 diff：${lastDiff ? `${lastDiff.split("\n").length} 行` : "没收到"}`);

    // 第二轮：命令开始后马上打断。
    const secondDone = waitTurn(threadId);
    let turnId = "";
    const offStarted = client.on("turn/started", (p) => {
      if (p.threadId === threadId) turnId = p.turn.id;
    });
    let interruptedAt = 0;
    const offCommand = client.on("item/started", (p) => {
      if (p.item.type !== "commandExecution" || interruptedAt) return;
      interruptedAt = Date.now();
      void client.request("turn/interrupt", { threadId, turnId: p.turnId });
    });
    await client.request<v2.TurnStartResponse>("turn/start", {
      threadId,
      effort: "low",
      input: [text("运行 `sleep 30`，跑完告诉我。")],
    });
    const second = await secondDone;
    offStarted();
    offCommand();
    const stopIn = interruptedAt
      ? `${((Date.now() - interruptedAt) / 1000).toFixed(1)}s`
      : "没打断";
    log(
      `第二轮结束：${second.status}（turn ${turnId ? "已拿到 id" : "没拿到 id"}，打断后 ${stopIn} 停下）`,
    );
  }

  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  log(`收到的通知（方法 × 次数）：${top.map(([m, c]) => `${m}×${c}`).join("，")}`);
} finally {
  client.close();
  rmSync(workdir, { recursive: true, force: true });
  if (stderr.length) log(`app-server stderr 共 ${stderr.length} 行（没打印）`);
}
