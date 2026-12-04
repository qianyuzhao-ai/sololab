import type { PendingPermission } from "@sololab/desktop/api";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentTimelineItem } from "../src/lib/coding/session-reducer.ts";
import { CodingTimeline } from "../src/pages/coding/coding-timeline.tsx";

describe("CodingTimeline 回复过程折叠行为", () => {
  const baseRunningItems: AgentTimelineItem[] = [
    {
      id: "u-1",
      type: "userMessage",
      blocks: [{ type: "text", text: "运行检查并修复报错" }],
    },
    {
      id: "m-1",
      type: "agentMessage",
      text: "已完成代码实现，正在运行检查。",
      blocks: [{ type: "text", text: "已完成代码实现，正在运行检查。" }],
    },
    {
      id: "th-1",
      type: "thought",
      text: "先运行测试看看结果。",
    },
    {
      id: "tc-1",
      type: "toolCall",
      toolCallId: "tc-web",
      title: "pnpm --filter @sololab/web test",
      kind: "execute",
      status: "completed",
      content: [],
      locations: [],
    },
    {
      id: "tc-2",
      type: "toolCall",
      toolCallId: "tc-desktop",
      title: "pnpm --filter @sololab/desktop test",
      kind: "execute",
      status: "completed",
      content: [],
      locations: [],
    },
    {
      id: "m-2",
      type: "agentMessage",
      text: "正在重新执行全量构建，等待命令完成。",
      blocks: [{ type: "text", text: "正在重新执行全量构建，等待命令完成。" }],
    },
    {
      id: "th-2",
      type: "thought",
      text: "观察构建输出。",
    },
    {
      id: "tc-3",
      type: "toolCall",
      toolCallId: "tc-build",
      title: "pnpm build",
      kind: "execute",
      status: "in_progress",
      content: [],
      locations: [],
    },
  ];

  it("回复进行中：下方出现新回复后自动折叠中间过程，最新一段步骤保持展开", () => {
    const html = renderToStaticMarkup(<CodingTimeline items={baseRunningItems} isRunning />);

    // 上一段多条思考/工具被折进默认收起（data-state="closed"）的「执行过程 · 3 项」
    expect(html).toContain("执行过程 · 3 项");
    expect(html).toContain('data-state="closed"');
    expect(html).not.toContain("pnpm --filter @sololab/web test");
    expect(html).not.toContain("pnpm --filter @sololab/desktop test");

    // 较早的阶段性消息与最新回复都保留展示，且较早的带「进度更新」标识
    expect(html).toContain("进度更新");
    expect(html).toContain("已完成代码实现，正在运行检查。");
    expect(html).toContain("正在重新执行全量构建，等待命令完成。");

    // 新回复之后还没有后续回复的最新一段过程继续平铺展开
    expect(html).toContain("pnpm build");
  });

  it("回复进行中：被折叠的中间过程包含待审批工具调用时强制展开并展示审批卡片", () => {
    const approval: PendingPermission = {
      requestId: "req-1",
      sessionId: "sess-1",
      toolCall: {
        toolCallId: "tc-desktop",
        title: "运行桌面端测试",
        kind: "execute",
      },
      options: [
        { optionId: "allow", name: "Allow once", kind: "allow_once" },
        { optionId: "deny", name: "Reject once", kind: "reject_once" },
      ],
    };

    const html = renderToStaticMarkup(
      <CodingTimeline
        items={baseRunningItems}
        isRunning
        approvals={[approval]}
        onRespondPermission={async () => {}}
      />,
    );

    expect(html).toContain("执行过程 · 3 项");
    expect(html).toContain('data-state="open"');
    expect(html).toContain("允许运行命令？");
    expect(html).toContain("pnpm --filter @sololab/desktop test");
  });

  it("回复进行中：末尾仅出现空白文本分片时，不提前折叠上方正在执行的步骤", () => {
    const withBlankTail: AgentTimelineItem[] = [
      baseRunningItems[0] as AgentTimelineItem,
      baseRunningItems[2] as AgentTimelineItem,
      baseRunningItems[3] as AgentTimelineItem,
      {
        id: "m-blank",
        type: "agentMessage",
        text: "   \n  ",
        blocks: [{ type: "text", text: "   \n  " }],
      },
    ];

    const html = renderToStaticMarkup(<CodingTimeline items={withBlankTail} isRunning />);

    expect(html).not.toContain("执行过程 ·");
    expect(html).toContain("pnpm --filter @sololab/web test");
  });

  it("回复结束后：将前置步骤与中间进度更新合并收进最终回复前的统一折叠块", () => {
    const completedItems: AgentTimelineItem[] = [
      ...baseRunningItems.slice(0, 6),
      {
        id: "m-final",
        type: "agentMessage",
        text: "全部检查与构建都已完成。",
        blocks: [{ type: "text", text: "全部检查与构建都已完成。" }],
        startedAtMs: 1_700_000_002_000,
        completedAtMs: 1_700_000_005_000,
      },
    ];

    const html = renderToStaticMarkup(
      <CodingTimeline
        items={completedItems}
        isRunning={false}
        startedAtMs={1_700_000_000_000}
        completedAtMs={1_700_000_005_000}
      />,
    );

    // 5 项前置步骤/进度更新（m-1, th-1, tc-1, tc-2, m-2）收进最终回复前的统一折叠项
    expect(html).toContain("用时 5.0s - 5 项");
    expect(html).toContain("全部检查与构建都已完成。");
    expect(html).not.toContain("已完成代码实现，正在运行检查。");
    expect(html).not.toContain("执行过程 ·");
  });
});
