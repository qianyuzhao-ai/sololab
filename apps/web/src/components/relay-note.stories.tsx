import type { Meta, StoryObj } from "@storybook/react-vite";
import { RelayNote } from "./relay-note.tsx";

const meta = {
  title: "组件/RelayNote 转达",
  component: RelayNote,
  args: {
    agentName: "研究员",
    agentColor: "blue",
    direction: "from",
    title: "完成了任务：查一下 Durable Objects 的计费方式",
    body: "按请求数和运行时长计费；空闲的 WebSocket 在休眠时不计时长。\n存储另算，按 GB·月。",
  },
  decorators: [
    (Story) => (
      <div className="w-[720px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RelayNote>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 任务结果：点一下展开。 */
export const TaskDone: Story = {};

/** 工作 agent 提问。 */
export const Question: Story = {
  args: { title: "提了个问题", body: "要按哪个地区的价格算？" },
};

/** 任务失败：内容是红字。 */
export const Failed: Story = {
  args: { title: "任务失败了", body: "超时：10 分钟一直没有进展", failed: true },
};

/** 当前 agent 发出去的。 */
export const To: Story = {
  args: { direction: "to", title: "回答了问题", body: "按美东的价格算。" },
};

/** 工作 agent 的窗口里：主 agent 派来的任务，默认展开。 */
export const IncomingTask: Story = {
  args: {
    agentName: "管家",
    agentColor: "purple",
    title: "派来的任务",
    body: "主 agent「管家」交给你一个任务。\n\n任务：查一下 Durable Objects 的计费方式\n\n期望交回：三条要点",
    defaultOpen: true,
  },
};
