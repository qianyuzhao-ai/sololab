import { describe, expect, it } from "vitest";
import { formatLocalAttachmentsPromptBlock } from "../src/lib/coding/local-attachments.ts";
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

  it("剥离本地附件标签并在纯附件轮次显示『发送了附件』", () => {
    const turns: AgentTurn[] = [
      {
        id: "turn-video-text",
        status: "completed",
        items: [
          {
            id: "u1",
            type: "userMessage",
            blocks: [
              { type: "text", text: "帮我总结这个视频" },
              {
                type: "text",
                text: formatLocalAttachmentsPromptBlock([
                  { path: "/tmp/demo.mp4", name: "demo.mp4", kind: "file" },
                ]),
              },
            ],
          },
        ],
      },
      {
        id: "turn-video-only",
        status: "completed",
        items: [
          {
            id: "u2",
            type: "userMessage",
            blocks: [
              {
                type: "text",
                text: formatLocalAttachmentsPromptBlock([
                  { path: "/tmp/only.mp4", name: "only.mp4", kind: "file" },
                ]),
              },
            ],
          },
        ],
      },
    ];

    expect(extractTurnNavItems(turns)).toEqual([
      {
        id: "turn-video-text",
        prompt: "帮我总结这个视频",
        reply: "",
        time: undefined,
      },
      {
        id: "turn-video-only",
        prompt: "发送了附件",
        reply: "",
        time: undefined,
      },
    ]);
  });
});
