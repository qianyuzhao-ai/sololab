import type { UsageDailyPoint } from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import type { HeatmapMetric } from "../lib/usage-heatmap.ts";
import { UsageHeatmap } from "./usage-heatmap.tsx";

const NOW_MS = Date.parse("2026-12-04T12:00:00+08:00");

function buildSampleDaily(): UsageDailyPoint[] {
  const points: UsageDailyPoint[] = [];
  const end = new Date(NOW_MS);
  for (let offset = 365; offset >= 0; offset -= 1) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset);
    if ((offset * 7 + d.getDay()) % 5 === 0) continue;

    let totalTokens: number;
    let requests: number;
    let estimatedCostUsd: number;

    const archetype = offset % 7;
    if (archetype === 0) {
      // 高缓存低费用 Flash 日：大量 Tokens，低请求数，低成本
      totalTokens = 3_200_000 + ((offset * 19) % 7) * 200_000;
      requests = 10 + (offset % 5);
      estimatedCostUsd = Number((0.38 + (offset % 4) * 0.09).toFixed(2));
    } else if (archetype === 2) {
      // 少请求高单价 Opus 日：高成本，中等 Tokens，少请求
      totalTokens = 680_000 + ((offset * 11) % 5) * 90_000;
      requests = 6 + (offset % 4);
      estimatedCostUsd = Number((9.5 + (offset % 6) * 1.4).toFixed(2));
    } else if (archetype === 4) {
      // 高频轻问答日：高请求数，较低 Tokens，低成本
      totalTokens = 260_000 + ((offset * 7) % 5) * 45_000;
      requests = 72 + ((offset * 3) % 24);
      estimatedCostUsd = Number((0.9 + (offset % 5) * 0.2).toFixed(2));
    } else {
      const tokenWave = ((offset * 13 + 3) % 10) + 1;
      const reqWave = ((offset * 5 + 7) % 9) + 1;
      const costWave = ((offset * 11 + 2) % 8) + 1;
      totalTokens = tokenWave * 120_000;
      requests = reqWave * 3;
      estimatedCostUsd = Number((costWave * 0.32).toFixed(2));
    }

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
  initialMetric = "totalTokens",
  weeks = 53,
  variant = "default",
}: {
  daily: UsageDailyPoint[];
  initialMetric?: HeatmapMetric;
  weeks?: number;
  variant?: "default" | "compact";
}) {
  const [metric, setMetric] = useState<HeatmapMetric>(initialMetric);
  return (
    <div className={variant === "compact" ? "max-w-[720px] p-6" : "max-w-4xl p-6"}>
      <UsageHeatmap
        daily={daily}
        metric={metric}
        onMetricChange={setMetric}
        nowMs={NOW_MS}
        weeks={weeks}
        variant={variant}
      />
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
    initialMetric: "totalTokens",
  },
};

export const RequestsMetric: Story = {
  args: {
    daily: SAMPLE_DAILY,
    initialMetric: "requests",
  },
};

export const CostMetric: Story = {
  args: {
    daily: SAMPLE_DAILY,
    initialMetric: "estimatedCostUsd",
  },
};

export const SingleDay: Story = {
  args: {
    daily: SINGLE_DAY_SAMPLE,
    initialMetric: "totalTokens",
    weeks: 36,
  },
};

export const Empty: Story = {
  args: {
    daily: [],
    initialMetric: "totalTokens",
  },
};

export const CompactNewChat: Story = {
  args: {
    daily: SAMPLE_DAILY,
    initialMetric: "totalTokens",
    weeks: 36,
    variant: "compact",
  },
};
