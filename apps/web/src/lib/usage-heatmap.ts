import type { UsageDailyPoint } from "@sololab/desktop/api";

export type HeatmapMetric = "totalTokens" | "requests" | "estimatedCostUsd";
export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

export type HeatmapCell = {
  date: string;
  weekday: number;
  weekdayLabel: string;
  isFuture: boolean;
  isToday: boolean;
  value: number;
  level: HeatmapLevel;
  totalTokens: number;
  requests: number;
  estimatedCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
};

export type HeatmapMonthLabel = {
  weekIndex: number;
  label: string;
};

export type HeatmapGrid = {
  weeks: HeatmapCell[][];
  monthLabels: HeatmapMonthLabel[];
  totalWeeks: number;
  maxValue: number;
  scaleMax: number;
  totalValue: number;
  activeDays: number;
};

/** 各指标的日基准参考上限，避免单日或低用量日期被强制顶满至最亮等级。 */
export const HEATMAP_METRIC_SCALE_FLOOR: Record<HeatmapMetric, number> = {
  totalTokens: 1_000_000,
  requests: 30,
  estimatedCostUsd: 3,
};

/** 相对上限的分级阈值比例（对应等级 1/2/3 的上限比例，超过最后一个比例为等级 4）。 */
export const HEATMAP_LEVEL_RATIOS = [0.15, 0.4, 0.7] as const;

const WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] as const;
const DEFAULT_WEEKS = 53;

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function metricValue(point: UsageDailyPoint | undefined, metric: HeatmapMetric): number {
  if (!point) return 0;
  if (metric === "requests") return Math.max(0, point.requests);
  if (metric === "estimatedCostUsd") return Math.max(0, point.estimatedCostUsd);
  return Math.max(0, point.totalTokens);
}

function computeLevel(value: number, scaleMax: number): HeatmapLevel {
  if (value <= 0 || scaleMax <= 0) return 0;
  const ratio = value / scaleMax;
  if (ratio <= HEATMAP_LEVEL_RATIOS[0]) return 1;
  if (ratio <= HEATMAP_LEVEL_RATIOS[1]) return 2;
  if (ratio <= HEATMAP_LEVEL_RATIOS[2]) return 3;
  return 4;
}

/**
 * 构建 53 周 × 7 天的本地日期热力图矩阵（每列 7 格：周一到周日）。
 */
export function buildUsageHeatmap(
  daily: readonly UsageDailyPoint[],
  metric: HeatmapMetric,
  options: { weeks?: number; nowMs?: number } = {},
): HeatmapGrid {
  const totalWeeks = Math.max(1, Math.floor(options.weeks ?? DEFAULT_WEEKS));
  const now = new Date(options.nowMs ?? Date.now());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = formatLocalDate(today);
  const mondayOffset = (today.getDay() + 6) % 7;
  const currentMonday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - mondayOffset,
  );
  const startMonday = new Date(
    currentMonday.getFullYear(),
    currentMonday.getMonth(),
    currentMonday.getDate() - (totalWeeks - 1) * 7,
  );

  const byDate = new Map<string, UsageDailyPoint>();
  for (const item of daily) {
    byDate.set(item.date, item);
  }

  const weeks: HeatmapCell[][] = [];
  const monthLabels: HeatmapMonthLabel[] = [];
  const nonZeroValues: number[] = [];
  let maxValue = 0;
  let totalValue = 0;
  let activeDays = 0;

  for (let weekIndex = 0; weekIndex < totalWeeks; weekIndex += 1) {
    const column: HeatmapCell[] = [];
    let monthCandidate: string | null = null;

    for (let weekday = 0; weekday < 7; weekday += 1) {
      const cellDate = new Date(
        startMonday.getFullYear(),
        startMonday.getMonth(),
        startMonday.getDate() + weekIndex * 7 + weekday,
      );
      const dateKey = formatLocalDate(cellDate);
      const isFuture = cellDate.getTime() > today.getTime();
      const point = isFuture ? undefined : byDate.get(dateKey);
      const value = isFuture ? 0 : metricValue(point, metric);

      if (!isFuture && value > 0) {
        nonZeroValues.push(value);
        totalValue += value;
        activeDays += 1;
        if (value > maxValue) maxValue = value;
      }

      if (!isFuture) {
        if (cellDate.getDate() === 1) {
          monthCandidate = `${cellDate.getMonth() + 1}月`;
        } else if (weekIndex === 0 && weekday === 0) {
          monthCandidate = `${cellDate.getMonth() + 1}月`;
        }
      }

      column.push({
        date: dateKey,
        weekday,
        weekdayLabel: WEEKDAY_LABELS[weekday] ?? "",
        isFuture,
        isToday: dateKey === todayKey,
        value,
        level: 0,
        totalTokens: point?.totalTokens ?? 0,
        requests: point?.requests ?? 0,
        estimatedCostUsd: point?.estimatedCostUsd ?? 0,
        inputTokens: point?.inputTokens ?? 0,
        outputTokens: point?.outputTokens ?? 0,
        cachedReadTokens: point?.cachedReadTokens ?? 0,
      });
    }

    if (monthCandidate) {
      const prev = monthLabels.at(-1);
      if (prev && weekIndex - prev.weekIndex < 2) {
        monthLabels[monthLabels.length - 1] = { weekIndex, label: monthCandidate };
      } else {
        monthLabels.push({ weekIndex, label: monthCandidate });
      }
    }

    weeks.push(column);
  }

  nonZeroValues.sort((a, b) => a - b);
  const referenceMax =
    nonZeroValues.length >= 8
      ? (nonZeroValues[Math.floor((nonZeroValues.length - 1) * 0.95)] ?? maxValue)
      : maxValue;
  const scaleMax = Math.max(referenceMax, HEATMAP_METRIC_SCALE_FLOOR[metric]);

  for (const column of weeks) {
    for (const cell of column) {
      if (!cell.isFuture) {
        cell.level = computeLevel(cell.value, scaleMax);
      }
    }
  }

  return {
    weeks,
    monthLabels,
    totalWeeks,
    maxValue,
    scaleMax,
    totalValue,
    activeDays,
  };
}
