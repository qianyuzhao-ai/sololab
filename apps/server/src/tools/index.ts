/**
 * agent 能用的工具，按角色给（架构文档第 5 节「工具按角色注入」）。
 *
 * 角色不存在 agent 自己身上：每次生成前问 UserDO（roleOf），
 * 跟 primary_agent_id 一样就是主 agent。以后切换主 agent 时不用改这里。
 */
import type { TaskView } from "@sololab/protocol";
import { type ToolSet, tool } from "ai";
import { z } from "zod";
import { type MemoryToolContext, memoryTools } from "../memory/tools.ts";

export type AgentRole = "primary" | "worker";

/** 这一轮是在跟用户聊（chat），还是在做主 agent 派的任务（task）。 */
export type RunMode = "chat" | "task";

/** UserDO 那边任务操作的结果。出错时 error 是给模型看的原因。 */
export type TaskCallResult = { ok: true; task: TaskView } | { ok: false; error: string };
export type TaskActionResult = { ok: true } | { ok: false; error: string };

/** list_agents 返回的一行。 */
export interface AgentSummary {
  id: string;
  name: string;
  /** 正在回复别的消息（或者以后：正在做任务）。 */
  busy: boolean;
}

/**
 * 工具需要的外部能力，从 AgentDO 传进来；测试里传假的。
 * 任务相关的操作都由 AgentDO 带上「我是谁」再转给 UserDO，模型没法冒充别的 agent。
 */
export interface ToolContext {
  now: () => Date;
  /** 这个用户的工作 agent（不含主 agent 自己）。 */
  listWorkers: () => Promise<AgentSummary[]>;
  /** 主 agent 用 */
  delegate: (input: {
    agentId: string;
    brief: string;
    expectedOutput: string;
  }) => Promise<TaskCallResult>;
  getTask: (taskId: string) => Promise<TaskCallResult>;
  replyTask: (taskId: string, message: string) => Promise<TaskCallResult>;
  cancelTask: (taskId: string) => Promise<TaskCallResult>;
  /** 工作 agent 做任务时用（当前任务由 AgentDO 定，不用模型传 id） */
  askRequester: (question: string) => Promise<TaskActionResult>;
  completeTask: (result: string) => Promise<TaskActionResult>;
}

/** 任务操作失败就抛错，AI SDK 会把它变成工具错误给模型看。 */
function unwrap(r: TaskCallResult): TaskView {
  if (!r.ok) throw new Error(r.error);
  return r.task;
}

/** 给模型看的任务信息（不带时间戳这些）。 */
function taskSummary(t: TaskView) {
  return {
    taskId: t.id,
    agentId: t.toAgentId,
    status: t.status,
    brief: t.brief,
    result: t.result,
    question: t.question,
    error: t.error,
  };
}

/** 工具结果最长给多少字，超了截断，免得一个工具把上下文撑爆。 */
export const TOOL_OUTPUT_LIMIT = 4000;

/** 结果太长就截断，换成一段说明 + 前面的部分。 */
export function limitOutput(output: unknown): unknown {
  const json = JSON.stringify(output ?? null);
  if (json.length <= TOOL_OUTPUT_LIMIT) return output;
  return {
    truncated: true,
    note: `结果太长，只保留前 ${TOOL_OUTPUT_LIMIT} 个字符`,
    head: json.slice(0, TOOL_OUTPUT_LIMIT),
  };
}

function currentTime(ctx: ToolContext) {
  return tool({
    description: "查当前的日期和时间。用户问现在几点、今天几号、星期几时调用。",
    inputSchema: z.object({
      timeZone: z
        .string()
        .optional()
        .describe("IANA 时区，比如 Asia/Shanghai、America/New_York。不填用 Asia/Shanghai"),
    }),
    execute: async ({ timeZone }) => {
      const zone = timeZone || "Asia/Shanghai";
      const now = ctx.now();
      let local: string;
      try {
        local = new Intl.DateTimeFormat("zh-CN", {
          timeZone: zone,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        throw new Error(`不认识的时区：${zone}`);
      }
      return { iso: now.toISOString(), timeZone: zone, local };
    },
  });
}

function listAgents(ctx: ToolContext) {
  return tool({
    description:
      "列出用户的工作 agent：名字和是否正在忙。用户问有哪些 agent，或者你想知道能把活儿交给谁时调用。",
    inputSchema: z.object({}),
    execute: async () => {
      const agents = await ctx.listWorkers();
      return { count: agents.length, agents };
    },
  });
}

function delegate(ctx: ToolContext) {
  return tool({
    description:
      "把一件事交给工作 agent 在后台做。马上返回 taskId，不用等结果；做完、出错或者它有问题时，你会收到【任务通知】。" +
      "brief 要写清楚背景和要求（工作 agent 看不到你和用户的对话），expected_output 写希望交回什么。",
    inputSchema: z.object({
      agent_id: z
        .string()
        .describe("工作 agent 的 id（系统提示词的名单里有，或者用 list_agents 查）"),
      brief: z.string().min(1).max(4000).describe("要做什么，背景和要求写完整"),
      expected_output: z.string().max(1000).describe("希望交回什么，比如「三条要点 + 出处链接」"),
    }),
    execute: async ({ agent_id, brief, expected_output }) => {
      const t = unwrap(
        await ctx.delegate({ agentId: agent_id, brief, expectedOutput: expected_output }),
      );
      return { taskId: t.id, status: t.status, note: "已经交出去了，做完会通知你" };
    },
  });
}

function getTask(ctx: ToolContext) {
  return tool({
    description: "查一个任务现在的状态和结果。",
    inputSchema: z.object({ task_id: z.string() }),
    execute: async ({ task_id }) => taskSummary(unwrap(await ctx.getTask(task_id))),
  });
}

function replyTask(ctx: ToolContext) {
  return tool({
    description: "回答工作 agent 的提问，或者给进行中的任务补充说明。它收到后会接着做。",
    inputSchema: z.object({ task_id: z.string(), message: z.string().min(1).max(4000) }),
    execute: async ({ task_id, message }) =>
      taskSummary(unwrap(await ctx.replyTask(task_id, message))),
  });
}

function cancelTask(ctx: ToolContext) {
  return tool({
    description: "取消一个还没结束的任务。用户说不用做了时调用。",
    inputSchema: z.object({ task_id: z.string() }),
    execute: async ({ task_id }) => taskSummary(unwrap(await ctx.cancelTask(task_id))),
  });
}

function askRequester(ctx: ToolContext) {
  return tool({
    description:
      "缺信息、没法接着做时，向派活的主 agent 提问。问完这一轮就停下，等回复来了会接着做。",
    inputSchema: z.object({ question: z.string().min(1).max(2000) }),
    execute: async ({ question }) => {
      const result = await ctx.askRequester(question);
      if (!result.ok) throw new Error(result.error);
      return { ok: true, note: "问题已经转给主 agent，等回复" };
    },
  });
}

function completeTask(ctx: ToolContext) {
  return tool({
    description:
      "任务做完了，提交结果。result 会原样转给主 agent，要写完整（主 agent 看不到你的过程）。提交后任务结束。",
    inputSchema: z.object({ result: z.string().min(1).max(20_000) }),
    execute: async ({ result }) => {
      const submitted = await ctx.completeTask(result);
      if (!submitted.ok) throw new Error(submitted.error);
      return { ok: true };
    },
  });
}

/** 工作 agent 调了这两个工具，这一轮就该停了。 */
export const TASK_STOP_TOOLS = ["complete_task", "ask_requester"] as const;

/** 给每个工具的 execute 套一层：结果太长就截断。模型和界面拿到的都是截断后的。 */
function withOutputLimit(tools: ToolSet): ToolSet {
  const out: ToolSet = {};
  for (const [name, t] of Object.entries(tools)) {
    const execute = t.execute;
    out[name] = execute
      ? { ...t, execute: async (input, options) => limitOutput(await execute(input, options)) }
      : t;
  }
  return out;
}

/**
 * 按角色和场景返回这一轮能用的工具（架构文档第 5 节）：
 * - 主 agent：list_agents、delegate、get_task、reply_task、cancel_task。
 * - 工作 agent 做任务时：ask_requester、complete_task。跟用户直接聊天时不挂。
 * - 都有：current_time。
 */
export function toolsFor(
  role: AgentRole,
  ctx: ToolContext,
  mode: RunMode = "chat",
  memory?: MemoryToolContext,
): ToolSet {
  const common = { current_time: currentTime(ctx), ...(memory && memoryTools(memory)) };
  if (role === "primary") {
    return withOutputLimit({
      ...common,
      list_agents: listAgents(ctx),
      delegate: delegate(ctx),
      get_task: getTask(ctx),
      reply_task: replyTask(ctx),
      cancel_task: cancelTask(ctx),
    });
  }
  if (mode === "task") {
    return withOutputLimit({
      ...common,
      ask_requester: askRequester(ctx),
      complete_task: completeTask(ctx),
    });
  }
  return withOutputLimit(common);
}

/** 主 agent 系统提示词里的工作 agent 名单和委派说明。 */
export function rosterPrompt(workers: AgentSummary[]): string {
  if (workers.length === 0) {
    return "你是主 agent。用户目前还没有工作 agent；如果用户想把活交出去，提醒他先在「设置 → Agent」里建一个。";
  }
  const lines = workers.map((w) => `- ${w.name}（id: ${w.id}，${w.busy ? "正在忙" : "空闲"}）`);
  return [
    "你是主 agent。下面是用户现在的工作 agent（以这份名单为准，历史消息里出现过的 id 可能已经删掉了），可以用 delegate 把活交给它们在后台做：",
    ...lines,
    "委派时 brief 要写清楚背景和要求，它们看不到你和用户的对话。交出去以后告诉用户一声就行，不用等结果。",
    "收到【任务通知】时：完成了就把结果整理好汇报给用户；它提问了，能答就用 reply_task 回答，答不了就问用户。",
  ].join("\n");
}

/** 工作 agent 做任务时，系统提示词里加的一段。 */
export function taskPrompt(): string {
  return [
    "你正在做主 agent 交给你的任务，任务内容在第一条消息里。",
    "做完必须调用 complete_task，把结果完整写在 result 里（会原样转给主 agent）。",
    "缺信息时调用 ask_requester 提问，然后停下等回复。",
    "你不是在跟用户直接聊天，不要问候，也不要说「还有什么需要」。",
  ].join("\n");
}
