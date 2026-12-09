import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  extractPlanFromPlanItem,
  extractPlanFromToolCall,
  extractTurnPlan,
  isPlanToolCall,
  summarizePlan,
} from "../src/lib/coding/plan.ts";
import type { AgentTimelineItem } from "../src/lib/coding/session-reducer.ts";
import { CodingPlanCard } from "../src/pages/coding/coding-plan-card.tsx";
import { CodingTimeline } from "../src/pages/coding/coding-timeline.tsx";

const AGY_STEPS_RAW = {
  steps: [
    { status: "in_progress", title: "新增本地预检与钩子脚本" },
    { status: "pending", title: "配置根与桌面端打包脚本" },
    { status: "pending", title: "精简 PR CI 并新增发布工作流" },
    { status: "done", title: "补充单元测试并更新工程文档" },
    { status: "skipped", title: "激活钩子并运行全量验证" },
    { status: "failed", title: "本地提交并核验仓库状态" },
  ],
};

describe("coding plan helpers", () => {
  it("从 agy 的 update_steps 提取步骤并归一化状态（含 JSON 字符串参数）", () => {
    const plan = extractPlanFromToolCall({
      name: "update_steps",
      title: "Run update_steps",
      rawInput: AGY_STEPS_RAW,
    });

    expect(plan).toEqual({
      steps: [
        { title: "新增本地预检与钩子脚本", status: "in_progress" },
        { title: "配置根与桌面端打包脚本", status: "pending" },
        { title: "精简 PR CI 并新增发布工作流", status: "pending" },
        { title: "补充单元测试并更新工程文档", status: "completed" },
        { title: "激活钩子并运行全量验证", status: "skipped" },
        { title: "本地提交并核验仓库状态", status: "failed" },
      ],
    });

    const fromString = extractPlanFromToolCall({
      name: null,
      title: "Run update_steps",
      rawInput: JSON.stringify({
        steps: [{ title: "第一步", status: "completed" }],
      }),
    });
    expect(fromString?.steps).toEqual([{ title: "第一步", status: "completed" }]);
  });

  it("兼容 TodoWrite、update_plan 与标准 ACP plan，且不误识别普通工具", () => {
    const todoPlan = extractPlanFromToolCall({
      name: "TodoWrite",
      title: "TodoWrite",
      rawInput: {
        todos: [
          { content: "读取配置", activeForm: "正在读取配置", status: "in_progress" },
          { content: "旧步骤", status: "cancelled" },
        ],
      },
    });
    expect(todoPlan).toEqual({
      steps: [
        { title: "读取配置", activeTitle: "正在读取配置", status: "in_progress" },
        { title: "旧步骤", status: "skipped" },
      ],
    });

    const codexPlan = extractPlanFromToolCall({
      name: "update_plan",
      title: "update_plan",
      rawInput: {
        explanation: "先验证类型再构建",
        plan: [{ step: "运行 pnpm typecheck", status: "completed" }],
      },
    });
    expect(codexPlan).toEqual({
      explanation: "先验证类型再构建",
      steps: [{ title: "运行 pnpm typecheck", status: "completed" }],
    });

    const acpPlan = extractPlanFromPlanItem({
      entries: [{ content: "实现前端", priority: "high", status: "in_progress" }],
    });
    expect(acpPlan).toEqual({
      steps: [{ title: "实现前端", priority: "high", status: "in_progress" }],
    });

    expect(isPlanToolCall({ name: "read_file", title: "读取文件" })).toBe(false);
    expect(
      extractPlanFromToolCall({
        name: "read_file",
        title: "读取文件",
        rawInput: { steps: [{ title: "假数据", status: "pending" }] },
      }),
    ).toBeUndefined();
  });

  it("合并同轮多次计划更新并保留最新清单，同时正确汇总进度", () => {
    const items: AgentTimelineItem[] = [
      {
        id: "tool-1",
        type: "toolCall",
        toolCallId: "tc-1",
        name: "update_steps",
        title: "Run update_steps",
        status: "completed",
        content: [],
        locations: [],
        rawInput: {
          steps: [
            { title: "步骤一", status: "in_progress" },
            { title: "步骤二", status: "pending" },
          ],
        },
      },
      {
        id: "tool-streaming",
        type: "toolCall",
        toolCallId: "tc-2",
        name: "update_steps",
        title: "Run update_steps",
        status: "in_progress",
        content: [],
        locations: [],
      },
      {
        id: "plan-1",
        type: "plan",
        entries: [
          { content: "步骤一", priority: "high", status: "completed" },
          { content: "步骤二", priority: "medium", status: "completed" },
        ],
      },
      {
        id: "tool-failed",
        type: "toolCall",
        toolCallId: "tc-3",
        name: "update_steps",
        title: "Run update_steps",
        status: "failed",
        content: [],
        locations: [],
      },
    ];

    const extracted = extractTurnPlan(items);
    expect(extracted?.plan.steps).toEqual([
      { title: "步骤一", priority: "high", status: "completed" },
      { title: "步骤二", priority: "medium", status: "completed" },
    ]);
    expect(extracted?.consumedItemIds.has("tool-1")).toBe(true);
    expect(extracted?.consumedItemIds.has("tool-streaming")).toBe(true);
    expect(extracted?.consumedItemIds.has("plan-1")).toBe(true);
    expect(extracted?.consumedItemIds.has("tool-failed")).toBe(false);

    const summary = summarizePlan(extracted?.plan ?? { steps: [] });
    expect(summary).toEqual({
      total: 2,
      completed: 2,
      skipped: 0,
      failed: 0,
      inProgress: 0,
      pending: 0,
      allDone: true,
    });
  });
});

describe("CodingPlanCard & CodingTimeline plan rendering", () => {
  it("任务队列卡片采用无标题细边框布局，运行中显示脉动四点，历史轮次不脉动且无折叠控件", () => {
    const runningHtml = renderToStaticMarkup(
      <CodingPlanCard
        plan={{
          steps: [
            { title: "第一步", status: "completed" },
            { title: "第二步", activeTitle: "正在执行第二步", status: "in_progress" },
            { title: "第三步", status: "skipped" },
          ],
        }}
        isRunning
      />,
    );
    expect(runningHtml).toContain("正在执行第二步");
    expect(runningHtml).toContain("已跳过");
    expect(runningHtml).toContain("animate-pulse");
    expect(runningHtml).not.toContain("<button");

    const doneHtml = renderToStaticMarkup(
      <CodingPlanCard
        plan={{
          steps: [
            { title: "第一步", status: "completed" },
            { title: "第二步", status: "completed" },
          ],
        }}
        isRunning={false}
      />,
    );
    expect(doneHtml).toContain("第一步");
    expect(doneHtml).toContain("第二步");
    expect(doneHtml).not.toContain("animate-pulse");

    const historyInterruptedHtml = renderToStaticMarkup(
      <CodingPlanCard
        plan={{
          steps: [
            { title: "第一步", status: "completed" },
            { title: "第二步", status: "in_progress" },
            { title: "第三步", status: "failed" },
          ],
        }}
        isRunning={false}
      />,
    );
    expect(historyInterruptedHtml).toContain("未完成");
    expect(historyInterruptedHtml).toContain("失败");
    expect(historyInterruptedHtml).not.toContain("animate-pulse");
  });

  it("CodingTimeline 运行中将任务队列置顶在执行过程上方，结束后默认收起为可独立点击的步数胶囊", () => {
    const items: AgentTimelineItem[] = [
      {
        id: "u-1",
        type: "userMessage",
        blocks: [{ type: "text", text: "开始按步骤实现功能" }],
      },
      {
        id: "th-1",
        type: "thought",
        text: "先梳理步骤并检查配置。",
      },
      {
        id: "tool-steps-1",
        type: "toolCall",
        toolCallId: "steps-1",
        name: "update_steps",
        title: "Run update_steps",
        kind: "other",
        status: "completed",
        content: [],
        locations: [],
        rawInput: {
          steps: [{ title: "新增本地预检与钩子脚本", status: "in_progress" }],
        },
      },
      {
        id: "tool-steps-2",
        type: "toolCall",
        toolCallId: "steps-2",
        name: "update_steps",
        title: "Run update_steps",
        kind: "other",
        status: "completed",
        content: [],
        locations: [],
        rawInput: {
          steps: [
            { title: "新增本地预检与钩子脚本", status: "completed" },
            { title: "配置根与桌面端打包脚本", status: "completed" },
          ],
        },
      },
      {
        id: "m-1",
        type: "agentMessage",
        text: "全部步骤已完成。",
        blocks: [{ type: "text", text: "全部步骤已完成。" }],
      },
    ];

    // 结束后默认收起队列卡片，汇总行左右两块分别控制执行过程与步骤队列，位于最终回复上方
    const timelineHtml = renderToStaticMarkup(
      <CodingTimeline
        items={items}
        startedAtMs={1_700_000_000_000}
        completedAtMs={1_700_000_012_000}
      />,
    );
    expect(timelineHtml).not.toContain('data-slot="coding-plan-card"');
    expect(timelineHtml).toContain('data-slot="coding-plan-toggle"');
    expect(timelineHtml).toContain("已执行 12s");
    expect(timelineHtml).toContain("2/2 步");
    expect(timelineHtml).not.toContain("Run update_steps");
    const tracePos = timelineHtml.indexOf("已执行 12s");
    const togglePos = timelineHtml.indexOf('data-slot="coding-plan-toggle"');
    const replyPos = timelineHtml.indexOf("全部步骤已完成。");
    expect(tracePos).toBeGreaterThan(-1);
    expect(togglePos).toBeGreaterThan(tracePos);
    expect(replyPos).toBeGreaterThan(togglePos);

    // 运行中任务队列直接置顶在执行过程与思维链上方
    const runningTimelineHtml = renderToStaticMarkup(
      <CodingTimeline
        isRunning
        items={[
          items[0] as AgentTimelineItem,
          items[1] as AgentTimelineItem,
          {
            id: "tool-steps-running",
            type: "toolCall",
            toolCallId: "steps-running",
            name: "update_steps",
            title: "Run update_steps",
            kind: "other",
            status: "completed",
            content: [],
            locations: [],
            rawInput: {
              steps: [
                { title: "新增本地预检与钩子脚本", status: "completed" },
                { title: "配置根与桌面端打包脚本", status: "in_progress" },
              ],
            },
          },
        ]}
      />,
    );
    expect(runningTimelineHtml).toContain('data-slot="coding-plan-card"');
    expect(runningTimelineHtml).toContain("新增本地预检与钩子脚本");
    expect(runningTimelineHtml).toContain("配置根与桌面端打包脚本");
    expect(runningTimelineHtml).not.toContain("Run update_steps");
    expect(runningTimelineHtml.indexOf('data-slot="coding-plan-card"')).toBeLessThan(
      runningTimelineHtml.indexOf("执行过程 · 1 项 · 思考中"),
    );
  });
});
