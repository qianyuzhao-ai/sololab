import { afterEach, describe, expect, it } from "vitest";
import {
  clearComposerDraft,
  composerDraftKey,
  formatSessionLoadError,
  isSessionRunning,
  readComposerDraft,
  resetComposerDrafts,
  shouldLoadSessionFromServer,
  writeComposerDraft,
} from "../src/lib/coding/composer-drafts.ts";
import {
  applySessionUpdate,
  createSessionState,
  finishSessionReplay,
  resetSessionTimeline,
  startLocalTurn,
} from "../src/lib/coding/session-reducer.ts";

describe("coding-composer-drafts & session switching", () => {
  afterEach(() => {
    resetComposerDrafts();
  });

  it("按会话 ID 与草稿项目独立保留文字和附件，发送或关闭后清空", () => {
    const keyA = composerDraftKey({ sessionId: "sess-a" });
    const keyB = composerDraftKey({ sessionId: "sess-b" });
    const draftKey = composerDraftKey({ draftProject: null });

    writeComposerDraft(keyA, {
      text: "会话 A 未发完的草稿",
      attachments: [{ path: "/tmp/a.png", name: "a.png", kind: "image" }],
    });
    writeComposerDraft(draftKey, { text: "无项目草稿", attachments: [] });

    expect(readComposerDraft(keyA)).toEqual({
      text: "会话 A 未发完的草稿",
      attachments: [{ path: "/tmp/a.png", name: "a.png", kind: "image" }],
    });
    expect(readComposerDraft(keyB)).toEqual({ text: "", attachments: [] });
    expect(readComposerDraft(draftKey).text).toBe("无项目草稿");

    clearComposerDraft(keyA);
    expect(readComposerDraft(keyA)).toEqual({ text: "", attachments: [] });
    expect(readComposerDraft(draftKey).text).toBe("无项目草稿");
  });

  it("草稿中挂载的 @ 标签在切换会话时同样保留", () => {
    const key = composerDraftKey({ sessionId: "sess-mentions" });
    writeComposerDraft(key, {
      text: "",
      attachments: [],
      mentions: [{ kind: "mcp", server: "sololab_notes", label: "笔记" }],
    });
    expect(readComposerDraft(key)).toEqual({
      text: "",
      attachments: [],
      mentions: [{ kind: "mcp", server: "sololab_notes", label: "笔记" }],
    });
  });

  it("草稿中的内联标签 tokens 在切换会话时保留并随清空一起删除", () => {
    const key = composerDraftKey({ sessionId: "sess-tokens" });
    writeComposerDraft(key, {
      text: "/plan 看 @笔记",
      attachments: [],
      tokens: [
        { id: "t1", from: 0, to: 5, kind: "slash", slash: { kind: "agent", name: "plan" } },
        {
          id: "t2",
          from: 8,
          to: 11,
          kind: "mention",
          mention: { kind: "mcp", server: "sololab_notes", label: "笔记" },
        },
      ],
    });
    expect(readComposerDraft(key)).toEqual({
      text: "/plan 看 @笔记",
      attachments: [],
      tokens: [
        { id: "t1", from: 0, to: 5, kind: "slash", slash: { kind: "agent", name: "plan" } },
        {
          id: "t2",
          from: 8,
          to: 11,
          kind: "mention",
          mention: { kind: "mcp", server: "sololab_notes", label: "笔记" },
        },
      ],
    });

    clearComposerDraft(key);
    expect(readComposerDraft(key)).toEqual({ text: "", attachments: [] });
  });

  it("已加载或正在运行的会话切回来不再向服务端重发 session/load", () => {
    expect(shouldLoadSessionFromServer(undefined, { canLoadSession: true })).toBe(true);
    expect(shouldLoadSessionFromServer(undefined, { canLoadSession: false })).toBe(false);

    // 正在运行的会话直接复用内存状态
    const running = startLocalTurn(createSessionState(), {
      id: "t1",
      blocks: [{ type: "text", text: "你好" }],
    });
    expect(isSessionRunning(running)).toBe(true);
    expect(shouldLoadSessionFromServer(running, { canLoadSession: true })).toBe(false);

    // 刚通过 session/load 完成重放（即便重放 0 条消息）也标记 hydrated
    const emptyLoaded = finishSessionReplay(resetSessionTimeline(createSessionState()));
    expect(emptyLoaded.hydrated).toBe(true);
    expect(emptyLoaded.emptyHistory).toBe(true);
    expect(shouldLoadSessionFromServer(emptyLoaded, { canLoadSession: true })).toBe(false);

    // 显式点击重试（forceReload）允许重新加载
    expect(
      shouldLoadSessionFromServer(emptyLoaded, { canLoadSession: true, forceReload: true }),
    ).toBe(true);

    // 重放了消息的会话 emptyHistory 为 false
    const withReplay = finishSessionReplay(
      applySessionUpdate(resetSessionTimeline(createSessionState()), {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "历史回复" },
      }),
    );
    expect(withReplay.hydrated).toBe(true);
    expect(withReplay.emptyHistory).toBe(false);
  });

  it("保留 session/load 的真实报错原因", () => {
    expect(formatSessionLoadError(new Error("Session not found: abc"))).toBe(
      "无法加载该会话历史：Session not found: abc",
    );
    expect(formatSessionLoadError("")).toBe("无法加载该会话历史，请重试或从左侧重新打开。");
  });
});
