import type { Meta, StoryObj } from "@storybook/react-vite";
import { StepIndicator } from "./step-indicator.tsx";

const steps = ["欢迎", "模型", "关于你", "第一个 agent"];

const meta = {
  title: "组件/StepIndicator 进度条",
  component: StepIndicator,
  args: { current: 2, steps },
  argTypes: { current: { control: { type: "range", min: 1, max: 4 } } },
} satisfies Meta<typeof StepIndicator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** 四步各自的样子。 */
export const AllSteps: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {[1, 2, 3, 4].map((n) => (
        <StepIndicator key={n} current={n} steps={steps} />
      ))}
    </div>
  ),
};
