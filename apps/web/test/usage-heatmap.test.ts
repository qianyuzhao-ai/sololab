import type { UsageDailyPoint } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import { buildUsageHeatmap, HEATMAP_METRIC_SCALE_FLOOR } from "../src/lib/usage-heatmap.ts";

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

  it("单日混合指标在三个维度下得出不同强度等级，且微量用量不会被顶满成 4 级", () => {
    const mixedDay = [
      makePoint("2026-12-04", {
        totalTokens: 1_200_000,
        requests: 10,
        estimatedCostUsd: 0.35,
      }),
    ];

    const byTokens = buildUsageHeatmap(mixedDay, "totalTokens", { weeks: 36, nowMs: NOW_MS });
    const byRequests = buildUsageHeatmap(mixedDay, "requests", { weeks: 36, nowMs: NOW_MS });
    const byCost = buildUsageHeatmap(mixedDay, "estimatedCostUsd", { weeks: 36, nowMs: NOW_MS });

    expect(byTokens.weeks.at(-1)?.[4]?.level).toBe(4);
    expect(byRequests.weeks.at(-1)?.[4]?.level).toBe(2);
    expect(byCost.weeks.at(-1)?.[4]?.level).toBe(1);

    const tinyDay = [
      makePoint("2026-12-04", {
        totalTokens: 20_000,
        requests: 1,
        estimatedCostUsd: 0.02,
      }),
    ];
    expect(
      buildUsageHeatmap(tinyDay, "totalTokens", { weeks: 36, nowMs: NOW_MS }).weeks.at(-1)?.[4]
        ?.level,
    ).toBe(1);
    expect(
      buildUsageHeatmap(tinyDay, "requests", { weeks: 36, nowMs: NOW_MS }).weeks.at(-1)?.[4]?.level,
    ).toBe(1);
    expect(
      buildUsageHeatmap(tinyDay, "estimatedCostUsd", { weeks: 36, nowMs: NOW_MS }).weeks.at(-1)?.[4]
        ?.level,
    ).toBe(1);
  });

  it("多日非相关指标下各维度热点分布相互独立", () => {
    const daily: UsageDailyPoint[] = [
      // 2026-12-02: 高 Token（高缓存 Flash）
      makePoint("2026-12-02", { totalTokens: 2_000_000, requests: 4, estimatedCostUsd: 0.4 }),
      // 2026-12-03: 高请求（高频轻问答）
      makePoint("2026-12-03", { totalTokens: 300_000, requests: 80, estimatedCostUsd: 0.9 }),
      // 2026-12-04: 高成本（高单价 Opus）
      makePoint("2026-12-04", { totalTokens: 500_000, requests: 8, estimatedCostUsd: 12.0 }),
    ];

    const byTokens = buildUsageHeatmap(daily, "totalTokens", { weeks: 36, nowMs: NOW_MS }).weeks.at(
      -1,
    );
    expect(byTokens?.[2]?.level).toBe(4);
    expect(byTokens?.[3]?.level).toBeLessThan(4);
    expect(byTokens?.[4]?.level).toBeLessThan(4);

    const byRequests = buildUsageHeatmap(daily, "requests", { weeks: 36, nowMs: NOW_MS }).weeks.at(
      -1,
    );
    expect(byRequests?.[2]?.level).toBeLessThan(4);
    expect(byRequests?.[3]?.level).toBe(4);
    expect(byRequests?.[4]?.level).toBeLessThan(4);

    const byCost = buildUsageHeatmap(daily, "estimatedCostUsd", {
      weeks: 36,
      nowMs: NOW_MS,
    }).weeks.at(-1);
    expect(byCost?.[2]?.level).toBeLessThan(4);
    expect(byCost?.[3]?.level).toBeLessThan(4);
    expect(byCost?.[4]?.level).toBe(4);
  });

  it("3 天与 4 天等值不发生等级跳变，且单日极大离群值不会压扁正常天数梯度的 P95 分级", () => {
    const threeEqual = [
      makePoint("2026-12-02", { totalTokens: 100_000 }),
      makePoint("2026-12-03", { totalTokens: 100_000 }),
      makePoint("2026-12-04", { totalTokens: 100_000 }),
    ];
    const fourEqual = [makePoint("2026-12-01", { totalTokens: 100_000 }), ...threeEqual];

    const grid3 = buildUsageHeatmap(threeEqual, "totalTokens", { weeks: 36, nowMs: NOW_MS });
    const grid4 = buildUsageHeatmap(fourEqual, "totalTokens", { weeks: 36, nowMs: NOW_MS });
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

    const gridOutlier = buildUsageHeatmap(withOutlier, "totalTokens", {
      weeks: 36,
      nowMs: NOW_MS,
    });
    expect(gridOutlier.maxValue).toBe(50_000_000);
    expect(gridOutlier.scaleMax).toBe(1_600_000);
    expect(gridOutlier.weeks.at(-1)?.[3]?.level).toBe(4);
    expect(gridOutlier.weeks.at(-1)?.[4]?.level).toBe(4);
    expect(gridOutlier.weeks.at(-2)?.[0]?.level).toBe(1);
  });

  it("准确统计窗口内的 totalValue、activeDays、maxValue、scaleMax 并排除窗口外和未来日期", () => {
    const daily: UsageDailyPoint[] = [
      makePoint("2025-01-01", { totalTokens: 9_999_999, requests: 999, estimatedCostUsd: 99 }),
      makePoint("2026-12-01", { totalTokens: 0, requests: 0, estimatedCostUsd: 0 }),
      makePoint("2026-12-02", { totalTokens: 200_000, requests: 12, estimatedCostUsd: 0.6 }),
      makePoint("2026-12-04", { totalTokens: 400_000, requests: 24, estimatedCostUsd: 1.2 }),
      makePoint("2026-12-05", { totalTokens: 8_888_888, requests: 888, estimatedCostUsd: 88 }),
    ];

    const tokenGrid = buildUsageHeatmap(daily, "totalTokens", { weeks: 36, nowMs: NOW_MS });
    expect(tokenGrid.activeDays).toBe(2);
    expect(tokenGrid.totalValue).toBe(600_000);
    expect(tokenGrid.maxValue).toBe(400_000);
    expect(tokenGrid.scaleMax).toBe(HEATMAP_METRIC_SCALE_FLOOR.totalTokens);

    const requestGrid = buildUsageHeatmap(daily, "requests", { weeks: 36, nowMs: NOW_MS });
    expect(requestGrid.activeDays).toBe(2);
    expect(requestGrid.totalValue).toBe(36);
    expect(requestGrid.maxValue).toBe(24);
    expect(requestGrid.scaleMax).toBe(HEATMAP_METRIC_SCALE_FLOOR.requests);

    const costGrid = buildUsageHeatmap(daily, "estimatedCostUsd", { weeks: 36, nowMs: NOW_MS });
    expect(costGrid.activeDays).toBe(2);
    expect(costGrid.totalValue).toBeCloseTo(1.8, 6);
    expect(costGrid.maxValue).toBeCloseTo(1.2, 6);
    expect(costGrid.scaleMax).toBe(HEATMAP_METRIC_SCALE_FLOOR.estimatedCostUsd);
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
