import { describe, expect, it } from "vitest";
import type { AgentTimelineItem, AgentTurn } from "../src/lib/coding/session-reducer.ts";
import { activeToolCalls } from "../src/pages/coding/coding-session-panel.tsx";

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
});
