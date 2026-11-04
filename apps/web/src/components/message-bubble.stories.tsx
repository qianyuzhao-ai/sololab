import type { ChatMessage } from "@sololab/protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MessageBubble } from "./message-bubble.tsx";

const base: ChatMessage = {
  id: "m",
  seq: 1,
  role: "assistant",
  text: "好，周报草稿写好了：本周完成 P0 第 1 到 7 步，骨架已经能在本地跑通。**下周开始做登录。**",
  status: "done",
  error: null,
  model: "deepseek-chat",
  createdAt: 0,
};

const meta = {
  title: "组件/MessageBubble 消息",
  component: MessageBubble,
  args: { message: base, onRegenerate: () => {} },
  decorators: [(Story) => <div className="w-[720px]">{Story()}</div>],
} satisfies Meta<typeof MessageBubble>;

export default meta;
type Story = StoryObj<typeof meta>;

export const User: Story = {
  args: {
    message: {
      ...base,
      role: "user",
      text: "帮我把这周的进展整理成周报，重点写 P0 骨架搭到哪一步了。",
    },
  },
};

/** 悬停时出现复制、重新生成。 */
export const Assistant: Story = {};

export const Streaming: Story = {
  args: {
    message: { ...base, text: "好的。这周 P0 一共推进了 7 步，先说结论：", status: "streaming" },
  },
};

/** 刚开始，还一个字都没有。 */
export const Thinking: Story = { args: { message: { ...base, text: "", status: "streaming" } } };

export const Stopped: Story = {
  args: { message: { ...base, text: "好的，下周的计划分三块：先把登录做完，", status: "stopped" } },
};

export const ErrorAfterText: Story = {
  args: {
    message: {
      ...base,
      text: "好的，我先把这周的提交记录过一遍，",
      status: "error",
      error: { code: "rate_limited", detail: "模型服务说请求太频繁，稍等再试" },
    },
  },
};

export const ErrorEmpty: Story = {
  args: {
    message: {
      ...base,
      text: "",
      status: "error",
      error: { code: "unauthorized", detail: "服务返回 401，Key 不对或者没有权限" },
    },
  },
};
