import type { Meta, StoryObj } from "@storybook/react-vite";
import { SoloLabMascot } from "./sololab-mascot.tsx";

const meta = {
  title: "组件/SoloLab 小人",
  component: SoloLabMascot,
} satisfies Meta<typeof SoloLabMascot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Static: Story = {
  args: { animated: false, className: "size-12" },
};

export const Animated: Story = {
  args: { animated: true, className: "size-12" },
};

export const ReplyingStatus: Story = {
  render: () => (
    <p role="status" className="flex w-fit items-center gap-2 text-sm text-muted-foreground">
      <SoloLabMascot animated className="size-5 shrink-0" />
      <span className="shimmer motion-reduce:shimmer-none">模型回复中</span>
    </p>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-end gap-4">
      <SoloLabMascot animated className="size-4" />
      <SoloLabMascot animated className="size-5" />
      <SoloLabMascot animated className="size-8" />
      <SoloLabMascot animated className="size-12" />
    </div>
  ),
};
