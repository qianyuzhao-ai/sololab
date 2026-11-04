import type { ChatMessage } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { applyChatEvent, EMPTY_CHAT, isGenerating, syncFrom } from "../src/lib/chat-state.ts";

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "m1",
  seq: 1,
  role: "user",
  text: "你好",
  status: "done",
  error: null,
  model: null,
  createdAt: 0,
  ...over,
});

describe("对话状态", () => {
  it("新消息按 seq 排好；同 id 再来一次是覆盖，不重复", () => {
    let s = applyChatEvent(EMPTY_CHAT, { type: "chat.message", message: msg({ id: "b", seq: 2 }) });
    s = applyChatEvent(s, { type: "chat.message", message: msg({ id: "a", seq: 1 }) });
    s = applyChatEvent(s, {
      type: "chat.history",
      messages: [msg({ id: "b", seq: 2, text: "新" })],
    });
    expect(s.messages.map((m) => [m.id, m.text])).toEqual([
      ["a", "你好"],
      ["b", "新"],
    ]);
  });

  it("流式：delta 追加文字，done 改状态", () => {
    let s = applyChatEvent(EMPTY_CHAT, {
      type: "chat.message",
      message: msg({ id: "r", role: "assistant", text: "", status: "streaming" }),
    });
    expect(isGenerating(s)).toBe(true);
    s = applyChatEvent(s, { type: "chat.delta", messageId: "r", text: "你" });
    s = applyChatEvent(s, { type: "chat.delta", messageId: "r", text: "好" });
    s = applyChatEvent(s, { type: "chat.done", messageId: "r", status: "done", error: null });
    expect(s.messages[0]).toMatchObject({ text: "你好", status: "done" });
    expect(isGenerating(s)).toBe(false);
  });

  it("removed 去掉那条；rejected 只记下原因", () => {
    let s = applyChatEvent(EMPTY_CHAT, { type: "chat.history", messages: [msg({ id: "x" })] });
    s = applyChatEvent(s, { type: "chat.removed", messageId: "x" });
    expect(s.messages).toHaveLength(0);
    s = applyChatEvent(s, {
      type: "chat.rejected",
      clientId: "c1",
      error: { code: "busy", detail: "上一条回复还没完成" },
    });
    expect(s.notice?.code).toBe("busy");
  });
});

describe("断线重连从哪补", () => {
  it("都完成了：从最后一条之后补", () => {
    const s = { ...EMPTY_CHAT, messages: [msg({ seq: 1 }), msg({ id: "b", seq: 2 })] };
    expect(syncFrom(s)).toBe(2);
  });

  it("有还在生成的：从它前面开始补，把它重新拿一遍", () => {
    const s = {
      ...EMPTY_CHAT,
      messages: [msg({ seq: 1 }), msg({ id: "r", seq: 2, role: "assistant", status: "streaming" })],
    };
    expect(syncFrom(s)).toBe(1);
  });

  it("什么都没有：从 0 开始", () => {
    expect(syncFrom(EMPTY_CHAT)).toBe(0);
  });
});
