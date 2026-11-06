import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus } from "lucide-react";
import { Toggle } from "../../components/ui/toggle.tsx";

const meta = { title: "shadcn/Toggle 切换按钮", component: Toggle } satisfies Meta<typeof Toggle>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Variants: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {(["default", "outline"] as const).map((variant) => (
        <div key={variant} className="flex items-center gap-4">
          {(["sm", "default", "lg"] as const).map((size) => (
            <Toggle key={size} variant={variant} size={size} aria-label={`${variant} ${size}`}>
              <Plus />
            </Toggle>
          ))}
        </div>
      ))}
    </div>
  ),
};
export const States: Story = {
  render: () => (
    <div className="flex items-center gap-6">
      <Toggle aria-label="关闭">
        <Plus />
      </Toggle>
      <Toggle defaultPressed aria-label="开启">
        <Plus />
      </Toggle>
      <Toggle disabled aria-label="不可用">
        <Plus />
      </Toggle>
      <Toggle variant="outline" aria-invalid aria-label="出错">
        <Plus />
      </Toggle>
    </div>
  ),
};
export const WithText: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Toggle>选项</Toggle>
      <Toggle>
        <Plus />
        选项
      </Toggle>
    </div>
  ),
};
