import type { ChatMessage, MessagePart } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { budgetContext, contextBudget, fitText } from "../src/chat/budget-context.ts";
import { estimateTokens } from "../src/usage/metrics.ts";

const message = (
  seq: number,
  parts: MessagePart[],
  role: ChatMessage["role"] = "user",
): ChatMessage => ({
  seq,
  id: String(seq),
  sessionId: "main",
  role,
  parts,
  status: "done",
  model: null,
  error: null,
  usage: null,
  createdAt: seq,
});
const text = (seq: number, value: string) => message(seq, [{ type: "text", text: value }]);

describe("上下文预算", () => {
  it("默认按 32k 算，中文和英文采用偏保守的 token 估算", () => {
    expect(contextBudget()).toEqual({ total: 19_200, recent: 13_440, summary: 5_760 });
    expect(contextBudget(1000)).toEqual({ total: 600, recent: 420, summary: 180 });
    expect(estimateTokens("你好abc")).toBe(3);
    expect(fitText("你🙂好", 2)).toBe("你");
  });

  it("摘要在开头，保留最近原文并返回首条被挤出的序号", () => {
    const result = budgetContext(
      [text(5, "最近"), text(3, "旧".repeat(300))],
      contextBudget(400),
      "记住偏好",
    );
    expect(result).toEqual({
      messages: [
        { role: "user", content: "【之前对话的摘要】\n记住偏好" },
        { role: "user", content: "最近" },
      ],
      compactThrough: 3,
    });
  });

  it("超大工具结果会连调用一起移出，不破坏上下文消息格式", () => {
    const tool = message(
      2,
      [
        {
          type: "tool",
          toolCallId: "t",
          toolName: "echo",
          input: {},
          state: "done",
          output: "旧".repeat(300),
        },
      ],
      "assistant",
    );
    const result = budgetContext([text(3, "继续"), tool, text(1, "开始")], contextBudget(400));
    expect(result).toEqual({ messages: [{ role: "user", content: "继续" }], compactThrough: 2 });
  });

  it("单条超长的当前输入仍会保留预算内的文字", () => {
    const result = budgetContext([text(1, '"中\\'.repeat(1000))], contextBudget(400));
    expect(result.messages).toHaveLength(1);
    expect(estimateTokens(JSON.stringify(result.messages))).toBeLessThanOrEqual(168);
  });
});
