/**
 * agent 能用的工具，按角色给（架构文档第 5 节「工具按角色注入」）。
 *
 * 角色不存在 agent 自己身上：每次生成前问 UserDO（roleOf），
 * 跟 primary_agent_id 一样就是主 agent。以后切换主 agent 时不用改这里。
 */
import { type ToolSet, tool } from "ai";
import { z } from "zod";

export type AgentRole = "primary" | "worker";

/** list_agents 返回的一行。 */
export interface AgentSummary {
  id: string;
  name: string;
  /** 正在回复别的消息（或者以后：正在做任务）。 */
  busy: boolean;
}

/** 工具需要的外部能力，从 AgentDO 传进来；测试里传假的。 */
export interface ToolContext {
  now: () => Date;
  /** 这个用户的工作 agent（不含主 agent 自己）。 */
  listWorkers: () => Promise<AgentSummary[]>;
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

/** 按角色返回这一轮能用的工具。 */
export function toolsFor(role: AgentRole, ctx: ToolContext): ToolSet {
  const common = { current_time: currentTime(ctx) };
  if (role === "primary") return withOutputLimit({ ...common, list_agents: listAgents(ctx) });
  return withOutputLimit(common);
}
