import type { v2 } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import { findOpenQuestion } from "../src/lib/coding/async-question.ts";

const user = (id: string) =>
  ({ type: "userMessage", id, clientId: null, content: [] }) as v2.ThreadItem;
const agent = (id: string, questions?: string[]) =>
  ({
    type: "agentMessage",
    id,
    text: questions ? `${questions[0]}\n- A\n- B` : "好的",
    phase: "final_answer",
    memoryCitation: null,
    delivery: questions ? "async" : null,
    questions: questions?.map((title) => ({ title, options: ["A", "B"] })) ?? null,
  }) as v2.ThreadItem;

describe("异步提问", () => {
  it("提问后 Codex 又补了一句话，提问仍然能回答", () => {
    const question = agent("q", ["午饭吃什么？"]);
    expect(findOpenQuestion([user("u"), question, agent("after")], true)).toBe(question);
  });

  it("有多个提问时取最后一个", () => {
    const later = agent("q2", ["晚饭呢？"]);
    expect(findOpenQuestion([user("u"), agent("q1", ["午饭？"]), later], true)).toBe(later);
  });

  it("提问之后已经发过消息，就不能再回答", () => {
    expect(findOpenQuestion([agent("q", ["午饭？"]), user("answer")], true)).toBeUndefined();
  });

  it("不是最新一轮（answerable 为 false）就不能回答", () => {
    expect(findOpenQuestion([user("u"), agent("q", ["午饭？"])], false)).toBeUndefined();
  });

  it("没有提问就没有", () => {
    expect(findOpenQuestion([user("u"), agent("a")], true)).toBeUndefined();
  });
});
