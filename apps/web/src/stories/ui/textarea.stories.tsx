import type { Meta, StoryObj } from "@storybook/react-vite";
import { Textarea } from "../../components/ui/textarea.tsx";

const meta = {
  title: "shadcn/Textarea 多行输入",
  component: Textarea,
  args: { placeholder: "输入你的想法…", "aria-label": "内容" },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Textarea>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Filled: Story = { args: { defaultValue: "整理今天的想法。\n先做一件小事。" } };
export const Focus: Story = { args: { autoFocus: true } };
export const Invalid: Story = { args: { "aria-invalid": true } };
export const Disabled: Story = { args: { disabled: true } };
export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <Textarea aria-label="默认" placeholder="输入你的想法…" />
      <Textarea aria-label="已填写" defaultValue={"整理今天的想法。\n先做一件小事。"} />
      <Textarea aria-label="出错" placeholder="输入你的想法…" aria-invalid />
      <Textarea aria-label="不可用" placeholder="输入你的想法…" disabled />
    </div>
  ),
};
