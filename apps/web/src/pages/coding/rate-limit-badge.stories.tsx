import type { Meta, StoryObj } from "@storybook/react-vite";
import { RateLimitBadge } from "./rate-limit-badge.tsx";

const meta = {
  title: "Coding/额度",
  component: RateLimitBadge,
} satisfies Meta<typeof RateLimitBadge>;
export default meta;
type Story = StoryObj<typeof meta>;
export const TwoWindows: Story = {
  args: {
    primary: { usedPercent: 33, windowDurationMins: 300, resetsAt: 1794100000 },
    secondary: { usedPercent: 84, windowDurationMins: 10080, resetsAt: 1794500000 },
  },
};
export const WeeklyOnly: Story = {
  args: {
    primary: { usedPercent: 56, windowDurationMins: 10080, resetsAt: null },
    secondary: null,
  },
};
