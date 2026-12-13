import type { Meta, StoryObj } from "@storybook/react-vite";
import { CodingSubagentsCard } from "./coding-subagents-card.tsx";

const NOW = Date.now();

const meta = {
  title: "Coding/子智能体卡片",
  component: CodingSubagentsCard,
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-2xl p-6">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CodingSubagentsCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SingleRunning: Story = {
  args: {
    subagents: [
      {
        id: "sub-i18n",
        toolCallId: "tc-sub-1",
        role: "i18n Codebase Surveyor",
        typeName: "research",
        model: "flash",
        status: "running",
        background: true,
        startedAtMs: NOW - 14_000,
        prompt:
          "Survey the SoloLab codebase to inventory everything needed for English UI localization and language switching in Settings:\n\n1. All files containing Chinese UI strings in `apps/web/src/` and `apps/desktop/src/`.\n2. How Settings UI and preferences persistence currently work.\n3. Third-party UI libraries that render their own localized strings.",
        followUps: [],
      },
    ],
  },
};

export const ParallelWithChildActivity: Story = {
  args: {
    onCancelSubagent: async () => {},
    subagents: [
      {
        id: "sub-1",
        sessionId: "child-sess-1",
        toolCallId: "tc-1",
        role: "i18n Codebase Surveyor",
        typeName: "research",
        model: "flash",
        status: "running",
        background: true,
        startedAtMs: NOW - 23_000,
        prompt: "盘点前端页面与设置页中的中文文案以及本地持久化机制。",
        followUps: [],
        childActivity: {
          stepCount: 7,
          activeLabel: "读取 apps/web/src/lib/preferences.ts",
          canCancel: true,
          recentSteps: [
            { id: "s1", title: "搜索 apps/web/src 中文字符", status: "completed", kind: "search" },
            {
              id: "s2",
              title: "读取 apps/web/src/lib/preferences.ts",
              status: "in_progress",
              kind: "read",
            },
          ],
        },
      },
      {
        id: "sub-2",
        sessionId: "child-sess-2",
        toolCallId: "tc-2",
        role: "Desktop Menu Auditor",
        typeName: "research",
        model: "flash_lite",
        workspace: "branch",
        workspacePaths: ["/Users/hugo/.gemini/antigravity-cli/worktrees/sub-2"],
        transcriptPath:
          "/Users/hugo/.gemini/antigravity-cli/brain/child-sess-2/.system_generated/logs/transcript.jsonl",
        status: "completed",
        startedAtMs: NOW - 23_000,
        completedAtMs: NOW - 11_000,
        prompt: "排查 Electron 主进程原生菜单、托盘与更新弹窗里的中文文案。",
        output:
          "已盘点 `app-menu.ts`、`usage-tray.ts` 与 `updater.ts`，共 42 处文案可统一接入 locale。",
        followUps: [],
      },
      {
        id: "sub-3",
        toolCallId: "tc-3",
        role: "Test Runner",
        typeName: "self",
        model: "pro",
        status: "waiting",
        startedAtMs: NOW - 10_000,
        prompt: "运行桌面端菜单与偏好设置单测并确认全部通过。",
        followUps: [],
      },
    ],
  },
};

export const CompletedAndFailed: Story = {
  args: {
    subagents: [
      {
        id: "sub-done",
        toolCallId: "tc-done",
        role: "Codebase Researcher",
        typeName: "research",
        model: "flash",
        status: "completed",
        startedAtMs: NOW - 40_000,
        completedAtMs: NOW - 26_500,
        prompt: "调研 CodingTimeline 与 CodingSessionPanel 的数据流。",
        output:
          "已完成调研：\n- `CodingTimeline` 负责渲染执行过程与计划卡片\n- `CodingSessionPanel` 展示当前活跃工具",
        followUps: [],
      },
      {
        id: "sub-fail",
        toolCallId: "tc-fail",
        role: "Remote Fetcher",
        typeName: "research",
        status: "failed",
        startedAtMs: NOW - 35_000,
        completedAtMs: NOW - 31_000,
        prompt: "拉取外部文档页面并总结接口规范。",
        error: "网络请求被沙箱拦截，无法访问外部地址。",
        followUps: [],
      },
      {
        id: "sub-cancel",
        toolCallId: "tc-cancel",
        role: "Old Indexer",
        typeName: "self",
        status: "cancelled",
        startedAtMs: NOW - 30_000,
        completedAtMs: NOW - 28_000,
        prompt: "重建旧索引缓存。",
        followUps: [],
      },
    ],
  },
};
