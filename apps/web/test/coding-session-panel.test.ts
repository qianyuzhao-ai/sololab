import { describe, expect, it } from "vitest";
import {
  type AgentTimelineItem,
  type AgentTurn,
  createSessionState,
  dismissToolCall,
} from "../src/lib/coding/session-reducer.ts";
import {
  activeToolCalls,
  activeToolEntries,
  buildStopToolPrompt,
} from "../src/pages/coding/coding-session-panel.tsx";

function tool(
  id: string,
  status: "pending" | "in_progress" | "completed" | "failed",
): AgentTimelineItem {
  return {
    type: "toolCall",
    id: `tool-${id}`,
    toolCallId: id,
    title: `cmd ${id}`,
    kind: "execute",
    status,
    content: [],
    locations: [],
  };
}

describe("进行中的工具调用", () => {
  it("只收集 pending 和 in_progress 状态的工具调用", () => {
    const turns: AgentTurn[] = [
      {
        id: "t1",
        status: "completed",
        items: [
          tool("dev", "in_progress"),
          tool("approval", "pending"),
          tool("ls", "completed"),
          tool("err", "failed"),
        ],
      },
    ];
    expect(activeToolCalls(turns).map((item) => item.toolCallId)).toEqual(["dev", "approval"]);
  });

  it("区分当前活跃轮次和历史轮残留的后台工具", () => {
    const turns: AgentTurn[] = [
      { id: "t1", status: "completed", items: [tool("storybook", "in_progress")] },
      { id: "t2", status: "inProgress", items: [tool("vitest", "in_progress")] },
    ];
    expect(
      activeToolEntries(turns).map((entry) => ({
        id: entry.item.toolCallId,
        inActiveTurn: entry.inActiveTurn,
      })),
    ).toEqual([
      { id: "storybook", inActiveTurn: false },
      { id: "vitest", inActiveTurn: true },
    ]);
  });

  it("dismissToolCall 只将目标进行中工具标为 completed，不影响其他工具", () => {
    const base = {
      ...createSessionState({ hydrated: true }),
      turns: [
        {
          id: "t1",
          status: "completed" as const,
          items: [tool("storybook", "in_progress"), tool("other", "pending")],
        },
      ],
    };
    const next = dismissToolCall(base, "storybook");
    expect(activeToolCalls(next.turns).map((item) => item.toolCallId)).toEqual(["other"]);
    expect(dismissToolCall(next, "storybook")).toBe(next);
  });

  it("buildStopToolPrompt 包含任务标题和 toolCallId", () => {
    const prompt = buildStopToolPrompt({
      title: "pnpm storybook",
      toolCallId: "call-123",
    });
    expect(prompt).toContain("pnpm storybook");
    expect(prompt).toContain("call-123");
  });

  it("activeToolEntries 自动排除 invoke_subagent 派发工具，避免与子智能体分区重复展示", () => {
    const turns: AgentTurn[] = [
      {
        id: "t-sub",
        status: "inProgress",
        items: [
          {
            type: "toolCall",
            id: "tool-sub",
            toolCallId: "sub-1",
            name: "invoke_subagent",
            title: "Run invoke_subagent",
            kind: "other",
            status: "in_progress",
            rawInput: { Role: "Surveyor", TypeName: "research", Prompt: "scan" },
            content: [],
            locations: [],
          },
          tool("vitest", "in_progress"),
        ],
      },
    ];
    expect(activeToolCalls(turns).map((item) => item.toolCallId)).toEqual(["vitest"]);
  });
});
