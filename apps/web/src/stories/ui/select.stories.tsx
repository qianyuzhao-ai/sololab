import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";

const meta = { title: "shadcn/Select 选择器", component: Select } satisfies Meta<typeof Select>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  open = false,
  size = "default",
  value,
  disabled = false,
  invalid = false,
}: {
  open?: boolean;
  size?: "default" | "sm";
  value?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <Select defaultOpen={open} defaultValue={value} disabled={disabled}>
      <SelectTrigger size={size} aria-label="运行方式" aria-invalid={invalid}>
        <SelectValue placeholder="选择运行方式" />
      </SelectTrigger>
      <SelectContent position="popper" className="w-40">
        <SelectGroup>
          <SelectLabel>运行方式</SelectLabel>
          <SelectItem value="local">本地</SelectItem>
          <SelectItem value="cloud">云端</SelectItem>
          <SelectItem value="auto">自动</SelectItem>
          <SelectSeparator />
          <SelectItem value="other" disabled>
            其他
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
export const Default: Story = { render: () => <Example /> };
export const Open: Story = { render: () => <Example open value="local" /> };
export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Example value="local" />
      <Example size="sm" value="local" />
    </div>
  ),
};
export const States: Story = {
  render: () => (
    <div className="flex items-center gap-6">
      <Example />
      <Example value="local" />
      <Example disabled />
      <Example invalid />
    </div>
  ),
};
