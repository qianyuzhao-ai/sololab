/**
 * 跑 fixtures/chat 里的共用样例。iOS 那边用同一批样例测 Swift 版的 ChatState，
 * 两边谁改了行为，另一边就会挂。说明见 fixtures/README.md。
 */
import { readdirSync, readFileSync } from "node:fs";
import { ChatError, ChatMessage, decodeServerMessage } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import type { ChatServerMessage } from "../src/lib/agent-connection.ts";
import {
  applyChatEvent,
  EMPTY_CHAT,
  isGenerating,
  lastMainMessage,
  syncFrom,
} from "../src/lib/chat-state.ts";

const dir = new URL("../../../fixtures/chat/", import.meta.url);

interface Fixture {
  name: string;
  initial: unknown[];
  events: unknown[];
  expected: {
    messages: unknown[];
    notice: unknown;
    syncFrom: number;
    isGenerating: boolean;
    lastMainMessageId: string | null;
  };
}

const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

describe("共用样例：对话状态", () => {
  it("样例文件不是空的", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    const fixture = JSON.parse(readFileSync(new URL(file, dir), "utf8")) as Fixture;
    it(`${file}：${fixture.name}`, () => {
      // 先确认样例本身是合法协议，免得两边对着一份错的样例一起通过
      const initial = fixture.initial.map((m) => ChatMessage.parse(m));
      const events = fixture.events.map((raw) => {
        const decoded = decodeServerMessage(JSON.stringify(raw));
        if (!decoded.ok) throw new Error(`样例里的事件不合法：${JSON.stringify(raw)}`);
        return decoded.message as ChatServerMessage;
      });
      const expectedMessages = fixture.expected.messages.map((m) => ChatMessage.parse(m));
      const expectedNotice =
        fixture.expected.notice === null ? null : ChatError.parse(fixture.expected.notice);

      let state = { ...EMPTY_CHAT, messages: initial };
      for (const event of events) state = applyChatEvent(state, event);

      expect(state.messages).toEqual(expectedMessages);
      expect(state.notice).toEqual(expectedNotice);
      expect(syncFrom(state)).toBe(fixture.expected.syncFrom);
      expect(isGenerating(state)).toBe(fixture.expected.isGenerating);
      expect(lastMainMessage(state)?.id ?? null).toBe(fixture.expected.lastMainMessageId);
    });
  }
});
