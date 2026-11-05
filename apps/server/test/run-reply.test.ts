import type { MessagePart, ToolPart } from "@sololab/protocol";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { MAX_STEPS, runReply } from "../src/chat/run-reply.ts";
import { limitOutput, TOOL_OUTPUT_LIMIT, toolsFor } from "../src/tools/index.ts";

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

const ctx = {
  now: () => new Date("2026-11-05T04:00:00Z"),
  listWorkers: async () => [{ id: "w1", name: "研究员", busy: false }],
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
    expect(Object.keys(toolsFor("primary", ctx)).sort()).toEqual(["current_time", "list_agents"]);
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
