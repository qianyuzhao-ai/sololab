import { describe, expect, it } from "vitest";
import type { AgentTurn } from "../src/lib/coding/session-reducer.ts";
import { extractTurnNavItems } from "../src/pages/coding/coding-turn-nav.tsx";

describe("extractTurnNavItems", () => {
  it("extracts user prompt, cleaned assistant preview, and formatted time per turn", () => {
    const startedAtMs = new Date(2026, 11, 4, 20, 19, 0).getTime();
    const turns: AgentTurn[] = [
      {
        id: "turn-1",
        status: "completed",
        startedAtMs,
        items: [
          {
            id: "u1",
            type: "userMessage",
            blocks: [{ type: "text", text: "  commit  " }],
          },
          {
            id: "a1",
            type: "agentMessage",
            text: "### 已提交\n**Commit**: `7596862` — 新增画布模块 [详情](file:///a.ts)",
            blocks: [],
          },
        ],
      },
      {
        id: "turn-2",
        status: "inProgress",
        items: [
          {
            id: "u2",
            type: "userMessage",
            blocks: [{ type: "image", mimeType: "image/png", data: "abc" }],
          },
        ],
      },
      {
        id: "turn-no-user",
        status: "completed",
        items: [
          {
            id: "a3",
            type: "agentMessage",
            text: "仅系统消息",
            blocks: [],
          },
        ],
      },
    ];

    expect(extractTurnNavItems(turns)).toEqual([
      {
        id: "turn-1",
        prompt: "commit",
        reply: "已提交 Commit: 7596862 — 新增画布模块 详情",
        time: "20:19",
      },
      {
        id: "turn-2",
        prompt: "发送了图片",
        reply: "模型回复中…",
        time: undefined,
      },
    ]);
  });
});
