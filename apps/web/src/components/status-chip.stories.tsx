import type { Meta, StoryObj } from "@storybook/react-vite";
import { StatusChip } from "./status-chip.tsx";

const meta = {
  title: "组件/StatusChip 状态标签",
  component: StatusChip,
  args: { tone: "running", children: "执行中" },
  argTypes: {
    tone: {
      control: "inline-radio",
      options: ["running", "waiting", "done", "failed", "neutral"],
    },
    children: { control: "text" },
  },
} satisfies Meta<typeof StatusChip>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 单个标签，可以在下方控制面板里切换语气和文字。 */
export const Playground: Story = {};

/** Task 状态机的 6 个状态，跟架构文档第 5 节对应。 */
export const TaskStatuses: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <StatusChip tone="neutral">等待开始</StatusChip>
      <StatusChip tone="running">执行中</StatusChip>
      <StatusChip tone="waiting">等待回答</StatusChip>
      <StatusChip tone="done">已完成</StatusChip>
      <StatusChip tone="failed">失败</StatusChip>
      <StatusChip tone="neutral">已取消</StatusChip>
    </div>
  ),
};

/** 文字很长时不换行，标签跟着变宽。 */
export const LongText: Story = {
  args: { tone: "waiting", children: "已断开，30 秒后重连（第 6 次）" },
};
