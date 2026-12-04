// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  readAgentConfigTemplate,
  readSessionSnapshot,
  removeSessionSnapshot,
  writeAgentConfigTemplate,
  writeSessionSnapshot,
} from "../src/lib/coding/session-cache.ts";
import { createSessionState, startLocalTurn } from "../src/lib/coding/session-reducer.ts";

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
});
