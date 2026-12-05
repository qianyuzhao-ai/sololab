// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  copySessionSentImages,
  readAgentConfigTemplate,
  readSessionSentImages,
  readSessionSnapshot,
  removeSessionSentImages,
  removeSessionSnapshot,
  writeAgentConfigTemplate,
  writeSessionSentImages,
  writeSessionSnapshot,
} from "../src/lib/coding/session-cache.ts";
import {
  applySessionUpdate,
  createSessionState,
  startLocalTurn,
} from "../src/lib/coding/session-reducer.ts";

describe("本地会话快照与 Agent 配置模板缓存", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("保存并读取会话快照，并自动净化 inProgress 与 hydrated 标记", () => {
    const base = createSessionState({ title: "重构测试", hydrated: true });
    const running = startLocalTurn(base, {
      id: "turn-1",
      blocks: [{ type: "text", text: "你好" }],
    });
    writeSessionSnapshot("agy", "sess-1", running);

    const restored = readSessionSnapshot("agy", "sess-1");
    expect(restored).toBeDefined();
    expect(restored?.title).toBe("重构测试");
    expect(restored?.hydrated).toBe(false);
    expect(restored?.turns[0]?.status).toBe("completed");
    expect(restored?.turns[0]?.localEchoPending).toBeUndefined();
    expect(readSessionSnapshot("codex", "sess-1")).toBeUndefined();
  });

  it("支持删除指定会话快照", () => {
    const state = createSessionState({ title: "临时会话", hydrated: true });
    writeSessionSnapshot("agy", "sess-2", state);
    expect(readSessionSnapshot("agy", "sess-2")).toBeDefined();
    removeSessionSnapshot("agy", "sess-2");
    expect(readSessionSnapshot("agy", "sess-2")).toBeUndefined();
  });

  it("按 presetId 持久化并合并模型与权限配置模板", () => {
    writeAgentConfigTemplate("agy", {
      configOptions: [
        {
          id: "model",
          name: "Model",
          category: "model",
          type: "select",
          currentValue: "gemini-4-neon",
          options: [{ value: "gemini-4-neon", name: "Gemini 4 Neon" }],
        },
      ],
    });
    writeAgentConfigTemplate("agy", {
      configOptions: [],
      modes: {
        currentModeId: "default",
        availableModes: [
          { id: "default", name: "Default" },
          { id: "auto", name: "Auto" },
        ],
      },
    });

    const template = readAgentConfigTemplate("agy");
    expect(template?.configOptions).toHaveLength(1);
    expect(template?.modes?.currentModeId).toBe("default");
    expect(readAgentConfigTemplate("claude")).toBeUndefined();
  });

  it("独立持久化已发送图片路径：即使全量快照超限被丢弃，图片记录仍可恢复并支持分叉与清理", () => {
    let state = createSessionState({ title: "长对话", hydrated: true });
    state = startLocalTurn(state, {
      id: "turn-1",
      blocks: [
        { type: "text", text: "帮我看下这张截图" },
        { type: "localImage", path: "/Users/hugo/pasted-images/demo.png" },
      ],
    });
    // 构造超大回复使全量快照超过 350KB 上限
    state = applySessionUpdate(state, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "x".repeat(400_000) },
    });

    writeSessionSnapshot("agy", "sess-huge", state);
    expect(readSessionSnapshot("agy", "sess-huge")).toBeUndefined();
    expect(readSessionSentImages("agy", "sess-huge")).toEqual([
      {
        turnIndex: 0,
        signature: "帮我看下这张截图",
        paths: ["/Users/hugo/pasted-images/demo.png"],
      },
    ]);

    copySessionSentImages("agy", "sess-huge", "sess-fork");
    expect(readSessionSentImages("agy", "sess-fork")).toEqual([
      {
        turnIndex: 0,
        signature: "帮我看下这张截图",
        paths: ["/Users/hugo/pasted-images/demo.png"],
      },
    ]);

    writeSessionSentImages("agy", "sess-huge", createSessionState({ hydrated: true }));
    expect(readSessionSentImages("agy", "sess-huge")).toHaveLength(1);

    removeSessionSentImages("agy", "sess-huge");
    expect(readSessionSentImages("agy", "sess-huge")).toEqual([]);
  });
});
