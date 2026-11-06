import type { ChatMessage, MessagePart, ToolPart } from "@sololab/protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MessageBubble } from "./message-bubble.tsx";

const t = (text: string): MessagePart[] => (text ? [{ type: "text", text }] : []);

const base: ChatMessage = {
  id: "m",
  seq: 1,
  sessionId: "main",
  role: "assistant",
  parts: t(
    "好，周报草稿写好了：本周完成 P0 第 1 到 7 步，骨架已经能在本地跑通。**下周开始做登录。**",
  ),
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
      parts: t("帮我把这周的进展整理成周报，重点写 P0 骨架搭到哪一步了。"),
    },
  },
};

/** 右键点气泡出菜单：复制（先选中文字就只复制选中的部分）、重新生成。 */
export const Assistant: Story = {};

export const Streaming: Story = {
  args: {
    message: {
      ...base,
      parts: t("好的。这周 P0 一共推进了 7 步，先说结论："),
      status: "streaming",
    },
  },
};

/** 刚开始，还一个字都没有。 */
export const Thinking: Story = {
  args: { message: { ...base, parts: t(""), status: "streaming" } },
};

export const Stopped: Story = {
  args: {
    message: { ...base, parts: t("好的，下周的计划分三块：先把登录做完，"), status: "stopped" },
  },
};

export const ErrorAfterText: Story = {
  args: {
    message: {
      ...base,
      parts: t("好的，我先把这周的提交记录过一遍，"),
      status: "error",
      error: { code: "rate_limited", detail: "模型服务说请求太频繁，稍等再试" },
    },
  },
};

export const ErrorEmpty: Story = {
  args: {
    message: {
      ...base,
      parts: t(""),
      status: "error",
      error: { code: "unauthorized", detail: "服务返回 401，Key 不对或者没有权限" },
    },
  },
};

const timeCall: ToolPart = {
  type: "tool",
  toolCallId: "c1",
  toolName: "current_time",
  input: { timeZone: "Asia/Shanghai" },
  state: "done",
  output: { local: "2026年11月5日星期四 GMT+8 12:00:00" },
  durationMs: 12,
};

/** 先说一句、调工具、再接着回答：按片段顺序排成「气泡、卡片、气泡」。 */
export const WithToolCall: Story = {
  args: {
    message: {
      ...base,
      parts: [
        { type: "reasoning", text: "用户问时间，查一下。" },
        ...t("我查一下现在的时间。"),
        timeCall,
        ...t("现在是 **11 月 5 日星期四中午 12 点**。"),
      ],
    },
  },
};

/** 工具正在调用：卡片显示「调用中…」，下面没有「正在思考」。 */
export const ToolRunning: Story = {
  args: {
    message: {
      ...base,
      status: "streaming",
      parts: [{ ...timeCall, state: "running", output: undefined, durationMs: undefined }],
    },
  },
};

/** 工具出错，模型接着解释。 */
export const ToolError: Story = {
  args: {
    message: {
      ...base,
      parts: [
        {
          ...timeCall,
          input: { timeZone: "火星/基地" },
          state: "error",
          output: undefined,
          error: "不认识的时区：火星/基地",
        },
        ...t("这个时区我不认识，换成北京时间可以吗？"),
      ],
    },
  },
};
