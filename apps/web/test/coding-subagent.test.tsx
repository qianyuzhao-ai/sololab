import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  type AgentSessionState,
  type AgentTimelineItem,
  createSessionState,
} from "../src/lib/coding/session-reducer.ts";
import {
  extractSessionActiveSubagents,
  extractTurnSubagents,
  isSubagentSpawnToolCall,
  summarizeSubagents,
} from "../src/lib/coding/subagent.ts";
import { CodingSessionPanel } from "../src/pages/coding/coding-session-panel.tsx";
import { CodingSubagentsCard } from "../src/pages/coding/coding-subagents-card.tsx";
import { CodingTimeline } from "../src/pages/coding/coding-timeline.tsx";

const I18N_SURVEY_INPUT = {
  Model: "flash",
  Prompt:
    "Survey the SoloLab codebase to inventory everything needed for English UI localization and language switching in Settings.",
  Role: "i18n Codebase Surveyor",
  TypeName: "research",
};

describe("coding subagent helpers", () => {
  it("解析 Antigravity invoke_subagent：运行中保持后台工作中，轮次结束后收敛为已完成", () => {
    const items: AgentTimelineItem[] = [
      {
        id: "tool-sub-1",
        type: "toolCall",
        toolCallId: "sub-1",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        kind: "other",
        status: "completed",
        startedAtMs: 1_700_000_000_000,
        completedAtMs: 1_700_000_000_600,
        rawInput: I18N_SURVEY_INPUT,
        rawOutput: {
          conversationId: "conv-sub-1",
          status: "launched in background",
        },
        content: [],
        locations: [],
      },
    ];

    const running = extractTurnSubagents(items, { isRunning: true });
    expect(running.consumedItemIds.has("tool-sub-1")).toBe(true);
    expect(running.subagents).toHaveLength(1);
    expect(running.subagents[0]).toMatchObject({
      id: "conv-sub-1",
      toolCallId: "sub-1",
      sessionId: "conv-sub-1",
      role: "i18n Codebase Surveyor",
      typeName: "research",
      model: "flash",
      status: "running",
      background: true,
    });
    expect(running.subagents[0]?.output).toBeUndefined();

    // 轮次结束后不再假转圈，自动收敛为已完成
    const finished = extractTurnSubagents(items, { isRunning: false });
    expect(finished.subagents[0]?.status).toBe("completed");
  });

  it("关联同轮 send_message、manage_subagents(kill) 与 Codex wait_agent", () => {
    const agyItems: AgentTimelineItem[] = [
      {
        id: "tool-spawn",
        type: "toolCall",
        toolCallId: "tc-spawn",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        status: "completed",
        rawInput: { ...I18N_SURVEY_INPUT, Workspace: "branch" },
        rawOutput: { conversationId: "conv-42", message: "Started subagent in background" },
        content: [],
        locations: [],
      },
      {
        id: "tool-msg",
        type: "toolCall",
        toolCallId: "tc-msg",
        name: "send_message",
        title: "Run send_message",
        status: "completed",
        rawInput: { Recipient: "conv-42", Message: "顺便也检查一下 Electron 托盘菜单" },
        content: [],
        locations: [],
      },
      {
        id: "tool-kill",
        type: "toolCall",
        toolCallId: "tc-kill",
        name: "manage_subagents",
        title: "Run manage_subagents",
        status: "completed",
        rawInput: { Action: "kill", ConversationIds: ["conv-42"] },
        content: [],
        locations: [],
      },
    ];

    const agy = extractTurnSubagents(agyItems, { isRunning: true });
    expect(agy.consumedItemIds.has("tool-spawn")).toBe(true);
    expect(agy.consumedItemIds.has("tool-msg")).toBe(true);
    expect(agy.consumedItemIds.has("tool-kill")).toBe(true);
    expect(agy.subagents[0]?.workspace).toBe("branch");
    expect(agy.subagents[0]?.followUps).toHaveLength(1);
    expect(agy.subagents[0]?.followUps[0]?.text).toBe("顺便也检查一下 Electron 托盘菜单");
    expect(agy.subagents[0]?.status).toBe("cancelled");

    // Codex spawn_agent + wait_agent
    const codexItems: AgentTimelineItem[] = [
      {
        id: "tool-codex-spawn",
        type: "toolCall",
        toolCallId: "tc-c1",
        name: "spawn_agent",
        title: "spawn_agent",
        status: "completed",
        rawInput: {
          nickname: "Schema Inspector",
          agent_type: "explorer",
          message: "检查 SQLite 迁移脚本",
        },
        rawOutput: { agent_id: "ag-9", status: "started" },
        content: [],
        locations: [],
      },
      {
        id: "tool-codex-wait",
        type: "toolCall",
        toolCallId: "tc-c2",
        name: "wait_agent",
        title: "wait_agent",
        status: "completed",
        rawInput: { ids: ["ag-9"] },
        content: [
          {
            type: "content",
            content: { type: "text", text: "全部迁移脚本兼容向前升级。" },
          },
        ],
        locations: [],
      },
    ];

    const codex = extractTurnSubagents(codexItems, { isRunning: true });
    expect(codex.consumedItemIds.has("tool-codex-spawn")).toBe(true);
    expect(codex.consumedItemIds.has("tool-codex-wait")).toBe(true);
    expect(codex.subagents[0]).toMatchObject({
      id: "ag-9",
      role: "Schema Inspector",
      typeName: "explorer",
      status: "completed",
      output: "全部迁移脚本兼容向前升级。",
    });
  });

  it("兼容 Claude Code Agent/Task（同步执行）且不误识别无关工具", () => {
    const claudeItems: AgentTimelineItem[] = [
      {
        id: "tool-claude",
        type: "toolCall",
        toolCallId: "tc-claude",
        name: "Agent",
        title: "Agent",
        status: "in_progress",
        rawInput: {
          description: "Explore auth middleware",
          subagent_type: "Explore",
          model: "haiku",
          prompt: "Find all places where OAuth tokens are refreshed.",
        },
        content: [],
        locations: [],
      },
    ];
    const parsed = extractTurnSubagents(claudeItems, { isRunning: true });
    expect(parsed.subagents[0]).toMatchObject({
      role: "Explore auth middleware",
      typeName: "Explore",
      model: "haiku",
      status: "running",
    });

    expect(
      isSubagentSpawnToolCall({
        name: "Task",
        title: "Task",
        status: "completed",
        rawInput: { unrelated: 123 },
      }),
    ).toBe(false);
  });

  it("合并 ACP 原生 subagent_update 状态与子会话实时步骤", () => {
    const childState: AgentSessionState = {
      ...createSessionState({ hydrated: true }),
      turns: [
        {
          id: "ct-1",
          status: "inProgress",
          items: [
            {
              id: "ct-tc-1",
              type: "toolCall",
              toolCallId: "c-1",
              title: "读取 apps/web/src/lib/preferences.ts",
              kind: "read",
              status: "in_progress",
              content: [],
              locations: [],
            },
          ],
        },
      ],
    };

    const items: AgentTimelineItem[] = [
      {
        id: "tool-acp",
        type: "toolCall",
        toolCallId: "tc-acp",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        status: "completed",
        rawInput: I18N_SURVEY_INPUT,
        content: [{ type: "session", sessionId: "child-sess-1" }],
        locations: [],
      },
    ];

    const res = extractTurnSubagents(items, {
      isRunning: false,
      subagentSnapshots: {
        "child-sess-1": {
          sessionId: "child-sess-1",
          title: "i18n Codebase Surveyor",
          state: "running",
          canCancel: true,
        },
      },
      childSessions: { "child-sess-1": childState },
    });

    expect(res.subagents[0]?.status).toBe("running");
    expect(res.subagents[0]?.childActivity).toEqual({
      stepCount: 1,
      activeLabel: "读取 apps/web/src/lib/preferences.ts",
      canCancel: true,
      recentSteps: [
        {
          id: "ct-tc-1",
          title: "读取 apps/web/src/lib/preferences.ts",
          status: "in_progress",
          kind: "read",
        },
      ],
    });
    expect(summarizeSubagents(res.subagents)).toEqual({
      total: 1,
      running: 1,
      waiting: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      allDone: false,
    });
  });
});

describe("CodingSubagentsCard、CodingTimeline 与 CodingSessionPanel 渲染", () => {
  it("CodingTimeline 独立展示子智能体卡片并排在执行过程下方、最终回复上方，且不再显示裸 Run invoke_subagent", () => {
    const items: AgentTimelineItem[] = [
      {
        id: "u-1",
        type: "userMessage",
        blocks: [{ type: "text", text: "盘点英文国际化改动" }],
      },
      {
        id: "th-1",
        type: "thought",
        text: "先派一个子智能体做全仓盘点。",
      },
      {
        id: "tc-sub-1",
        type: "toolCall",
        toolCallId: "sub-1",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        kind: "other",
        status: "completed",
        startedAtMs: 1_700_000_000_000,
        completedAtMs: 1_700_000_012_000,
        rawInput: I18N_SURVEY_INPUT,
        rawOutput: { conversationId: "conv-sub-1", status: "launched in background" },
        content: [],
        locations: [],
      },
      {
        id: "m-1",
        type: "agentMessage",
        text: "盘点结果已整理完成。",
        blocks: [{ type: "text", text: "盘点结果已整理完成。" }],
      },
    ];

    const runningHtml = renderToStaticMarkup(
      <CodingTimeline items={items.slice(0, 3)} isRunning />,
    );
    expect(runningHtml).toContain('data-slot="coding-subagents-card"');
    expect(runningHtml).toContain("i18n Codebase Surveyor");
    expect(runningHtml).toContain("research");
    expect(runningHtml).toContain("flash");
    expect(runningHtml).toContain("工作中");
    expect(runningHtml).toContain("animate-spin");
    expect(runningHtml).not.toContain("Run invoke_subagent");
    // 卡片默认收起单条详情，不直接把大段 Prompt 铺在对话里
    expect(runningHtml).not.toContain("Survey the SoloLab codebase");

    const doneHtml = renderToStaticMarkup(<CodingTimeline items={items} isRunning={false} />);
    expect(doneHtml).toContain('data-slot="coding-subagents-card"');
    expect(doneHtml).toContain("已完成");
    expect(doneHtml).not.toContain("animate-spin");
    expect(doneHtml).not.toContain("Run invoke_subagent");
    const tracePos = doneHtml.indexOf("执行过程 · 1 项");
    const subPos = doneHtml.indexOf('data-slot="coding-subagents-card"');
    const replyPos = doneHtml.indexOf("盘点结果已整理完成。");
    expect(tracePos).toBeGreaterThan(-1);
    expect(subPos).toBeGreaterThan(tracePos);
    expect(replyPos).toBeGreaterThan(subPos);
  });

  it("CodingSubagentsCard 在多子智能体并行与失败/停止时正确汇总状态", () => {
    const html = renderToStaticMarkup(
      <CodingSubagentsCard
        subagents={[
          {
            id: "s1",
            role: "Codebase Surveyor",
            typeName: "research",
            model: "flash",
            status: "running",
            followUps: [],
          },
          {
            id: "s2",
            role: "Menu Auditor",
            typeName: "research",
            status: "completed",
            followUps: [],
          },
          {
            id: "s3",
            role: "Old Task",
            status: "cancelled",
            followUps: [],
          },
        ]}
      />,
    );
    expect(html).toContain("Codebase Surveyor");
    expect(html).toContain("Menu Auditor");
    expect(html).toContain("1/3");
    expect(html).toContain("已停止 1");
  });

  it("CodingSessionPanel 同步展示运行中的子智能体，且不在进行中的工具中重复列出", () => {
    const state: AgentSessionState = {
      ...createSessionState({ hydrated: true }),
      turns: [
        {
          id: "t-1",
          status: "inProgress",
          items: [
            {
              id: "tc-sub-active",
              type: "toolCall",
              toolCallId: "sub-active",
              name: "invoke_subagent",
              title: "Run invoke_subagent",
              kind: "other",
              status: "in_progress",
              rawInput: I18N_SURVEY_INPUT,
              content: [],
              locations: [],
            },
            {
              id: "tc-build",
              type: "toolCall",
              toolCallId: "build-1",
              title: "pnpm build",
              kind: "execute",
              status: "in_progress",
              content: [],
              locations: [],
            },
          ],
        },
      ],
    };

    const activeSubs = extractSessionActiveSubagents(state);
    expect(activeSubs).toHaveLength(1);
    expect(activeSubs[0]?.subagent.role).toBe("i18n Codebase Surveyor");

    const panelHtml = renderToStaticMarkup(
      <CodingSessionPanel sessionId="sess-1" sessionState={state} />,
    );
    expect(panelHtml).toContain('aria-label="运行中的子智能体"');
    expect(panelHtml).toContain("i18n Codebase Surveyor");
    expect(panelHtml).toContain("research · flash");
    expect(panelHtml).toContain("pnpm build");
    expect(panelHtml).not.toContain("Run invoke_subagent");
  });
});
