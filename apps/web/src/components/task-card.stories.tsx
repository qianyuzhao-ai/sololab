import type { Meta, StoryObj } from "@storybook/react-vite";
import { TaskCard } from "./task-card.tsx";

const meta = {
  title: "组件/TaskCard 任务卡片",
  component: TaskCard,
  args: {
    agentName: "研究员",
    agentColor: "blue",
    title: "查一下 Durable Objects 的计费方式",
    status: "running",
    action: (
      <a href="#task" className="inline-block py-2 text-primary hover:underline">
        查看执行过程 →
      </a>
    ),
  },
  decorators: [
    (Story) => (
      <div className="w-[480px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TaskCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 跟 Figma 一样的 6 种状态。 */
export const AllStatuses: Story = {
  render: (args) => (
    <div className="flex flex-col gap-4">
      <TaskCard {...args} status="running" />
      <TaskCard {...args} status="pending" />
      <TaskCard {...args} status="needs_input" detail="要按哪个地区的价格算？" />
      <TaskCard
        {...args}
        status="done"
        detail="按请求数和运行时长计费，空闲的 WebSocket 不收钱；存储按 GB·月另算。"
      />
      <TaskCard {...args} status="failed" detail="超时：10 分钟一直没有进展" />
      <TaskCard {...args} status="cancelled" />
    </div>
  ),
};

/** 任务内容很长：标题截到两行。 */
export const LongTitle: Story = {
  args: {
    title:
      "把这周所有关于 Cloudflare Durable Objects 的资料整理一下，重点看计费、休眠、存储上限和 SQLite 的限制，最后列一个跟 D1 的对比表，写清楚各自适合放什么数据",
  },
};

export const Loading: Story = { args: { status: "loading" } };
export const Unavailable: Story = {
  args: { status: "unavailable", detail: "执行它的 agent 已被删除。" },
};
