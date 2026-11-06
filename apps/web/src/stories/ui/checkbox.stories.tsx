import type { Meta, StoryObj } from "@storybook/react-vite";
import { Checkbox } from "../../components/ui/checkbox.tsx";

const meta = { title: "shadcn/Checkbox 复选框", component: Checkbox } satisfies Meta<
  typeof Checkbox
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const States: Story = {
  render: () => (
    <div className="flex items-center gap-6">
      <Checkbox aria-label="未选中" />
      <Checkbox defaultChecked aria-label="已选中" />
      <Checkbox checked="indeterminate" aria-label="部分选中" />
      <Checkbox disabled aria-label="未选中且不可用" />
      <Checkbox defaultChecked disabled aria-label="已选中且不可用" />
      <Checkbox aria-invalid aria-label="出错" />
    </div>
  ),
};
export const Focus: Story = { args: { autoFocus: true, "aria-label": "聚焦复选框" } };
