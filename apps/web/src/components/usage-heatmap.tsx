import type { UsageDailyPoint } from "@sololab/desktop/api";
import { useMemo, useRef, useState } from "react";
import { formatTokens, formatUsd } from "../lib/usage-format.ts";
import {
  buildUsageHeatmap,
  type HeatmapCell,
  type HeatmapLevel,
  type HeatmapMetric,
} from "../lib/usage-heatmap.ts";
import { Card, CardContent } from "./ui/card.tsx";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs.tsx";

const LEVEL_CLASSES: Record<HeatmapLevel, string> = {
  0: "bg-foreground/[0.06] dark:bg-foreground/[0.08]",
  1: "bg-cyan-200 dark:bg-cyan-950",
  2: "bg-cyan-400/75 dark:bg-cyan-800",
  3: "bg-cyan-600/85 dark:bg-cyan-600",
  4: "bg-cyan-700 dark:bg-cyan-400",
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
  onMetricChange: (metric: HeatmapMetric) => void;
  nowMs?: number;
  weeks?: number;
};

/**
 * 53 周 × 7 天用量热力图矩阵（每列 7 格：周一至周日），支持切换 Tokens / 请求 / 成本。
 */
export function UsageHeatmap({
  daily,
  metric,
  onMetricChange,
  nowMs,
  weeks = 53,
}: UsageHeatmapProps) {
  const matrixRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<HoveredState | null>(null);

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
      <Card className="border border-border bg-muted py-0 ring-0">
        <CardContent className="flex flex-col gap-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="m-0 text-base font-medium">用量热力图</h2>
              <p className="m-0 text-xs text-muted-foreground">
                最近 {grid.totalWeeks} 周的每日用量
              </p>
            </div>
            <Tabs value={metric} onValueChange={(value) => onMetricChange(value as HeatmapMetric)}>
              <TabsList>
                <TabsTrigger value="totalTokens">Tokens</TabsTrigger>
                <TabsTrigger value="requests">请求</TabsTrigger>
                <TabsTrigger value="estimatedCostUsd">成本</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div ref={matrixRef} className="relative">
            <div className="overflow-x-auto pb-1">
              <div className="flex min-w-[620px] flex-col gap-1.5">
                {/* 顶部月份标签行 */}
                <div className="flex items-center gap-2">
                  <div className="w-7 shrink-0" />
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
                          className="relative h-4 text-[11px] leading-4 text-muted-foreground"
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
                  <div className="grid w-7 shrink-0 grid-rows-7 gap-[3px] text-[11px] text-muted-foreground">
                    {WEEKDAY_ROWS.map((row) => (
                      <div
                        key={`weekday-${row.weekday}`}
                        className="flex items-center justify-end pr-1 leading-none"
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
                              className="pointer-events-none invisible aspect-square w-full min-w-[9px] rounded-[2.5px]"
                            />
                          ) : (
                            <button
                              key={cell.date}
                              type="button"
                              aria-label={`${cell.date} ${cell.weekdayLabel}，消耗 ${formatTokens(cell.totalTokens)} tokens，${cell.requests} 次请求，${formatUsd(cell.estimatedCostUsd)}`}
                              className={`aspect-square w-full min-w-[9px] cursor-pointer rounded-[2.5px] transition-transform duration-100 hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${LEVEL_CLASSES[cell.level]} ${
                                cell.isToday ? "ring-1 ring-foreground/40" : ""
                              }`}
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
            </div>

            {/* 悬停浮层 */}
            {hovered && (
              <div
                role="tooltip"
                className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-md bg-foreground px-2.5 py-1.5 text-xs whitespace-nowrap text-background shadow-md"
                style={{ left: hovered.x, top: hovered.y }}
              >
                <div className="font-medium">
                  {hovered.cell.date} {hovered.cell.weekdayLabel}
                </div>
                {hovered.cell.requests > 0 || hovered.cell.totalTokens > 0 ? (
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] opacity-90 tabular-nums">
                    <span>Tokens {formatTokens(hovered.cell.totalTokens)}</span>
                    <span>·</span>
                    <span>{hovered.cell.requests} 次请求</span>
                    <span>·</span>
                    <span>{formatUsd(hovered.cell.estimatedCostUsd)}</span>
                  </div>
                ) : (
                  <div className="mt-0.5 text-[11px] opacity-80">当日无用量记录</div>
                )}
              </div>
            )}
          </div>

          {/* 图例 */}
          <div className="flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
            <span>少</span>
            {LEGEND_LEVELS.map((level) => (
              <span
                key={`legend-${level}`}
                aria-hidden="true"
                className={`size-2.5 rounded-[2px] ${LEVEL_CLASSES[level]}`}
              />
            ))}
            <span>多</span>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
