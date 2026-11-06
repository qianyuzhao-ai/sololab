import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";

const meta = { title: "shadcn/Collapsible 折叠区", component: Collapsible } satisfies Meta<
  typeof Collapsible
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  render: () => (
    <Collapsible className="w-80 rounded-md border border-border p-3">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost">
          查看工具详情
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3 text-sm">
        参数与结果，支持键盘展开和关闭。
      </CollapsibleContent>
    </Collapsible>
  ),
};
export const Open: Story = {
  ...Default,
  args: { defaultOpen: true },
  render: (args) => (
    <Collapsible {...args} className="w-80 rounded-md border border-border p-3">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost">
          查看最终结果
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3 text-sm">任务已完成。</CollapsibleContent>
    </Collapsible>
  ),
};
