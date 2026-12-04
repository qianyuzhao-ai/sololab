import { describe, expect, it } from "vitest";
import { composerPlaceholder } from "../src/lib/coding/composer-placeholder.ts";

describe("Coding 输入框占位文本", () => {
  it("模型回复中，按偏好说明 Enter 和 ⌘Enter", () => {
    expect(composerPlaceholder({ running: true, hasConversation: true, followUp: "steer" })).toBe(
      "按 ↩ 发送，按 ⌘↩ 加入队列稍后发送",
    );
    expect(composerPlaceholder({ running: true, hasConversation: true, followUp: "queue" })).toBe(
      "按 ↩ 加入队列稍后发送，按 ⌘↩ 发送",
    );
  });

  it("新聊天", () => {
    expect(composerPlaceholder({ running: false, hasConversation: false, followUp: "steer" })).toBe(
      "描述任务或提出问题",
    );
  });

  it("会话里、模型已经回复完", () => {
    expect(composerPlaceholder({ running: false, hasConversation: true, followUp: "queue" })).toBe(
      "输入 / 以使用命令，@ 调用笔记或记忆",
    );
  });
});
