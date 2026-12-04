import type { UsageDailyPoint } from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { UsageHeatmap } from "./usage-heatmap.tsx";

const NOW_MS = Date.parse("2026-12-04T12:00:00+08:00");

function buildSampleDaily(): UsageDailyPoint[] {
  const points: UsageDailyPoint[] = [];
  const end = new Date(NOW_MS);
  for (let offset = 365; offset >= 0; offset -= 1) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset);
    if ((offset * 7 + d.getDay()) % 5 === 0) continue;
    const wave = ((offset * 13) % 17) + 1;
    const totalTokens = wave * 250_000;
    const requests = wave * 8;
    const estimatedCostUsd = Number((wave * 1.45).toFixed(2));
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    points.push({
      date,
      requests,
      inputTokens: Math.round(totalTokens * 0.25),
      outputTokens: Math.round(totalTokens * 0.1),
      cachedReadTokens: Math.round(totalTokens * 0.65),
      totalTokens,
      estimatedCostUsd,
    });
  }
  return points;
}

const SAMPLE_DAILY = buildSampleDaily();

const SINGLE_DAY_SAMPLE: UsageDailyPoint[] = [
  {
    date: "2026-12-04",
    requests: 10,
    inputTokens: 300_000,
    outputTokens: 100_000,
    cachedReadTokens: 800_000,
    totalTokens: 1_200_000,
    estimatedCostUsd: 0.35,
  },
];

function HeatmapDemo({
  daily,
  weeks = 53,
  variant = "default",
}: {
  daily: UsageDailyPoint[];
  weeks?: number;
  variant?: "default" | "compact";
}) {
  return (
    <div className={variant === "compact" ? "max-w-[720px] p-6" : "max-w-4xl p-6"}>
      <UsageHeatmap daily={daily} nowMs={NOW_MS} weeks={weeks} variant={variant} />
    </div>
  );
}

const meta: Meta<typeof HeatmapDemo> = {
  title: "Components/UsageHeatmap",
  component: HeatmapDemo,
};

export default meta;
type Story = StoryObj<typeof HeatmapDemo>;

export const Active53Weeks: Story = {
  args: {
    daily: SAMPLE_DAILY,
  },
};

export const SingleDay: Story = {
  args: {
    daily: SINGLE_DAY_SAMPLE,
    weeks: 36,
  },
};

export const Empty: Story = {
  args: {
    daily: [],
  },
};

export const CompactNewChat: Story = {
  args: {
    daily: SAMPLE_DAILY,
    weeks: 36,
    variant: "compact",
  },
};
