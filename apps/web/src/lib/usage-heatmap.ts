import type { AppLocale, UsageDailyPoint } from "@sololab/desktop/api";
import { getLocale, type MessageKey, tFor } from "./i18n/index.ts";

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

/** 每日 Token 消耗的基准参考上限，避免单日或低用量日期被强制顶满至最亮等级。 */
export const HEATMAP_TOKENS_SCALE_FLOOR = 1_000_000;

/** 相对上限的分级阈值比例（对应等级 1/2/3 的上限比例，超过最后一个比例为等级 4）。 */
export const HEATMAP_LEVEL_RATIOS = [0.15, 0.4, 0.7] as const;

const DEFAULT_WEEKS = 53;

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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
  options: { weeks?: number; nowMs?: number; locale?: AppLocale } = {},
): HeatmapGrid {
  const locale = options.locale ?? getLocale();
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
      const value = isFuture ? 0 : Math.max(0, point?.totalTokens ?? 0);

      if (!isFuture && value > 0) {
        nonZeroValues.push(value);
        totalValue += value;
        activeDays += 1;
        if (value > maxValue) maxValue = value;
      }

      if (!isFuture) {
        if (cellDate.getDate() === 1) {
          monthCandidate = tFor(locale, `usage.month.${cellDate.getMonth() + 1}` as MessageKey);
        } else if (weekIndex === 0 && weekday === 0) {
          monthCandidate = tFor(locale, `usage.month.${cellDate.getMonth() + 1}` as MessageKey);
        }
      }

      column.push({
        date: dateKey,
        weekday,
        weekdayLabel: tFor(locale, `usage.weekday.${weekday}` as MessageKey),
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
  const scaleMax = Math.max(referenceMax, HEATMAP_TOKENS_SCALE_FLOOR);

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
