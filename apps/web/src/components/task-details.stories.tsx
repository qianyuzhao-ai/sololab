import type { Meta, StoryObj } from "@storybook/react-vite";
import { TaskDetails } from "./task-details.tsx";

const task = {
  id: "task-1",
  fromAgentId: "primary",
  toAgentId: "worker",
  brief: "整理 Durable Objects 的计费方式，说明 WebSocket 休眠的影响。",
  expectedOutput: "三条要点，附资料来源。",
  status: "running" as const,
  result: null,
  question: null,
  error: null,
  createdAt: 0,
  updatedAt: 0,
};
const meta = {
  title: "组件/TaskDetails 任务详情",
  component: TaskDetails,
  args: { task, fromName: "管家", toName: "研究员" },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TaskDetails>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Running: Story = {};
export const Pending: Story = { args: { task: { ...task, status: "pending" } } };
export const NeedsInput: Story = {
  args: { task: { ...task, status: "needs_input", question: "需要按哪个地区和方案计算？" } },
};
export const Done: Story = {
  args: {
    task: {
      ...task,
      status: "done",
      result:
        "## 计费说明\n\n- 按请求数和运行时长计费。\n- 休眠期间不收运行时长费用。\n- 存储另计。",
    },
  },
};
export const Failed: Story = {
  args: { task: { ...task, status: "failed", error: "模型服务返回 429，请稍后再试。" } },
};
export const Cancelled: Story = { args: { task: { ...task, status: "cancelled" } } };
