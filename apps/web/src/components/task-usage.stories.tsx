import type { ChatMessage } from "@sololab/protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { TaskUsage } from "./task-usage.tsx";

const reply: ChatMessage = {
  id: "r",
  seq: 1,
  sessionId: "task-1",
  role: "assistant",
  parts: [],
  status: "done",
  error: null,
  model: "test",
  createdAt: 0,
  usage: { inputTokens: 1200, outputTokens: 300, totalTokens: 1500 },
};
const meta = {
  title: "组件/TaskUsage 任务用量",
  component: TaskUsage,
  args: { taskId: "task-1", messages: [reply], synced: true },
} satisfies Meta<typeof TaskUsage>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Complete: Story = {};
export const Missing: Story = { args: { messages: [{ ...reply, usage: null }] } };
export const Partial: Story = {
  args: { messages: [reply, { ...reply, id: "r2", seq: 2, usage: null }] },
};
export const Streaming: Story = {
  args: { messages: [reply, { ...reply, id: "r2", seq: 2, status: "streaming", usage: null }] },
};
export const Loading: Story = { args: { synced: false } };
