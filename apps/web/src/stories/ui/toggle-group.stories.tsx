import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowRight, Check, Plus } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";

const meta = {
  title: "shadcn/Toggle Group 切换按钮组",
  component: ToggleGroup,
  args: { type: "single" },
} satisfies Meta<typeof ToggleGroup>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  variant = "default",
  size = "default",
  spacing = 2,
  orientation = "horizontal",
  disabled = false,
}: {
  variant?: "default" | "outline";
  size?: "sm" | "default" | "lg";
  spacing?: number;
  orientation?: "horizontal" | "vertical";
  disabled?: boolean;
}) {
  return (
    <ToggleGroup
      type="single"
      defaultValue="b"
      variant={variant}
      size={size}
      spacing={spacing}
      orientation={orientation}
      disabled={disabled}
    >
      <ToggleGroupItem value="a" aria-label="新建">
        <Plus />
      </ToggleGroupItem>
      <ToggleGroupItem value="b" aria-label="选中">
        <Check />
      </ToggleGroupItem>
      <ToggleGroupItem value="c" aria-label="下一步">
        <ArrowRight />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
export const Variants: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {(["default", "outline"] as const).map((variant) => (
        <div key={variant} className="flex items-center gap-6">
          {(["sm", "default", "lg"] as const).map((size) => (
            <Example key={size} variant={variant} size={size} />
          ))}
        </div>
      ))}
    </div>
  ),
};
export const Connected: Story = {
  render: () => (
    <div className="flex items-start gap-6">
      <Example spacing={0} />
      <Example variant="outline" spacing={0} />
      <Example variant="outline" spacing={0} orientation="vertical" />
    </div>
  ),
};
export const Disabled: Story = { render: () => <Example variant="outline" disabled /> };
