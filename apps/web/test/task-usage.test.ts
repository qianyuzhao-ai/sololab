import type { ChatMessage } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { applyChatEvent, EMPTY_CHAT } from "../src/lib/chat-state.ts";
import { taskUsage } from "../src/lib/task-usage.ts";

const reply = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "r",
  seq: 1,
  sessionId: "task-1",
  role: "assistant",
  parts: [],
  status: "done",
  error: null,
  model: "test",
  createdAt: 0,
  usage: { inputTokens: 20, outputTokens: 5, totalTokens: 25 },
  ...over,
});

describe("任务用量", () => {
  it("反问后的多轮累计，只算该任务的模型回复", () => {
    const result = taskUsage(
      [
        reply(),
        reply({ id: "r2" }),
        reply({ role: "user" }),
        reply({ sessionId: "main" }),
        reply({ sessionId: "other" }),
      ],
      "task-1",
    );
    expect(result.counts).toEqual({
      inputTokens: { value: 40, partial: false },
      outputTokens: { value: 10, partial: false },
      totalTokens: { value: 50, partial: false },
    });
  });
  it("历史缺失、失败和取消没有用量时显示统计不完整", () => {
    const result = taskUsage(
      [
        reply(),
        reply({ usage: undefined, status: "error" }),
        reply({ usage: null, status: "stopped" }),
      ],
      "task-1",
    );
    expect(result.counts.totalTokens).toEqual({ value: 25, partial: true });
    expect(taskUsage([reply({ usage: null })], "task-1").counts.inputTokens.value).toBeNull();
    expect(taskUsage([], "task-1").counts.totalTokens.value).toBeNull();
  });
  it("部分指标缺失与真实的零分开；生成中的一轮等待结算", () => {
    const result = taskUsage(
      [
        reply({ usage: { inputTokens: 0, outputTokens: null, totalTokens: null } }),
        reply({ status: "streaming", usage: null }),
      ],
      "task-1",
    );
    expect(result.counts.inputTokens).toEqual({ value: 0, partial: false });
    expect(result.counts.outputTokens).toEqual({ value: null, partial: true });
    expect(result.pending).toBe(true);
  });
  it("实时结束和重连历史覆盖得到相同用量，不重复累加", () => {
    let state = applyChatEvent(EMPTY_CHAT, {
      type: "chat.message",
      message: reply({ status: "streaming", usage: null }),
    });
    state = applyChatEvent(state, {
      type: "chat.done",
      messageId: "r",
      status: "done",
      error: null,
      usage: reply().usage,
    });
    const live = taskUsage(state.messages, "task-1");
    state = applyChatEvent(state, { type: "chat.history", messages: [reply()] });
    expect(taskUsage(state.messages, "task-1")).toEqual(live);
    expect(live.counts.totalTokens.value).toBe(25);
  });
});
