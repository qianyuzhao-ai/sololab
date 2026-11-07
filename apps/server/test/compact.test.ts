import { DatabaseSync } from "node:sqlite";
import { MockLanguageModelV4 } from "ai/test";
import { expect, it, vi } from "vitest";
import { budgetContext, contextBudget } from "../src/chat/budget-context.ts";
import { compactSession } from "../src/chat/compact.ts";
import { ChatStore } from "../src/chat/store.ts";
import { SummaryStore } from "../src/chat/summary-store.ts";
import type { Sql } from "../src/providers/store.ts";
import { createUsageMeter, type UsagePermit } from "../src/usage/meter.ts";
import { UsageOutbox } from "../src/usage/outbox.ts";

function setup(permit?: () => Promise<UsagePermit>) {
  const db = new DatabaseSync(":memory:");
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) =>
    db.prepare(strings.join("?")).all(...(values as never[]))) as Sql;
  const store = new ChatStore(sql);
  const summaries = new SummaryStore(sql);
  const old = store.addUser(`我下周三去上海。${"讨论细节。".repeat(100)}`);
  const input = store.addUser("现在聊聊周报。");
  const reply = store.startAssistant("test-model");
  store.finish(reply.id, { parts: [{ type: "text", text: "好。" }], status: "done", error: null });
  const budget = contextBudget(1000);
  const report = vi.fn(async () => {});
  const outbox = new UsageOutbox(sql);
  const model = new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text", text: "用户下周三去上海。" }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 200, noCache: 200, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 12, text: 12, reasoning: 0 },
      },
      warnings: [],
    },
  });
  const createMeter = () =>
    createUsageMeter({
      agentId: "agent",
      providerId: "provider",
      model: "test-model",
      taskId: null,
      messageId: crypto.randomUUID(),
      outbox,
      permit:
        permit ??
        (async () => ({
          allowed: true,
          agentName: "Agent",
          providerName: "Provider",
          price: null,
        })),
      report,
      check: async () => null,
    });
  return {
    store,
    summaries,
    budget,
    replySeq: reply.seq,
    inputSeq: input.seq,
    model,
    modelId: "test-model",
    createMeter,
    old,
    report,
  };
}

it("生成摘要并计量，下一轮只带摘要和近期消息", async () => {
  const s = setup();
  await compactSession(s);
  const summary = s.summaries.latest(s.store.session);
  expect(summary).toEqual({ upto_seq: s.old.seq, summary: "用户下周三去上海。" });
  expect(s.summaries.latest("another-session")).toBeUndefined();
  expect(s.report).toHaveBeenCalledWith(
    expect.objectContaining({
      usage: expect.objectContaining({ inputTokens: 200, outputTokens: 12 }),
    }),
  );
  const next = budgetContext(
    s.store.newest(summary?.upto_seq ?? 0, Infinity),
    s.budget,
    summary?.summary,
  );
  expect(next.messages[0]).toEqual({
    role: "user",
    content: "【之前对话的摘要】\n用户下周三去上海。",
  });
  expect(JSON.stringify(next.messages)).toContain("现在聊聊周报");
  expect(JSON.stringify(next.messages)).not.toContain("讨论细节");
});

it("模型失败保留原游标，下轮可以重试", async () => {
  const s = setup();
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new Error("offline");
    },
  });
  await expect(compactSession({ ...s, model })).rejects.toThrow("offline");
  expect(s.summaries.latest(s.store.session)).toBeUndefined();
  await compactSession(s);
  expect(s.summaries.latest(s.store.session)?.upto_seq).toBe(s.old.seq);
});

it("一百轮后仍把最早的关键事实和最新一轮放进模型上下文", async () => {
  const s = setup();
  await compactSession(s);
  for (let turn = 2; turn <= 100; turn++) {
    const input = s.store.addUser(`第 ${turn} 轮的其他话题。${"补充细节。".repeat(20)}`);
    const reply = s.store.startAssistant(s.modelId);
    s.store.finish(reply.id, {
      parts: [{ type: "text", text: "收到。" }],
      status: "done",
      error: null,
    });
    await compactSession({ ...s, inputSeq: input.seq, replySeq: reply.seq });
  }
  const summary = s.summaries.latest(s.store.session);
  expect(summary?.upto_seq).toBeGreaterThan(s.old.seq);
  expect(s.model.doGenerateCalls.length).toBeGreaterThan(1);
  expect(JSON.stringify(s.model.doGenerateCalls[1]?.prompt)).toContain("旧摘要");
  expect(JSON.stringify(s.model.doGenerateCalls[1]?.prompt)).toContain("用户下周三去上海。");
  const next = budgetContext(
    s.store.newest(summary?.upto_seq ?? 0, Infinity),
    s.budget,
    summary?.summary,
  );
  expect(JSON.stringify(next.messages)).toContain("用户下周三去上海。");
  expect(JSON.stringify(next.messages)).toContain("第 100 轮");
  expect(JSON.stringify(next.messages)).not.toContain("讨论细节");
});

it("预算不足时不调用模型，原始消息仍可用于上下文", async () => {
  const s = setup(async () => ({
    allowed: false,
    error: { code: "budget_exceeded", detail: "预算已用完" },
  }));
  await compactSession(s);
  expect(s.model.doGenerateCalls).toHaveLength(0);
  expect(s.report).not.toHaveBeenCalled();
  expect(s.summaries.latest(s.store.session)).toBeUndefined();
  expect(budgetContext(s.store.newest(0, Infinity), s.budget).messages).toContainEqual({
    role: "user",
    content: "现在聊聊周报。",
  });
});
