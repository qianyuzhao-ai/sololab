import type { Meta, StoryObj } from "@storybook/react-vite";
import { TooltipProvider } from "../../components/ui/tooltip.tsx";
import { RateLimitBadge } from "./rate-limit-badge.tsx";

const meta = {
  title: "Coding/额度",
  component: RateLimitBadge,
  decorators: [
    (Story) => (
      <TooltipProvider>
        <Story />
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof RateLimitBadge>;
export default meta;
type Story = StoryObj<typeof meta>;
export const TwoWindows: Story = {
  args: {
    primary: { usedPercent: 33, windowDurationMins: 300, resetsAt: 1794100000 },
    secondary: { usedPercent: 84, windowDurationMins: 10080, resetsAt: null },
  },
};
