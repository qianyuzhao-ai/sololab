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

  it("回复尚未开始时：按「执行过程 · 耗时 · x 项 · 正在执行的内容」单行收起且不透出失败计数", () => {
    const startedAtMs = Date.now() - 8_000;
    const preReplyItems: AgentTimelineItem[] = [
      baseRunningItems[0] as AgentTimelineItem,
      baseRunningItems[2] as AgentTimelineItem,
      {
        ...(baseRunningItems[3] as AgentTimelineItem),
        type: "toolCall",
        id: "tc-fail",
        toolCallId: "tc-fail",
        title: "grep -rn nonexistent",
        kind: "search",
        status: "failed",
        content: [],
        locations: [],
      },
      {
        id: "th-tail",
        type: "thought",
        text: "分析测试结果并准备修改。",
      },
    ];

    const html = renderToStaticMarkup(
      <CodingTimeline items={preReplyItems} isRunning startedAtMs={startedAtMs} />,
    );

    expect(html).toMatch(/执行过程 · \d+s · 3 项 · 思考中/);
    expect(html).not.toContain("项失败");
    expect(html).not.toContain('data-state="open"');
    expect(html).not.toContain("先运行测试看看结果。");
  });

  it("回复进行中：阶段性回复前后的执行过程均默认收起，阶段性回复正常展示", () => {
    const html = renderToStaticMarkup(<CodingTimeline items={baseRunningItems} isRunning />);

    // 前一段已结束的过程收起为「执行过程 · 3 项」
    expect(html).toContain("执行过程 · 3 项");
    expect(html).not.toContain("pnpm --filter @sololab/web test");
    expect(html).not.toContain("pnpm --filter @sololab/desktop test");

    // 较早的阶段性消息与最新回复都保留展示，且较早的带「进度更新」标识
    expect(html).toContain("进度更新");
    expect(html).toContain("已完成代码实现，正在运行检查。");
    expect(html).toContain("正在重新执行全量构建，等待命令完成。");

    // 新回复之后正在推进的最新执行过程同样默认收起，按「执行过程 · x 项 · 当前内容」展示
    expect(html).toContain("执行过程 · 2 项 · pnpm build");
    expect(html).not.toContain("观察构建输出。");
    expect(html).not.toContain('data-state="open"');
  });

  it("回复进行中：包含待审批工具调用时过程保持收起，审批卡片直接展示在外部", () => {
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
    expect(html).not.toContain('data-state="open"');
    expect(html).toContain("允许运行命令？");
    expect(html).toContain("运行桌面端测试");
    expect(html).not.toContain("pnpm --filter @sololab/web test");
  });

  it("回复进行中：末尾仅出现空白文本分片时，不误把当前执行过程判定为历史分段", () => {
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

    expect(html).toContain("执行过程 · 2 项 · pnpm --filter @sololab/web test");
    expect(html).not.toContain('data-state="open"');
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

    // 5 项前置步骤/进度更新（m-1, th-1, tc-1, tc-2, m-2）收进最终回复前的统一折叠项，按「执行过程 · 耗时 · x 项」展示
    expect(html).toContain("执行过程 · 5.0s · 5 项");
    expect(html).toContain("全部检查与构建都已完成。");
    expect(html).not.toContain("已完成代码实现，正在运行检查。");
  });

  it("轮次级时间戳缺失时，自动从步骤时间戳回退计算执行过程总耗时", () => {
    const itemsWithItemTimes: AgentTimelineItem[] = [
      {
        id: "u-fallback",
        type: "userMessage",
        blocks: [{ type: "text", text: "查看日志" }],
      },
      {
        id: "th-fallback",
        type: "thought",
        text: "先定位日志文件。",
        startedAtMs: 1_700_000_000_000,
        completedAtMs: 1_700_000_001_200,
      },
      {
        id: "tc-fallback",
        type: "toolCall",
        toolCallId: "tc-log",
        title: "读取 app.log",
        kind: "read",
        status: "completed",
        content: [],
        locations: [],
        startedAtMs: 1_700_000_001_200,
        completedAtMs: 1_700_000_004_500,
      },
      {
        id: "m-fallback",
        type: "agentMessage",
        text: "日志无异常。",
        blocks: [{ type: "text", text: "日志无异常。" }],
      },
    ];

    const html = renderToStaticMarkup(<CodingTimeline items={itemsWithItemTimes} />);

    expect(html).toContain("执行过程 · 4.5s · 2 项");
    expect(html).toContain("日志无异常。");
  });
});
