import type { Meta, StoryObj } from "@storybook/react-vite";
import { Separator } from "../../components/ui/separator.tsx";

const meta = { title: "shadcn/Separator 分隔线", component: Separator } satisfies Meta<
  typeof Separator
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  render: () => (
    <div className="flex w-64 flex-col gap-4">
      <span className="text-sm">上方内容</span>
      <Separator />
      <span className="text-sm">下方内容</span>
    </div>
  ),
};
export const Vertical: Story = {
  render: () => (
    <div className="flex h-8 items-center gap-4 text-sm">
      <span>项目</span>
      <Separator orientation="vertical" />
      <span>设置</span>
    </div>
  ),
};
