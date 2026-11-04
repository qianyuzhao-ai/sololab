import type { Meta, StoryObj } from "@storybook/react-vite";
import { TextArea } from "./text-area.tsx";

const meta = {
  title: "组件/TextArea 多行输入框",
  component: TextArea,
  args: { label: "背景", placeholder: "职业、在做的事", helper: "写得越具体，agent 回答越贴合你" },
  decorators: [(Story) => <div className="w-[480px]">{Story()}</div>],
} satisfies Meta<typeof TextArea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** 内容多了往下长，到 240 以后在框里滚动。 */
export const LongText: Story = {
  args: {
    defaultValue: "独立开发者，平时写 TypeScript，在做一个多 agent 的个人工作台。\n"
      .repeat(8)
      .trim(),
  },
};

export const ErrorState: Story = { args: { error: "最多 2000 个字" } };
