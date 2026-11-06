import type { Meta, StoryObj } from "@storybook/react-vite";
import { Progress } from "../../components/ui/progress.tsx";

const meta = { title: "shadcn/Progress 进度", component: Progress } satisfies Meta<typeof Progress>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Values: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-4">
      {[0, 50, 100].map((value) => (
        <Progress key={value} value={value} aria-label={`进度 ${value}%`} />
      ))}
    </div>
  ),
};
