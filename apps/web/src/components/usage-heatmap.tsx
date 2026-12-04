import type { UsageDailyPoint } from "@sololab/desktop/api";
import { useMemo, useRef, useState } from "react";
import { formatTokens, formatUsd } from "../lib/usage-format.ts";
import {
  buildUsageHeatmap,
  HEATMAP_LEVEL_RATIOS,
  type HeatmapCell,
  type HeatmapLevel,
  type HeatmapMetric,
} from "../lib/usage-heatmap.ts";
import { Card, CardContent } from "./ui/card.tsx";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs.tsx";

const ZERO_LEVEL_CLASS = "bg-muted dark:bg-foreground/[0.07]";

const METRIC_LEVEL_CLASSES: Record<HeatmapMetric, Record<HeatmapLevel, string>> = {
  totalTokens: {
    0: ZERO_LEVEL_CLASS,
    1: "bg-cyan-100 dark:bg-cyan-950/90 dark:ring-1 dark:ring-inset dark:ring-cyan-500/20",
    2: "bg-cyan-300/80 dark:bg-cyan-800/90",
    3: "bg-cyan-500/85 dark:bg-cyan-600",
    4: "bg-cyan-700 dark:bg-cyan-400",
  },
  requests: {
    0: ZERO_LEVEL_CLASS,
    1: "bg-emerald-100 dark:bg-emerald-950/90 dark:ring-1 dark:ring-inset dark:ring-emerald-500/20",
    2: "bg-emerald-300/80 dark:bg-emerald-800/90",
    3: "bg-emerald-500/85 dark:bg-emerald-600",
    4: "bg-emerald-700 dark:bg-emerald-400",
  },
  estimatedCostUsd: {
    0: ZERO_LEVEL_CLASS,
    1: "bg-amber-100 dark:bg-amber-950/90 dark:ring-1 dark:ring-inset dark:ring-amber-500/20",
    2: "bg-amber-300/80 dark:bg-amber-800/90",
    3: "bg-amber-500/85 dark:bg-amber-600",
    4: "bg-amber-700 dark:bg-amber-400",
  },
};

const LEGEND_LEVELS: readonly HeatmapLevel[] = [0, 1, 2, 3, 4];

const WEEKDAY_ROWS = [
  { weekday: 0, label: "周一" },
  { weekday: 1, label: "" },
  { weekday: 2, label: "周三" },
  { weekday: 3, label: "" },
  { weekday: 4, label: "周五" },
  { weekday: 5, label: "" },
  { weekday: 6, label: "周日" },
] as const;

type HoveredState = {
  cell: HeatmapCell;
  x: number;
  y: number;
};

export type UsageHeatmapProps = {
  daily: readonly UsageDailyPoint[];
  metric: HeatmapMetric;
  onMetricChange?: (metric: HeatmapMetric) => void;
  nowMs?: number;
  weeks?: number;
  variant?: "default" | "compact";
};

function formatMetricValue(metric: HeatmapMetric, value: number): string {
  if (metric === "requests") return `${Math.round(value).toLocaleString()} 次请求`;
  if (metric === "estimatedCostUsd") return formatUsd(value);
  return `${formatTokens(value)} Tokens`;
}

function formatMetricCompact(metric: HeatmapMetric, value: number): string {
  if (metric === "requests") {
    if (value <= 0) return "0 次";
    return `${Math.max(1, Math.round(value)).toLocaleString()} 次`;
  }
  if (metric === "estimatedCostUsd") return formatUsd(value);
  return formatTokens(value);
}

function formatHeaderSummary(metric: HeatmapMetric, totalValue: number, maxValue: number): string {
  if (metric === "requests") {
    return `共 ${Math.round(totalValue).toLocaleString()} 次 · 峰值 ${Math.round(maxValue).toLocaleString()} 次`;
  }
  if (metric === "estimatedCostUsd") {
    return `共 ${formatUsd(totalValue)} · 峰值 ${formatUsd(maxValue)}`;
  }
  return `共 ${formatTokens(totalValue)} Tokens · 峰值 ${formatTokens(maxValue)}`;
}

function formatLegendTitle(metric: HeatmapMetric, level: HeatmapLevel, scaleMax: number): string {
  if (level === 0) return "无用量";
  if (level === 1) return `≤ ${formatMetricCompact(metric, scaleMax * HEATMAP_LEVEL_RATIOS[0])}`;
  if (level === 2) return `≤ ${formatMetricCompact(metric, scaleMax * HEATMAP_LEVEL_RATIOS[1])}`;
  if (level === 3) return `≤ ${formatMetricCompact(metric, scaleMax * HEATMAP_LEVEL_RATIOS[2])}`;
  return `> ${formatMetricCompact(metric, scaleMax * HEATMAP_LEVEL_RATIOS[2])}`;
}

function formatCellAriaLabel(cell: HeatmapCell, metric: HeatmapMetric): string {
  const prefix = `${cell.date} ${cell.weekdayLabel}`;
  const tokensText = `消耗 ${formatTokens(cell.totalTokens)} tokens`;
  const requestsText = `${cell.requests} 次请求`;
  const costText = formatUsd(cell.estimatedCostUsd);

  if (metric === "requests") {
    return `${prefix}，${requestsText}，${tokensText}，${costText}`;
  }
  if (metric === "estimatedCostUsd") {
    return `${prefix}，成本 ${costText}，${tokensText}，${requestsText}`;
  }
  return `${prefix}，${tokensText}，${requestsText}，${costText}`;
}

function formatSecondaryDetails(cell: HeatmapCell, metric: HeatmapMetric): [string, string] {
  if (metric === "requests") {
    return [`Tokens ${formatTokens(cell.totalTokens)}`, formatUsd(cell.estimatedCostUsd)];
  }
  if (metric === "estimatedCostUsd") {
    return [`Tokens ${formatTokens(cell.totalTokens)}`, `${cell.requests} 次请求`];
  }
  return [`${cell.requests} 次请求`, formatUsd(cell.estimatedCostUsd)];
}

function HeatmapTooltip({ hovered, metric }: { hovered: HoveredState; metric: HeatmapMetric }) {
  const { cell, x, y } = hovered;
  const hasUsage = cell.requests > 0 || cell.totalTokens > 0 || cell.estimatedCostUsd > 0;
  const [secondaryA, secondaryB] = formatSecondaryDetails(cell, metric);

  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-lg bg-foreground/95 px-3 py-2 text-xs whitespace-nowrap text-background shadow-lg backdrop-blur-xs"
      style={{ left: x, top: y }}
    >
      {hasUsage ? (
        <>
          <div className="flex items-baseline justify-between gap-4">
            <span className="font-medium">
              {cell.date} {cell.weekdayLabel}
            </span>
            <span className="font-mono font-semibold tabular-nums">
              {formatMetricValue(metric, cell.value)}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] opacity-75 tabular-nums">
            <span>{secondaryA}</span>
            <span>·</span>
            <span>{secondaryB}</span>
          </div>
        </>
      ) : (
        <>
          <div className="font-medium">
            {cell.date} {cell.weekdayLabel}
          </div>
          <div className="mt-0.5 text-[11px] opacity-80">当日无用量记录</div>
        </>
      )}
    </div>
  );
}

function HeatmapLegend({ metric, scaleMax }: { metric: HeatmapMetric; scaleMax: number }) {
  const classes = METRIC_LEVEL_CLASSES[metric];
  return (
    <div className="flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
      <span>少</span>
      {LEGEND_LEVELS.map((level) => (
        <span
          key={`legend-${level}`}
          title={formatLegendTitle(metric, level, scaleMax)}
          className={`size-2.5 rounded-[2px] ${classes[level]}`}
        />
      ))}
      <span>多</span>
    </div>
  );
}

/**
 * 53 周 / 自定义周数 × 7 天用量热力图矩阵（每列 7 格：周一至周日），支持切换 Tokens / 请求 / 成本。
 */
export function UsageHeatmap({
  daily,
  metric,
  onMetricChange,
  nowMs,
  weeks = 53,
  variant = "default",
}: UsageHeatmapProps) {
  const matrixRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<HoveredState | null>(null);
  const isCompact = variant === "compact";

  const grid = useMemo(
    () => buildUsageHeatmap(daily, metric, { weeks, nowMs }),
    [daily, metric, weeks, nowMs],
  );

  const monthByWeek = useMemo(() => {
    const map = new Map<number, string>();
    for (const entry of grid.monthLabels) {
      map.set(entry.weekIndex, entry.label);
    }
    return map;
  }, [grid.monthLabels]);

  const handleCellEnter = (cell: HeatmapCell, target: HTMLElement) => {
    const container = matrixRef.current;
    if (!container || cell.isFuture) return;
    const containerRect = container.getBoundingClientRect();
    const cellRect = target.getBoundingClientRect();
    const rawX = cellRect.left - containerRect.left + cellRect.width / 2;
    const clampedX = Math.min(Math.max(rawX, 96), Math.max(96, containerRect.width - 96));
    const y = cellRect.top - containerRect.top;
    setHovered({ cell, x: clampedX, y });
  };

  return (
    <section aria-label="用量热力图" className="flex flex-col gap-3">
      <Card
        className={
          isCompact
            ? "border border-border/60 bg-card/70 py-0 ring-0"
            : "border border-border/80 bg-card py-0 ring-0"
        }
      >
        <CardContent className="flex flex-col gap-3 py-3.5">
          {isCompact ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-muted-foreground">
                近期用量 · 最近 {grid.totalWeeks} 周
              </span>
              <HeatmapLegend metric={metric} scaleMax={grid.scaleMax} />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="m-0 text-sm font-medium">用量热力图</h2>
                <span className="text-xs text-muted-foreground">最近 {grid.totalWeeks} 周</span>
                {grid.activeDays > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    · {formatHeaderSummary(metric, grid.totalValue, grid.maxValue)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <HeatmapLegend metric={metric} scaleMax={grid.scaleMax} />
                {onMetricChange && (
                  <Tabs
                    value={metric}
                    onValueChange={(value) => onMetricChange(value as HeatmapMetric)}
                  >
                    <TabsList className="h-7">
                      <TabsTrigger value="totalTokens" className="h-6 px-2 text-xs">
                        Tokens
                      </TabsTrigger>
                      <TabsTrigger value="requests" className="h-6 px-2 text-xs">
                        请求
                      </TabsTrigger>
                      <TabsTrigger value="estimatedCostUsd" className="h-6 px-2 text-xs">
                        成本
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                )}
              </div>
            </div>
          )}

          <div ref={matrixRef} className="relative">
            <div className="flex flex-col gap-1">
              {/* 顶部月份标签行 */}
              <div className="flex items-center gap-2">
                <div className="w-6 shrink-0" />
                <div
                  className="grid flex-1 gap-[3px]"
                  style={{
                    gridTemplateColumns: `repeat(${grid.totalWeeks}, minmax(0, 1fr))`,
                  }}
                >
                  {grid.weeks.map((column, weekIndex) => {
                    const label = monthByWeek.get(weekIndex);
                    return (
                      <div
                        key={column[0]?.date ?? `m-${weekIndex}`}
                        className="relative h-3.5 text-[10px] leading-3.5 text-muted-foreground/80"
                      >
                        {label && (
                          <span className="absolute top-0 left-0 whitespace-nowrap">{label}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 左侧星期轴 + 矩阵列 */}
              <div className="flex items-stretch gap-2">
                <div className="grid w-6 shrink-0 grid-rows-7 gap-[3px] text-[10px] text-muted-foreground/80">
                  {WEEKDAY_ROWS.map((row) => (
                    <div
                      key={`weekday-${row.weekday}`}
                      className="flex items-center justify-end pr-0.5 leading-none"
                    >
                      {row.label}
                    </div>
                  ))}
                </div>

                <div
                  className="grid flex-1 gap-[3px]"
                  style={{
                    gridTemplateColumns: `repeat(${grid.totalWeeks}, minmax(0, 1fr))`,
                  }}
                >
                  {grid.weeks.map((column, weekIndex) => (
                    <div
                      key={column[0]?.date ?? `w-${weekIndex}`}
                      className="flex flex-col gap-[3px]"
                    >
                      {column.map((cell) =>
                        cell.isFuture ? (
                          <div
                            key={cell.date}
                            aria-hidden="true"
                            className="pointer-events-none invisible aspect-square w-full rounded-[3px]"
                          />
                        ) : (
                          <button
                            key={cell.date}
                            type="button"
                            aria-label={formatCellAriaLabel(cell, metric)}
                            className={`aspect-square w-full cursor-pointer rounded-[3px] transition-shadow duration-100 hover:ring-1 hover:ring-foreground/35 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${METRIC_LEVEL_CLASSES[metric][cell.level]}`}
                            onMouseEnter={(event) => handleCellEnter(cell, event.currentTarget)}
                            onMouseLeave={() => setHovered(null)}
                            onFocus={(event) => handleCellEnter(cell, event.currentTarget)}
                            onBlur={() => setHovered(null)}
                          />
                        ),
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 悬停浮层 */}
            {hovered && <HeatmapTooltip hovered={hovered} metric={metric} />}
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
