import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bar, BarChart, XAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "../../components/ui/chart.tsx";

const meta = {
  title: "shadcn/Chart 图表",
  component: ChartContainer,
  args: {
    className: "h-48 w-96",
    config: { tokens: { label: "已知 token", color: "var(--sl-color-primary)" } },
    children: (
      <BarChart
        accessibilityLayer
        data={[
          { day: "11-01", tokens: 1200 },
          { day: "11-02", tokens: 4500 },
        ]}
      >
        <XAxis dataKey="day" tickLine={false} axisLine={false} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="tokens" fill="var(--color-tokens)" isAnimationActive={false} />
      </BarChart>
    ),
  },
} satisfies Meta<typeof ChartContainer>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Bars: Story = {};
