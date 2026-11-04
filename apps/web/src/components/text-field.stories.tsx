import type { Meta, StoryObj } from "@storybook/react-vite";
import { TextField } from "./text-field.tsx";

const meta = {
  title: "组件/TextField 输入框",
  component: TextField,
  args: { label: "邮箱", placeholder: "you@example.com" },
  decorators: [(Story) => <div className="w-[360px]">{Story()}</div>],
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const WithHelper: Story = {
  args: { label: "API Key", helper: "只保存在你的账号里，界面上只显示末尾几位" },
};

export const ErrorState: Story = {
  args: { label: "邮箱", defaultValue: "you@example", error: "邮箱格式不对，再检查一下" },
};

export const Disabled: Story = {
  args: { label: "邮箱", defaultValue: "you@example.com", disabled: true },
};

/** 内容很长时不换行，在框里横向滚动。 */
export const LongValue: Story = {
  args: {
    label: "Base URL",
    defaultValue: "https://api.example-relay.com/v1/some/really/long/path/that/keeps/going",
  },
};
