import type { UsageDailyPoint } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import { buildUsageHeatmap } from "../src/lib/usage-heatmap.ts";

// 2026-12-04 是周五（weekday 索引 4，周一=0 ... 周日=6）。
const NOW_MS = new Date(2026, 11, 4, 12, 0, 0).getTime();

function makePoint(date: string, overrides: Partial<UsageDailyPoint> = {}): UsageDailyPoint {
  return {
    date,
    requests: 10,
    inputTokens: 10_000,
    outputTokens: 2_000,
    cachedReadTokens: 5_000,
    totalTokens: 17_000,
    estimatedCostUsd: 0.25,
    ...overrides,
  };
}

describe("usage-heatmap", () => {
  it("生成 53 列 × 7 天矩阵，最后一列包含当天且周末未到日期标为 isFuture", () => {
    const grid = buildUsageHeatmap([], "totalTokens", { weeks: 53, nowMs: NOW_MS });
    expect(grid.weeks).toHaveLength(53);
    for (const column of grid.weeks) {
      expect(column).toHaveLength(7);
      expect(column[0]?.weekdayLabel).toBe("周一");
      expect(column[6]?.weekdayLabel).toBe("周日");
    }

    const lastWeek = grid.weeks.at(-1);
    expect(lastWeek?.[4]?.date).toBe("2026-12-04");
    expect(lastWeek?.[4]?.isToday).toBe(true);
    expect(lastWeek?.[4]?.isFuture).toBe(false);
    expect(lastWeek?.[5]?.date).toBe("2026-12-05");
    expect(lastWeek?.[5]?.isFuture).toBe(true);
    expect(lastWeek?.[6]?.date).toBe("2026-12-06");
    expect(lastWeek?.[6]?.isFuture).toBe(true);
  });

  it("支持按 Tokens / 请求 / 成本 切换计算强度等级（0~4）", () => {
    const daily: UsageDailyPoint[] = [
      makePoint("2026-11-30", { totalTokens: 10_000, requests: 2, estimatedCostUsd: 0.1 }),
      makePoint("2026-12-01", { totalTokens: 50_000, requests: 10, estimatedCostUsd: 0.5 }),
      makePoint("2026-12-02", { totalTokens: 150_000, requests: 20, estimatedCostUsd: 1.5 }),
      makePoint("2026-12-03", { totalTokens: 400_000, requests: 60, estimatedCostUsd: 4.0 }),
      makePoint("2026-12-04", { totalTokens: 900_000, requests: 120, estimatedCostUsd: 9.0 }),
    ];

    const byTokens = buildUsageHeatmap(daily, "totalTokens", { weeks: 53, nowMs: NOW_MS });
    const lastTokensWeek = byTokens.weeks.at(-1);
    expect(lastTokensWeek?.[0]?.level).toBe(1);
    expect(lastTokensWeek?.[4]?.level).toBe(4);
    expect(lastTokensWeek?.[4]?.totalTokens).toBe(900_000);
    expect(byTokens.weeks[0]?.[0]?.level).toBe(0);

    const byRequests = buildUsageHeatmap(daily, "requests", { weeks: 53, nowMs: NOW_MS });
    expect(byRequests.weeks.at(-1)?.[4]?.value).toBe(120);
    expect(byRequests.weeks.at(-1)?.[4]?.level).toBe(4);

    const byCost = buildUsageHeatmap(daily, "estimatedCostUsd", { weeks: 53, nowMs: NOW_MS });
    expect(byCost.weeks.at(-1)?.[4]?.value).toBe(9.0);
    expect(byCost.weeks.at(-1)?.[4]?.level).toBe(4);
  });

  it("生成不重叠的月份标签且按列距至少隔开 2 列", () => {
    const grid = buildUsageHeatmap([], "totalTokens", { weeks: 53, nowMs: NOW_MS });
    expect(grid.monthLabels.length).toBeGreaterThanOrEqual(11);
    for (let i = 1; i < grid.monthLabels.length; i += 1) {
      const prev = grid.monthLabels[i - 1];
      const curr = grid.monthLabels[i];
      if (prev && curr) {
        expect(curr.weekIndex - prev.weekIndex).toBeGreaterThanOrEqual(2);
      }
    }
    expect(grid.monthLabels.at(-1)?.label).toBe("12月");
  });
});
