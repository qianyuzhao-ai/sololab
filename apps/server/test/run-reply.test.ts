import type { MessagePart, ToolPart } from "@sololab/protocol";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { MAX_STEPS, runReply } from "../src/chat/run-reply.ts";
import {
  limitOutput,
  rosterPrompt,
  type TaskCallResult,
  TOOL_OUTPUT_LIMIT,
  type ToolContext,
  toolsFor,
} from "../src/tools/index.ts";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

type Chunk = Record<string, unknown>;

/** 一步的模型输出：一串文字，然后可能调一个工具。 */
function step(opts: {
  text?: string;
  reasoning?: string;
  call?: { id: string; name: string; input: unknown };
}) {
  const chunks: Chunk[] = [{ type: "stream-start", warnings: [] }];
  if (opts.reasoning) {
    chunks.push(
      { type: "reasoning-start", id: "r" },
      { type: "reasoning-delta", id: "r", delta: opts.reasoning },
      { type: "reasoning-end", id: "r" },
    );
  }
  if (opts.text) {
    chunks.push(
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: opts.text },
      { type: "text-end", id: "t" },
    );
  }
  if (opts.call) {
    chunks.push({
      type: "tool-call",
      toolCallId: opts.call.id,
      toolName: opts.call.name,
      input: JSON.stringify(opts.call.input),
    });
  }
  chunks.push({
    type: "finish",
    finishReason: { unified: opts.call ? "tool-calls" : "stop", raw: undefined },
    usage,
  });
  return chunks;
}

/** 按顺序一步一步吐出预先写好的输出。 */
function scripted(steps: Chunk[][]) {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const chunks = steps[Math.min(i++, steps.length - 1)] ?? [];
      return { stream: convertArrayToReadableStream(chunks as never[]) };
    },
  });
}

const notUsed = async (): Promise<TaskCallResult> => ({ ok: false, error: "测试里没用到" });
const ctx: ToolContext = {
  now: () => new Date("2026-11-05T04:00:00Z"),
  listWorkers: async () => [{ id: "w1", name: "研究员", busy: false }],
  delegate: notUsed,
  getTask: notUsed,
  replyTask: notUsed,
  cancelTask: notUsed,
  askRequester: notUsed,
  completeTask: notUsed,
};

async function run(model: MockLanguageModelV4, tools = toolsFor("primary", ctx)) {
  const events: string[] = [];
  const toolEvents: ToolPart[] = [];
  let lastParts: MessagePart[] = [];
  const result = await runReply({
    model,
    messages: [{ role: "user", content: "现在几点" }],
    tools,
    abortSignal: new AbortController().signal,
    onDelta: (kind, text, parts) => {
      events.push(`${kind}:${text}`);
      lastParts = parts;
    },
    onTool: (part, parts) => {
      toolEvents.push(part);
      lastParts = parts;
    },
  });
  return { result, events, toolEvents, lastParts };
}

describe("生成一条回复", () => {
  it("预算在第一次调用前拦截，不会请求模型", async () => {
    const model = scripted([step({ text: "不应出现" })]);
    const result = await runReply({
      model,
      messages: [{ role: "user", content: "测试预算" }],
      abortSignal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
      beforeStep: async () => ({ code: "budget_exceeded", detail: "本月上限" }),
    });
    expect(model.doStreamCalls).toHaveLength(0);
    expect(result.error).toEqual({ code: "budget_exceeded", detail: "本月上限" });
  });
  it("每步结算，超限后停止后续调用且保留已返回用量", async () => {
    const model = scripted([
      step({ call: { id: "c", name: "current_time", input: {} } }),
      step({ text: "不能再调用" }),
    ]);
    const settled: unknown[] = [];
    const result = await runReply({
      model,
      messages: [{ role: "user", content: "测试预算" }],
      tools: toolsFor("primary", ctx),
      abortSignal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
      afterStep: async (n, u) => {
        settled.push([n, u]);
        return { code: "budget_exceeded", detail: "任务超限" };
      },
    });
    expect(model.doStreamCalls).toHaveLength(1);
    expect(settled).toHaveLength(1);
    expect(result.usage).toMatchObject({ totalTokens: 15 });
    expect(result.error?.code).toBe("budget_exceeded");
  });
  it("用量结算失败不会被 SDK 吞掉后继续调用", async () => {
    const model = scripted([
      step({ call: { id: "c", name: "current_time", input: {} } }),
      step({ text: "不能再调用" }),
    ]);
    const result = await runReply({
      model,
      messages: [{ role: "user", content: "测试预算" }],
      tools: toolsFor("primary", ctx),
      abortSignal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
      afterStep: async () => {
        throw Error("模拟上报失败");
      },
    });
    expect(model.doStreamCalls).toHaveLength(1);
    expect(result.error?.detail).toContain("结算失败");
  });
  it("调工具 → 拿到结果 → 接着回答，片段按顺序排", async () => {
    const { result, toolEvents, lastParts } = await run(
      scripted([
        step({
          reasoning: "要查时间",
          text: "我查一下。",
          call: { id: "c1", name: "current_time", input: { timeZone: "Asia/Shanghai" } },
        }),
        step({ text: "现在是中午 12 点。" }),
      ]),
    );
    expect(result.error).toBeNull();
    expect(result.parts.map((p) => p.type)).toEqual(["reasoning", "text", "tool", "text"]);
    expect(toolEvents.map((t) => t.state)).toEqual(["running", "done"]);
    const done = result.parts[2] as ToolPart;
    expect(done.output).toMatchObject({
      timeZone: "Asia/Shanghai",
      iso: "2026-11-05T04:00:00.000Z",
    });
    // 回调里给的最后一份片段跟最终结果一样（AgentDO 用它当实时状态）
    expect(lastParts).toEqual(result.parts);
  });

  it("工具出错：片段标成 error，模型接着说", async () => {
    const { result } = await run(
      scripted([
        step({ call: { id: "c1", name: "current_time", input: { timeZone: "火星/基地" } } }),
        step({ text: "时区不对。" }),
      ]),
    );
    expect(result.parts[0]).toMatchObject({ type: "tool", state: "error" });
    expect((result.parts[0] as ToolPart).error).toContain("火星/基地");
    expect(result.parts[1]).toEqual({ type: "text", text: "时区不对。" });
  });

  it("一直调工具停不下来：最多走 MAX_STEPS 步", async () => {
    const model = scripted([step({ call: { id: "loop", name: "current_time", input: {} } })]);
    const { result } = await run(model);
    expect(model.doStreamCalls.length).toBe(MAX_STEPS);
    expect(result.error).toBeNull();
  });

  it("工作 agent 没有 list_agents；主 agent 有", async () => {
    expect(Object.keys(toolsFor("worker", ctx))).toEqual(["current_time"]);
    expect(Object.keys(toolsFor("primary", ctx)).sort()).toEqual([
      "cancel_task",
      "current_time",
      "delegate",
      "get_task",
      "list_agents",
      "reply_task",
    ]);
    const { result } = await run(
      scripted([
        step({ call: { id: "c", name: "list_agents", input: {} } }),
        step({ text: "有一个。" }),
      ]),
    );
    expect((result.parts[0] as ToolPart).output).toEqual({
      count: 1,
      agents: [{ id: "w1", name: "研究员", busy: false }],
    });
  });
});

describe("工具耗时", () => {
  it("从开始调用到有结果的时间记在片段上", async () => {
    let t = 1000;
    const result = await runReply({
      model: scripted([
        step({ call: { id: "c1", name: "current_time", input: {} } }),
        step({ text: "好了" }),
      ]),
      messages: [{ role: "user", content: "几点" }],
      tools: toolsFor("worker", ctx),
      abortSignal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
      now: () => (t += 250),
    });
    expect((result.parts[0] as ToolPart).durationMs).toBe(250);
  });
});

describe("工具结果截断", () => {
  it("短的原样，长的截断并说明", () => {
    expect(limitOutput({ a: 1 })).toEqual({ a: 1 });
    const long = limitOutput("x".repeat(TOOL_OUTPUT_LIMIT * 2)) as {
      truncated: boolean;
      head: string;
    };
    expect(long.truncated).toBe(true);
    expect(long.head.length).toBe(TOOL_OUTPUT_LIMIT);
  });
});

describe("委派", () => {
  const task = {
    id: "t1",
    fromAgentId: "main",
    toAgentId: "w1",
    brief: "查 DO 计费",
    expectedOutput: "",
    status: "running" as const,
    result: null,
    question: null,
    error: null,
    createdAt: 0,
    updatedAt: 0,
  };

  it("主 agent 调 delegate：参数原样转给 UserDO，返回 taskId", async () => {
    const calls: unknown[] = [];
    const tools = toolsFor("primary", {
      ...ctx,
      delegate: async (input) => {
        calls.push(input);
        return { ok: true, task };
      },
    });
    const { result } = await run(
      scripted([
        step({
          call: {
            id: "c",
            name: "delegate",
            input: { agent_id: "w1", brief: "查 DO 计费", expected_output: "要点" },
          },
        }),
        step({ text: "交给研究员了。" }),
      ]),
      tools,
    );
    expect(calls).toEqual([{ agentId: "w1", brief: "查 DO 计费", expectedOutput: "要点" }]);
    expect((result.parts[0] as ToolPart).output).toMatchObject({ taskId: "t1" });
  });

  it("UserDO 拒绝时（比如超过上限），模型看到的是工具错误", async () => {
    const tools = toolsFor("primary", {
      ...ctx,
      delegate: async () => ({ ok: false, error: "同时进行的任务最多 3 个" }),
    });
    const { result } = await run(
      scripted([
        step({
          call: {
            id: "c",
            name: "delegate",
            input: { agent_id: "w1", brief: "x", expected_output: "" },
          },
        }),
        step({ text: "现在派不了。" }),
      ]),
      tools,
    );
    expect(result.parts[0]).toMatchObject({ state: "error", error: "同时进行的任务最多 3 个" });
  });

  it("工作 agent 做任务时有 ask_requester / complete_task；调了 complete_task 这一轮就停", async () => {
    expect(Object.keys(toolsFor("worker", ctx, "task")).sort()).toEqual([
      "ask_requester",
      "complete_task",
      "current_time",
    ]);
    const done: string[] = [];
    const model = scripted([
      step({ call: { id: "c", name: "complete_task", input: { result: "按请求计费" } } }),
      step({ text: "不该走到这一步" }),
    ]);
    const result = await runReply({
      model,
      messages: [{ role: "user", content: "任务：查 DO 计费" }],
      tools: toolsFor(
        "worker",
        {
          ...ctx,
          completeTask: async (r) => {
            done.push(r);
            return { ok: true, task: { ...task, status: "done", result: r } };
          },
        },
        "task",
      ),
      stopAfterTools: ["complete_task", "ask_requester"],
      abortSignal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
    });
    expect(done).toEqual(["按请求计费"]);
    expect(model.doStreamCalls.length).toBe(1);
    expect(result.parts.map((p) => p.type)).toEqual(["tool"]);
  });
});

describe("提示词", () => {
  it("主 agent 的名单：有就列出来，没有就提醒先建", () => {
    expect(rosterPrompt([{ id: "w1", name: "研究员", busy: true }])).toContain(
      "研究员（id: w1，正在忙）",
    );
    expect(rosterPrompt([])).toContain("还没有工作 agent");
  });
});

describe("估算用的输入和输出", () => {
  it("每一步调用前拿到要发出去的内容，收到的输出也会转出来", async () => {
    const prompts: string[] = [];
    const outputs: string[] = [];
    await runReply({
      model: scripted([
        step({ call: { id: "c1", name: "current_time", input: { timeZone: "Asia/Shanghai" } } }),
        step({ text: "现在中午。" }),
      ]),
      system: "你是管家",
      messages: [{ role: "user", content: "现在几点" }],
      tools: toolsFor("worker", ctx),
      abortSignal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
      beforeStep: async (_step, prompt) => {
        prompts.push(prompt);
        return null;
      },
      onOutput: (text) => outputs.push(text),
    });
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain("现在几点");
    expect(prompts[0]).toContain("current_time");
    // 第二步带上了第一步的工具调用和结果，所以更长
    expect((prompts[1] ?? "").length).toBeGreaterThan((prompts[0] ?? "").length);
    expect(outputs.join("")).toContain("Asia/Shanghai");
    expect(outputs.join("")).toContain("现在中午。");
  });
});
