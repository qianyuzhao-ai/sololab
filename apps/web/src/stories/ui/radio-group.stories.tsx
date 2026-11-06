import type { Meta, StoryObj } from "@storybook/react-vite";
import { RadioGroup, RadioGroupItem } from "../../components/ui/radio-group.tsx";

const meta = { title: "shadcn/Radio Group 单选组", component: RadioGroup } satisfies Meta<
  typeof RadioGroup
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  render: () => (
    <RadioGroup defaultValue="local" aria-label="运行方式">
      {[
        { value: "local", label: "本地" },
        { value: "cloud", label: "云端" },
        { value: "auto", label: "自动" },
      ].map(({ value, label }) => (
        <label key={value} htmlFor={`radio-${value}`} className="flex items-center gap-2 text-sm">
          <RadioGroupItem id={`radio-${value}`} value={value} />
          {label}
        </label>
      ))}
    </RadioGroup>
  ),
};
export const States: Story = {
  render: () => (
    <div className="flex items-center gap-6">
      <RadioGroup defaultValue="on" aria-label="普通">
        <RadioGroupItem value="off" aria-label="未选中" />
        <RadioGroupItem value="on" aria-label="已选中" />
      </RadioGroup>
      <RadioGroup defaultValue="on" disabled aria-label="不可用">
        <RadioGroupItem value="off" aria-label="未选中" />
        <RadioGroupItem value="on" aria-label="已选中" />
      </RadioGroup>
      <RadioGroup defaultValue="on" aria-label="出错">
        <RadioGroupItem value="off" aria-invalid aria-label="未选中" />
        <RadioGroupItem value="on" aria-invalid aria-label="已选中" />
      </RadioGroup>
    </div>
  ),
};
