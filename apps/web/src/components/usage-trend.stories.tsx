import type { Meta, StoryObj } from "@storybook/react-vite";
import { UsageTrend } from "./usage-trend.tsx";

const meta = {
  title: "组件/UsageTrend 用量趋势",
  component: UsageTrend,
  args: {
    days: [
      { day: "2026-11-01", tokens: 1200 },
      { day: "2026-11-02", tokens: 4500 },
      { day: "2026-11-03", tokens: 0 },
      { day: "2026-11-04", tokens: 2800 },
    ],
  },
} satisfies Meta<typeof UsageTrend>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Daily: Story = {};
export const Empty: Story = { args: { days: [] } };
export const Zero: Story = { args: { days: [{ day: "2026-11-01", tokens: 0 }] } };
