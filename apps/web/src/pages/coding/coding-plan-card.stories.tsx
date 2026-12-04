import type { Meta, StoryObj } from "@storybook/react-vite";
import type { CodingPlan } from "../../lib/coding/plan.ts";
import { CodingPlanCard } from "./coding-plan-card.tsx";

const runningPlan: CodingPlan = {
  steps: [
    { title: "新增本地预检与钩子脚本", status: "completed" },
    { title: "配置根与桌面端打包脚本", status: "completed" },
    { title: "精简 PR CI 并新增发布工作流", status: "in_progress" },
    { title: "补充单元测试并更新工程文档", status: "pending" },
    { title: "激活钩子并运行全量验证", status: "pending" },
    { title: "本地提交并核验仓库状态", status: "pending" },
  ],
};

const completedPlan: CodingPlan = {
  steps: runningPlan.steps.map((step) => ({ ...step, status: "completed" as const })),
};

const mixedPlan: CodingPlan = {
  explanation: "优先修复打包脚本错误，其余非阻塞检查按情况跳过。",
  steps: [
    { title: "检查本地签名证书配置", status: "completed" },
    { title: "执行 arm64 安装包构建", status: "failed" },
    { title: "等待未完成的公证轮询", status: "in_progress" },
    { title: "上传测试环境产物", status: "skipped" },
    { title: "更新 release 文档", status: "pending" },
  ],
};

const meta = {
  title: "Coding/执行计划卡片",
  component: CodingPlanCard,
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-180 p-4">
        <Story />
      </div>
    ),
  ],
  args: {
    plan: runningPlan,
    variant: "docked",
    isRunning: true,
  },
} satisfies Meta<typeof CodingPlanCard>;

export default meta;

export const DockedRunning: StoryObj<typeof meta> = {};

export const DockedAllDoneCollapsed: StoryObj<typeof meta> = {
  args: {
    plan: completedPlan,
    variant: "docked",
    isRunning: true,
  },
};

export const InlineCollapsedHistory: StoryObj<typeof meta> = {
  args: {
    plan: completedPlan,
    variant: "inline",
    isRunning: false,
  },
};

export const InlineMixedExpanded: StoryObj<typeof meta> = {
  args: {
    plan: mixedPlan,
    variant: "inline",
    isRunning: false,
    defaultOpen: true,
  },
};
