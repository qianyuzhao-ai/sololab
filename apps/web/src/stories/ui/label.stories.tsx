import type { Meta, StoryObj } from "@storybook/react-vite";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Label } from "../../components/ui/label.tsx";

const meta = { title: "shadcn/Label 标签", component: Label } satisfies Meta<typeof Label>;
export default meta;
type Story = StoryObj<typeof meta>;

export const InputLabel: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-2">
      <Label htmlFor="label-name">名称</Label>
      <Input id="label-name" placeholder="点击标签也能聚焦输入框" />
    </div>
  ),
};

export const CheckboxLabel: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Checkbox id="label-notifications" />
      <Label htmlFor="label-notifications">任务完成时通知我</Label>
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div className="group flex w-80 flex-col gap-2" data-disabled="true">
      <Label htmlFor="label-disabled">不可修改的名称</Label>
      <Input id="label-disabled" defaultValue="SoloLab" disabled />
    </div>
  ),
};
