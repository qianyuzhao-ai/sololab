import type { Meta, StoryObj } from "@storybook/react-vite";
import { Select } from "./select.tsx";

const meta = {
  title: "组件/Select 下拉选择",
  component: Select,
  args: {
    label: "默认模型",
    options: [
      { value: "deepseek-chat", label: "deepseek-chat" },
      { value: "deepseek-reasoner", label: "deepseek-reasoner" },
    ],
  },
  decorators: [(Story) => <div className="w-[360px]">{Story()}</div>],
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const WithHelper: Story = { args: { helper: "新建 agent 时默认用这个模型" } };

/** 还没测试连接，拿不到模型列表。 */
export const Empty: Story = { args: { options: [], emptyText: "测试连接成功后才能选" } };
