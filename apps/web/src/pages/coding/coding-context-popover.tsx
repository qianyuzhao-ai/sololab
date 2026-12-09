import { ArrowLeft, ChevronRight, ExternalLink, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import type {
  ContextCategoryId,
  ContextWindowBreakdown,
  ContextWindowCategory,
} from "../../lib/coding/context-usage.ts";
import { formatLocaleNumber, type MessageKey, useT } from "../../lib/i18n/index.ts";
import { formatTokens } from "../../lib/usage-format.ts";
import { cn } from "../../lib/utils.ts";

export type ContextPopoverView = "overview" | "messages" | "rules" | "skills" | "mcp";

const CATEGORY_SWATCH: Record<ContextCategoryId, string> = {
  messages: "bg-blue-600 dark:bg-blue-500",
  system: "bg-orange-500 dark:bg-orange-400",
  rules: "bg-emerald-600 dark:bg-emerald-500",
  skills: "bg-violet-600 dark:bg-violet-500",
  mcp: "bg-slate-500 dark:bg-slate-400",
  remaining: "border border-border bg-muted/70",
};

const CATEGORY_TITLE_KEY: Record<Exclude<ContextPopoverView, "overview">, MessageKey> = {
  messages: "plugins.context.popover.viewMessages",
  rules: "plugins.context.cat.rules",
  skills: "plugins.context.popover.viewSkills",
  mcp: "plugins.context.cat.mcp",
};

function usageTextTone(percent: number): string {
  if (percent >= 90) return "text-red-600 dark:text-red-400";
  if (percent >= 80) return "text-amber-600 dark:text-amber-400";
  return "text-foreground";
}

function formatCategoryTokens(
  category: Pick<ContextWindowCategory, "tokens" | "estimated">,
): string {
  const formatted = formatTokens(category.tokens);
  return category.estimated && category.tokens > 0 ? `~${formatted}` : formatted;
}

export type CodingContextPopoverCardProps = {
  breakdown: ContextWindowBreakdown | null;
  budgetLoading?: boolean;
  budgetError?: string;
  initialView?: ContextPopoverView;
  showTitle?: boolean;
  onRetryBudget?: () => void;
  onOpenContextBudget?: () => void;
};

/** 上下文窗口详细拆分卡片（总览与二级明细都在一张小卡片里切换，可嵌入会话面板或独立预览）。 */
export function CodingContextPopoverCard({
  breakdown,
  budgetLoading = false,
  budgetError = "",
  initialView = "overview",
  showTitle = true,
  onRetryBudget,
  onOpenContextBudget,
}: CodingContextPopoverCardProps) {
  const { t } = useT();
  const [view, setView] = useState<ContextPopoverView>(initialView);
  const [hoveredCategory, setHoveredCategory] = useState<ContextCategoryId | null>(null);

  if (!breakdown) {
    return (
      <div className="flex flex-col gap-2 text-sm">
        {showTitle && <p className="m-0 font-medium">{t("plugins.context.popover.title")}</p>}
        <p className="m-0 text-xs text-muted-foreground">{t("plugins.context.popover.empty")}</p>
      </div>
    );
  }

  if (view !== "overview") {
    const activeCategory = breakdown.categories.find((cat) => cat.id === view);
    return (
      <div className="flex flex-col gap-2.5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("plugins.context.popover.backOverview")}
              title={t("plugins.context.popover.backOverview")}
              onClick={() => setView("overview")}
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
            <span
              aria-hidden="true"
              className={cn("size-2.5 shrink-0 rounded-[3px]", CATEGORY_SWATCH[view])}
            />
            <span className="truncate font-medium">{t(CATEGORY_TITLE_KEY[view])}</span>
          </div>
          {activeCategory && (
            <div className="flex shrink-0 items-baseline gap-2 font-mono text-xs tabular-nums">
              <span
                className="text-muted-foreground"
                title={`${formatLocaleNumber(activeCategory.tokens)} tokens`}
              >
                {formatCategoryTokens(activeCategory)}
              </span>
              <span className="font-medium text-foreground">
                {activeCategory.percent.toFixed(1)}%
              </span>
            </div>
          )}
        </div>

        <div className="flex max-h-64 flex-col gap-2 overflow-y-auto pr-0.5 text-xs">
          {view === "messages" && <MessagesDetailView breakdown={breakdown} />}
          {view === "rules" && <RulesDetailView breakdown={breakdown} />}
          {view === "skills" && <SkillsDetailView breakdown={breakdown} />}
          {view === "mcp" && <McpDetailView breakdown={breakdown} />}
        </div>

        {view !== "messages" && onOpenContextBudget && (
          <div className="border-t border-border/60 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-full justify-between px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={onOpenContextBudget}
            >
              <span>{t("plugins.context.popover.manageInPlugins")}</span>
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
    );
  }

  const usedCategories = breakdown.categories.filter(
    (category) => category.id !== "remaining" && category.tokens > 0,
  );

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-col gap-1.5">
        {showTitle && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t("plugins.context.popover.title")}
            </span>
            {breakdown.compactionCount > 0 && (
              <span className="inline-flex h-5 items-center rounded-full border border-border/75 bg-surface-elevated px-2 text-[11px] text-muted-foreground tabular-nums">
                {t("plugins.context.popover.compactedCount", { count: breakdown.compactionCount })}
              </span>
            )}
          </div>
        )}

        <div className="flex items-baseline justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "text-sm font-semibold tabular-nums",
                usageTextTone(breakdown.percentExact),
              )}
            >
              {t("plugins.context.popover.usedPercent", {
                percent: breakdown.percentExact.toFixed(1),
              })}
            </span>
            {!showTitle && breakdown.compactionCount > 0 && (
              <span className="inline-flex h-5 items-center rounded-full border border-border/75 bg-surface-elevated px-2 text-[11px] text-muted-foreground tabular-nums">
                {t("plugins.context.popover.compactedCount", { count: breakdown.compactionCount })}
              </span>
            )}
          </div>
          <span
            className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
            title={`${formatLocaleNumber(breakdown.used)} / ${formatLocaleNumber(breakdown.size)} tokens`}
          >
            {formatTokens(breakdown.used)} / {formatTokens(breakdown.size)}
          </span>
        </div>

        <ul
          aria-label={t("plugins.context.popover.barAria")}
          className="flex h-2 w-full items-stretch overflow-hidden rounded-full bg-muted"
        >
          {usedCategories.map((category) => {
            const widthPercent =
              breakdown.size > 0
                ? Math.min(100, Math.max(0.4, (category.tokens / breakdown.size) * 100))
                : 0;
            const dimmed = hoveredCategory !== null && hoveredCategory !== category.id;
            const label = t("plugins.context.popover.categoryTooltip", {
              label: category.label,
              tokens: formatCategoryTokens(category),
              percent: category.percent.toFixed(1),
            });
            return (
              <li
                key={category.id}
                title={label}
                className={cn(
                  "flex h-full min-w-[2px] transition-opacity duration-150",
                  CATEGORY_SWATCH[category.id],
                  dimmed ? "opacity-35" : "opacity-100",
                )}
                style={{ width: `${widthPercent}%` }}
                onMouseEnter={() => setHoveredCategory(category.id)}
                onMouseLeave={() => setHoveredCategory(null)}
              >
                {category.drillable ? (
                  <button
                    type="button"
                    aria-label={label}
                    className="h-full w-full cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
                    onClick={() => {
                      setHoveredCategory(null);
                      setView(category.id as Exclude<ContextPopoverView, "overview">);
                    }}
                  />
                ) : (
                  <span className="sr-only">{label}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <ul className="flex flex-col gap-0.5">
        {breakdown.categories.map((category) => {
          const highlighted = hoveredCategory === category.id;
          const isMutedRemaining = category.id === "remaining";
          const rowInner = (
            <>
              <span
                aria-hidden="true"
                className={cn("size-2.5 shrink-0 rounded-[3px]", CATEGORY_SWATCH[category.id])}
              />
              <span
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-1 truncate text-xs",
                  isMutedRemaining ? "text-muted-foreground" : "text-foreground",
                )}
              >
                <span className="truncate">{category.label}</span>
                {category.drillable && (
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground/70"
                  />
                )}
              </span>
              <span
                className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
                title={`${formatLocaleNumber(category.tokens)} tokens`}
              >
                {formatCategoryTokens(category)}
              </span>
              <span
                className={cn(
                  "w-12 shrink-0 text-right font-mono text-xs font-medium tabular-nums",
                  isMutedRemaining ? "text-muted-foreground" : "text-foreground",
                )}
              >
                {category.percent.toFixed(1)}%
              </span>
            </>
          );

          if (category.drillable) {
            const targetView = category.id as Exclude<ContextPopoverView, "overview">;
            return (
              <li key={category.id}>
                <button
                  type="button"
                  className={cn(
                    "flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                    highlighted && "bg-accent",
                  )}
                  onClick={() => {
                    setHoveredCategory(null);
                    setView(targetView);
                  }}
                  onMouseEnter={() => setHoveredCategory(category.id)}
                  onMouseLeave={() => setHoveredCategory(null)}
                >
                  {rowInner}
                </button>
              </li>
            );
          }

          return (
            <li
              key={category.id}
              title={
                category.id === "system" ? t("plugins.context.popover.systemTooltip") : undefined
              }
              className={cn(
                "flex h-7 items-center gap-2 rounded-md px-1.5 transition-colors",
                highlighted && "bg-accent/60",
              )}
              onMouseEnter={() => setHoveredCategory(category.id)}
              onMouseLeave={() => setHoveredCategory(null)}
            >
              {rowInner}
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
        {budgetLoading && !budgetError ? (
          <span className="flex items-center gap-1.5">
            <Spinner aria-hidden="true" className="size-3" />
            {t("plugins.context.popover.refreshingBudget")}
          </span>
        ) : budgetError ? (
          <>
            <span className="truncate text-amber-600 dark:text-amber-400" title={budgetError}>
              {t("plugins.context.popover.budgetFailed")}
            </span>
            {onRetryBudget && (
              <button
                type="button"
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-foreground hover:underline"
                onClick={onRetryBudget}
              >
                <RefreshCw aria-hidden="true" className="size-3" />
                {t("common.retry")}
              </button>
            )}
          </>
        ) : (
          <span>{t("plugins.context.popover.footnote")}</span>
        )}
      </div>
    </div>
  );
}

function MessagesDetailView({ breakdown }: { breakdown: ContextWindowBreakdown }) {
  const { t } = useT();
  const { messagesDetail } = breakdown;
  const rows = [
    { label: t("plugins.context.popover.msgUser"), tokens: messagesDetail.userTokens },
    { label: t("plugins.context.popover.msgAssistant"), tokens: messagesDetail.assistantTokens },
    { label: t("plugins.context.popover.msgTool"), tokens: messagesDetail.toolTokens },
    ...(messagesDetail.compactedSummaryTokens > 0
      ? [
          {
            label: t("plugins.context.popover.msgCompacted"),
            tokens: messagesDetail.compactedSummaryTokens,
          },
        ]
      : []),
  ];

  const total = rows.reduce((sum, row) => sum + row.tokens, 0);
  if (total === 0 && messagesDetail.topTools.length === 0) {
    return (
      <p className="m-0 py-2 text-muted-foreground">
        {t("plugins.context.popover.noActiveMessages")}
      </p>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-1 rounded-lg border border-border/65 bg-background p-2.5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{row.label}</span>
            <span
              className="font-mono text-foreground tabular-nums"
              title={`${formatLocaleNumber(row.tokens)} tokens`}
            >
              {row.tokens > 0 ? `~${formatTokens(row.tokens)}` : "0"}
            </span>
          </div>
        ))}
      </div>

      {messagesDetail.topTools.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-[11px] font-medium text-muted-foreground">
            {t("plugins.context.popover.topToolsHeading")}
          </div>
          <ul className="flex flex-col gap-1">
            {messagesDetail.topTools.map((tool) => (
              <li
                key={tool.toolCallId}
                className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-accent"
              >
                <span className="min-w-0 truncate text-foreground" title={tool.title}>
                  {tool.title}
                </span>
                <span
                  className="shrink-0 font-mono text-muted-foreground tabular-nums"
                  title={`${formatLocaleNumber(tool.tokens)} tokens`}
                >
                  ~{formatTokens(tool.tokens)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function RulesDetailView({ breakdown }: { breakdown: ContextWindowBreakdown }) {
  const { t } = useT();
  const { rulesDetail } = breakdown;
  if (rulesDetail.length === 0) {
    return <p className="m-0 py-2 text-muted-foreground">{t("plugins.context.popover.noRules")}</p>;
  }

  return (
    <ul className="flex flex-col gap-1">
      {rulesDetail.map((item) => (
        <li
          key={item.id}
          title={item.path || item.summary || item.name}
          className={cn(
            "flex items-start justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-accent",
            !item.enabled && "opacity-60",
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-foreground">{item.name}</div>
            <div className="truncate text-[11px] text-muted-foreground">{item.sourceLabel}</div>
          </div>
          <span
            className="shrink-0 font-mono text-muted-foreground tabular-nums"
            title={`${formatLocaleNumber(item.tokens)} tokens`}
          >
            {item.enabled
              ? item.tokens > 0
                ? `~${formatTokens(item.tokens)}`
                : "0"
              : t("plugins.context.popover.paused")}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SkillsDetailView({ breakdown }: { breakdown: ContextWindowBreakdown }) {
  const { t } = useT();
  const { skillsDetail } = breakdown;
  if (skillsDetail.items.length === 0) {
    return (
      <p className="m-0 py-2 text-muted-foreground">{t("plugins.context.popover.noSkills")}</p>
    );
  }

  return (
    <>
      <p className="m-0 text-[11px] text-muted-foreground tabular-nums">
        {t("plugins.context.popover.skillsInjectedSummary", {
          included: skillsDetail.includedCount,
          enabled: skillsDetail.enabledCount,
        })}
        {skillsDetail.truncatedCount > 0 && (
          <span className="text-amber-600 dark:text-amber-400">
            {t("plugins.context.popover.skillsTruncatedSuffix", {
              count: skillsDetail.truncatedCount,
            })}
          </span>
        )}
      </p>
      <ul className="flex flex-col gap-1">
        {skillsDetail.items.map((skill) => {
          const status = !skill.enabled
            ? t("common.disabled")
            : skill.deduplicated
              ? t("plugins.context.popover.skillDeduplicated")
              : skill.truncated
                ? t("plugins.context.popover.skillTruncated")
                : skill.included
                  ? t("plugins.context.popover.skillIncluded")
                  : t("plugins.context.popover.skillNotIncluded");
          return (
            <li
              key={skill.id}
              title={skill.description || skill.skillFilePath}
              className={cn(
                "flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-accent",
                (!skill.enabled || !skill.included) && "opacity-60",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-foreground">{skill.name}</div>
                <div className="text-[11px] text-muted-foreground">{status}</div>
              </div>
              <span
                className="shrink-0 font-mono text-muted-foreground tabular-nums"
                title={t("plugins.skills.tokensTitleWithFull", {
                  index: formatLocaleNumber(skill.indexTokens),
                  full: formatLocaleNumber(skill.fullTokens),
                })}
              >
                {skill.included && skill.indexTokens > 0
                  ? `~${formatTokens(skill.indexTokens)}`
                  : "—"}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function McpDetailView({ breakdown }: { breakdown: ContextWindowBreakdown }) {
  const { t } = useT();
  const { mcpDetail } = breakdown;
  if (mcpDetail.servers.length === 0) {
    return <p className="m-0 py-2 text-muted-foreground">{t("plugins.context.popover.noMcp")}</p>;
  }

  return (
    <>
      <p className="m-0 text-[11px] text-muted-foreground tabular-nums">
        {t("plugins.context.popover.mcpSummary", {
          servers: mcpDetail.enabledServerCount,
          tools: mcpDetail.totalToolCount,
        })}
        {mcpDetail.unprobedEnabledServerCount > 0 && (
          <span>
            {t("plugins.context.popover.mcpUnprobedSuffix", {
              count: mcpDetail.unprobedEnabledServerCount,
            })}
          </span>
        )}
      </p>
      <ul className="flex flex-col gap-1">
        {mcpDetail.servers.map((server) => {
          const subtitle = !server.enabled
            ? t("common.disabled")
            : server.probed
              ? t("plugins.context.popover.serverToolsCount", { count: server.toolCount })
              : server.error
                ? t("plugins.context.popover.serverProbeFailed")
                : t("plugins.context.popover.serverUnprobed");
          return (
            <li
              key={server.key}
              className={cn(
                "flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-accent",
                !server.enabled && "opacity-60",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-foreground">{server.name}</div>
                <div className="text-[11px] text-muted-foreground">{subtitle}</div>
              </div>
              <span
                className="shrink-0 font-mono text-muted-foreground tabular-nums"
                title={`${formatLocaleNumber(server.tokens)} tokens`}
              >
                {server.enabled && server.probed && server.tokens > 0
                  ? `~${formatTokens(server.tokens)}`
                  : server.enabled && server.probed
                    ? "0"
                    : "—"}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
