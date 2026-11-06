import type { Meta, StoryObj } from "@storybook/react-vite";
import { Input } from "../../components/ui/input.tsx";

const meta = {
  title: "shadcn/Input 输入框",
  component: Input,
  args: { placeholder: "请输入名称", "aria-label": "名称" },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Input>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Filled: Story = { args: { defaultValue: "SoloLab" } };
export const Focus: Story = { args: { autoFocus: true } };
export const Invalid: Story = { args: { "aria-invalid": true, defaultValue: "名称已存在" } };
export const Disabled: Story = { args: { disabled: true } };
export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <Input aria-label="默认" placeholder="请输入名称" />
      <Input aria-label="已填写" defaultValue="SoloLab" />
      <Input aria-label="出错" defaultValue="名称已存在" aria-invalid />
      <Input aria-label="不可用" placeholder="请输入名称" disabled />
    </div>
  ),
};
