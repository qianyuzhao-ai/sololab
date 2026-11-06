import type { Meta, StoryObj } from "@storybook/react-vite";
import { Switch } from "../../components/ui/switch.tsx";

const meta = { title: "shadcn/Switch 开关", component: Switch } satisfies Meta<typeof Switch>;
export default meta;
type Story = StoryObj<typeof meta>;
export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-6">
      {(["default", "sm"] as const).map((size) => (
        <div key={size} className="flex items-center gap-6">
          <Switch size={size} aria-label="关闭" />
          <Switch size={size} defaultChecked aria-label="开启" />
          <Switch size={size} disabled aria-label="关闭且不可用" />
          <Switch size={size} defaultChecked disabled aria-label="开启且不可用" />
          <Switch size={size} aria-invalid aria-label="出错" />
        </div>
      ))}
    </div>
  ),
};
export const Focus: Story = { args: { autoFocus: true, "aria-label": "聚焦开关" } };
