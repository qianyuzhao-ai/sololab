import type { UsageDailyPoint } from "@sololab/desktop/api";
import { useMemo, useRef, useState } from "react";
import { type MessageKey, useT } from "../lib/i18n/index.ts";
import { formatTokens, formatUsd } from "../lib/usage-format.ts";
import {
  buildUsageHeatmap,
  HEATMAP_LEVEL_RATIOS,
  type HeatmapCell,
  type HeatmapLevel,
} from "../lib/usage-heatmap.ts";
import { Card, CardContent } from "./ui/card.tsx";

const LEVEL_CLASSES: Record<HeatmapLevel, string> = {
  0: "bg-muted dark:bg-foreground/[0.07]",
  1: "bg-cyan-100 dark:bg-cyan-950/90 dark:ring-1 dark:ring-inset dark:ring-cyan-500/20",
  2: "bg-cyan-300/80 dark:bg-cyan-800/90",
  3: "bg-cyan-500/85 dark:bg-cyan-600",
  4: "bg-cyan-700 dark:bg-cyan-400",
};

const LEGEND_LEVELS: readonly HeatmapLevel[] = [0, 1, 2, 3, 4];

const WEEKDAY_ROWS: readonly { weekday: number; labelKey?: MessageKey }[] = [
  { weekday: 0, labelKey: "heatmap.weekday.mon" },
  { weekday: 1 },
  { weekday: 2, labelKey: "heatmap.weekday.wed" },
  { weekday: 3 },
  { weekday: 4, labelKey: "heatmap.weekday.fri" },
  { weekday: 5 },
  { weekday: 6, labelKey: "heatmap.weekday.sun" },
];

type HoveredState = {
  cell: HeatmapCell;
  x: number;
  y: number;
};

export type UsageHeatmapProps = {
  daily: readonly UsageDailyPoint[];
  nowMs?: number;
  weeks?: number;
  variant?: "default" | "compact";
  subtitle?: string;
};

function formatLegendTitle(level: HeatmapLevel, scaleMax: number, noUsageLabel: string): string {
  if (level === 0) return noUsageLabel;
  if (level === 1) return `≤ ${formatTokens(scaleMax * HEATMAP_LEVEL_RATIOS[0])}`;
  if (level === 2) return `≤ ${formatTokens(scaleMax * HEATMAP_LEVEL_RATIOS[1])}`;
  if (level === 3) return `≤ ${formatTokens(scaleMax * HEATMAP_LEVEL_RATIOS[2])}`;
  return `> ${formatTokens(scaleMax * HEATMAP_LEVEL_RATIOS[2])}`;
}

function HeatmapTooltip({ hovered }: { hovered: HoveredState }) {
  const { t } = useT();
  const { cell, x, y } = hovered;
  const hasUsage = cell.requests > 0 || cell.totalTokens > 0 || cell.estimatedCostUsd > 0;

  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-xl border border-border bg-popover px-3 py-2 text-xs whitespace-nowrap text-popover-foreground shadow-elevation-floating"
      style={{ left: x, top: y }}
    >
      {hasUsage ? (
        <>
          <div className="flex items-baseline justify-between gap-4">
            <span className="font-medium">
              {cell.date} {cell.weekdayLabel}
            </span>
            <span className="font-mono font-semibold tabular-nums">
              {formatTokens(cell.totalTokens)} Tokens
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] opacity-75 tabular-nums">
            <span>{t("heatmap.requests", { count: cell.requests })}</span>
            <span>·</span>
            <span>{formatUsd(cell.estimatedCostUsd)}</span>
          </div>
        </>
      ) : (
        <>
          <div className="font-medium">
            {cell.date} {cell.weekdayLabel}
          </div>
          <div className="mt-0.5 text-[11px] opacity-80">{t("heatmap.noUsageDay")}</div>
        </>
      )}
    </div>
  );
}

function HeatmapLegend({ scaleMax }: { scaleMax: number }) {
  const { t } = useT();
  const noUsageLabel = t("heatmap.noUsage");
  return (
    <div className="flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
      <span>{t("heatmap.less")}</span>
      {LEGEND_LEVELS.map((level) => (
        <span
          key={`legend-${level}`}
          title={formatLegendTitle(level, scaleMax, noUsageLabel)}
          className={`size-2.5 rounded-[2px] ${LEVEL_CLASSES[level]}`}
        />
      ))}
      <span>{t("heatmap.more")}</span>
    </div>
  );
}

/**
 * 53 周 / 自定义周数 × 7 天用量热力图矩阵（每列 7 格：周一至周日），按每日 Token 消耗着色，悬停查看请求与成本明细。
 */
export function UsageHeatmap({
  daily,
  nowMs,
  weeks = 53,
  variant = "default",
  subtitle,
}: UsageHeatmapProps) {
  const { t, locale } = useT();
  const matrixRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<HoveredState | null>(null);
  const isCompact = variant === "compact";

  const grid = useMemo(
    () => buildUsageHeatmap(daily, { weeks, nowMs, locale }),
    [daily, weeks, nowMs, locale],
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
    <section aria-label={t("heatmap.ariaLabel")} className="flex flex-col gap-3">
      <Card
        className={
          isCompact
            ? "rounded-xl border border-border/60 bg-surface-elevated/50 py-0 shadow-none ring-0"
            : "rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0"
        }
      >
        <CardContent className="flex flex-col gap-3 py-3.5">
          {isCompact ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-muted-foreground">
                {t("heatmap.compactHeader", { weeks: grid.totalWeeks })}
              </span>
              <HeatmapLegend scaleMax={grid.scaleMax} />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h2 className="m-0 text-sm font-medium">{t("heatmap.title")}</h2>
                <span className="text-xs text-muted-foreground">
                  {subtitle ?? t("heatmap.recentWeeks", { weeks: grid.totalWeeks })}
                </span>
              </div>
              <HeatmapLegend scaleMax={grid.scaleMax} />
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
                      {row.labelKey ? t(row.labelKey) : ""}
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
                            aria-label={t("heatmap.cellAria", {
                              date: cell.date,
                              weekday: cell.weekdayLabel,
                              tokens: formatTokens(cell.totalTokens),
                              requests: cell.requests,
                              cost: formatUsd(cell.estimatedCostUsd),
                            })}
                            className={`aspect-square w-full cursor-pointer rounded-[3px] transition-shadow duration-100 hover:ring-1 hover:ring-foreground/35 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${LEVEL_CLASSES[cell.level]}`}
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
            {hovered && <HeatmapTooltip hovered={hovered} />}
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
