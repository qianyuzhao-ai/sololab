import type { UsageDailyPoint } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import { buildUsageHeatmap, HEATMAP_TOKENS_SCALE_FLOOR } from "../src/lib/usage-heatmap.ts";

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
    const grid = buildUsageHeatmap([], { weeks: 53, nowMs: NOW_MS });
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

  it("按每日 Token 消耗与基准下限计算强度等级，微量用量不会被顶满成 4 级", () => {
    const highDay = [makePoint("2026-12-04", { totalTokens: 1_200_000 })];
    const highGrid = buildUsageHeatmap(highDay, { weeks: 36, nowMs: NOW_MS });
    expect(highGrid.weeks.at(-1)?.[4]?.level).toBe(4);
    expect(highGrid.weeks.at(-1)?.[4]?.totalTokens).toBe(1_200_000);

    const tinyDay = [makePoint("2026-12-04", { totalTokens: 20_000 })];
    const tinyGrid = buildUsageHeatmap(tinyDay, { weeks: 36, nowMs: NOW_MS });
    expect(tinyGrid.weeks.at(-1)?.[4]?.level).toBe(1);
    expect(tinyGrid.scaleMax).toBe(HEATMAP_TOKENS_SCALE_FLOOR);
  });

  it("3 天与 4 天等值不发生等级跳变，且单日极大离群值不会压扁正常天数梯度的 P95 分级", () => {
    const threeEqual = [
      makePoint("2026-12-02", { totalTokens: 100_000 }),
      makePoint("2026-12-03", { totalTokens: 100_000 }),
      makePoint("2026-12-04", { totalTokens: 100_000 }),
    ];
    const fourEqual = [makePoint("2026-12-01", { totalTokens: 100_000 }), ...threeEqual];

    const grid3 = buildUsageHeatmap(threeEqual, { weeks: 36, nowMs: NOW_MS });
    const grid4 = buildUsageHeatmap(fourEqual, { weeks: 36, nowMs: NOW_MS });
    expect(grid3.weeks.at(-1)?.[4]?.level).toBe(1);
    expect(grid4.weeks.at(-1)?.[4]?.level).toBe(1);
    expect(grid4.weeks.at(-1)?.[1]?.level).toBe(1);

    const withOutlier: UsageDailyPoint[] = [
      makePoint("2026-11-23", { totalTokens: 120_000 }),
      makePoint("2026-11-24", { totalTokens: 250_000 }),
      makePoint("2026-11-25", { totalTokens: 400_000 }),
      makePoint("2026-11-26", { totalTokens: 550_000 }),
      makePoint("2026-11-27", { totalTokens: 700_000 }),
      makePoint("2026-11-28", { totalTokens: 850_000 }),
      makePoint("2026-11-29", { totalTokens: 1_000_000 }),
      makePoint("2026-11-30", { totalTokens: 1_150_000 }),
      makePoint("2026-12-01", { totalTokens: 1_300_000 }),
      makePoint("2026-12-02", { totalTokens: 1_450_000 }),
      makePoint("2026-12-03", { totalTokens: 1_600_000 }),
      // 极端尖峰
      makePoint("2026-12-04", { totalTokens: 50_000_000 }),
    ];

    const gridOutlier = buildUsageHeatmap(withOutlier, { weeks: 36, nowMs: NOW_MS });
    expect(gridOutlier.maxValue).toBe(50_000_000);
    expect(gridOutlier.scaleMax).toBe(1_600_000);
    expect(gridOutlier.weeks.at(-1)?.[3]?.level).toBe(4);
    expect(gridOutlier.weeks.at(-1)?.[4]?.level).toBe(4);
    expect(gridOutlier.weeks.at(-2)?.[0]?.level).toBe(1);
  });

  it("准确统计窗口内的 totalValue、activeDays、maxValue、scaleMax 并排除窗口外和未来日期", () => {
    const daily: UsageDailyPoint[] = [
      makePoint("2025-01-01", { totalTokens: 9_999_999 }),
      makePoint("2026-12-01", { totalTokens: 0 }),
      makePoint("2026-12-02", { totalTokens: 200_000 }),
      makePoint("2026-12-04", { totalTokens: 400_000 }),
      makePoint("2026-12-05", { totalTokens: 8_888_888 }),
    ];

    const grid = buildUsageHeatmap(daily, { weeks: 36, nowMs: NOW_MS });
    expect(grid.activeDays).toBe(2);
    expect(grid.totalValue).toBe(600_000);
    expect(grid.maxValue).toBe(400_000);
    expect(grid.scaleMax).toBe(HEATMAP_TOKENS_SCALE_FLOOR);
  });

  it("生成不重叠的月份标签且按列距至少隔开 2 列", () => {
    const grid = buildUsageHeatmap([], { weeks: 53, nowMs: NOW_MS });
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
