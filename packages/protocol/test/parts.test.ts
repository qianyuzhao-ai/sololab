import { describe, expect, it } from "vitest";
import type { MessagePart, ToolPart } from "../src/chat.ts";
import { applyDelta, applyToolPart, partsText } from "../src/parts.ts";

const tool = (state: ToolPart["state"], extra: Partial<ToolPart> = {}): ToolPart => ({
  type: "tool",
  toolCallId: "c1",
  toolName: "current_time",
  input: {},
  state,
  ...extra,
});

describe("applyDelta", () => {
  it("同类接在最后一个片段后面", () => {
    const parts = applyDelta([{ type: "text", text: "你" }], "text", "好");
    expect(parts).toEqual([{ type: "text", text: "你好" }]);
  });

  it("不同类就新开一个片段", () => {
    let parts: MessagePart[] = applyDelta([], "reasoning", "想一下");
    parts = applyDelta(parts, "text", "答案");
    expect(parts.map((p) => p.type)).toEqual(["reasoning", "text"]);
  });

  it("工具后面的文字是新片段", () => {
    const parts = applyDelta([{ type: "text", text: "我查一下" }, tool("done")], "text", "现在");
    expect(parts).toHaveLength(3);
    expect(parts[2]).toEqual({ type: "text", text: "现在" });
  });

  it("空文字什么都不加，也不改原数组", () => {
    const original: MessagePart[] = [{ type: "text", text: "a" }];
    expect(applyDelta(original, "text", "")).toEqual(original);
    applyDelta(original, "text", "b");
    expect(original).toEqual([{ type: "text", text: "a" }]);
  });
});

describe("applyToolPart", () => {
  it("没有就追加，有就原地替换", () => {
    let parts: MessagePart[] = [{ type: "text", text: "我查一下" }];
    parts = applyToolPart(parts, tool("running"));
    parts = applyDelta(parts, "text", "结果是");
    parts = applyToolPart(parts, tool("done", { output: { now: "12:00" } }));
    expect(parts.map((p) => p.type)).toEqual(["text", "tool", "text"]);
    expect(parts[1]).toMatchObject({ state: "done", output: { now: "12:00" } });
  });
});

describe("partsText", () => {
  it("只拼正文", () => {
    expect(
      partsText([
        { type: "reasoning", text: "想" },
        { type: "text", text: "一" },
        tool("done"),
        { type: "text", text: "二" },
      ]),
    ).toBe("一\n\n二");
  });
});
