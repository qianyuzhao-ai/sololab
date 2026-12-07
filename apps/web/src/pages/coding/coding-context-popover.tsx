import { ArrowLeft, ChevronRight, ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import type {
  ContextCategoryId,
  ContextWindowBreakdown,
  ContextWindowCategory,
} from "../../lib/coding/context-usage.ts";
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

const CATEGORY_TITLE: Record<Exclude<ContextPopoverView, "overview">, string> = {
  messages: "消息明细",
  rules: "规则与记忆",
  skills: "技能索引",
  mcp: "MCP 工具",
};

function usageStroke(percent: number | undefined): string {
  if (percent === undefined) return "stroke-foreground";
  if (percent >= 90) return "stroke-destructive";
  if (percent >= 80) return "stroke-amber-500";
  return "stroke-foreground";
}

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
  onRetryBudget?: () => void;
  onOpenContextBudget?: () => void;
};

/** 上下文窗口详细拆分卡片（总览与二级明细都在一张小卡片里切换，方便放进 Popover 和 Storybook）。 */
export function CodingContextPopoverCard({
  breakdown,
  budgetLoading = false,
  budgetError = "",
  initialView = "overview",
  onRetryBudget,
  onOpenContextBudget,
}: CodingContextPopoverCardProps) {
  const [view, setView] = useState<ContextPopoverView>(initialView);
  const [hoveredCategory, setHoveredCategory] = useState<ContextCategoryId | null>(null);

  if (!breakdown) {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p className="m-0 font-medium">上下文窗口</p>
        <p className="m-0 text-xs text-muted-foreground">发送消息后显示当前会话的上下文占用。</p>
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
              aria-label="返回总览"
              title="返回总览"
              onClick={() => setView("overview")}
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
            <span
              aria-hidden="true"
              className={cn("size-2.5 shrink-0 rounded-[3px]", CATEGORY_SWATCH[view])}
            />
            <span className="truncate font-medium">{CATEGORY_TITLE[view]}</span>
          </div>
          {activeCategory && (
            <div className="flex shrink-0 items-baseline gap-2 font-mono text-xs tabular-nums">
              <span
                className="text-muted-foreground"
                title={`${activeCategory.tokens.toLocaleString()} tokens`}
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
          <div className="border-t border-border pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-full justify-between px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={onOpenContextBudget}
            >
              <span>在插件页管理上下文占用</span>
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
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">上下文窗口</span>
          {breakdown.compactionCount > 0 && (
            <span className="inline-flex h-5 items-center rounded-full border border-border bg-muted/60 px-2 text-[11px] text-muted-foreground tabular-nums">
              已压缩 {breakdown.compactionCount} 次
            </span>
          )}
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <span
            className={cn(
              "text-sm font-semibold tabular-nums",
              usageTextTone(breakdown.percentExact),
            )}
          >
            已使用 {breakdown.percentExact.toFixed(1)}%
          </span>
          <span
            className="font-mono text-xs text-muted-foreground tabular-nums"
            title={`${breakdown.used.toLocaleString()} / ${breakdown.size.toLocaleString()} tokens`}
          >
            {formatTokens(breakdown.used)} / {formatTokens(breakdown.size)}
          </span>
        </div>

        <ul
          aria-label="上下文分类占用比例"
          className="flex h-2 w-full items-stretch overflow-hidden rounded-full bg-muted"
        >
          {usedCategories.map((category) => {
            const widthPercent =
              breakdown.size > 0
                ? Math.min(100, Math.max(0.4, (category.tokens / breakdown.size) * 100))
                : 0;
            const dimmed = hoveredCategory !== null && hoveredCategory !== category.id;
            const label = `${category.label}：${formatCategoryTokens(category)}（${category.percent.toFixed(1)}%）`;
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
                title={`${category.tokens.toLocaleString()} tokens`}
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
                category.id === "system"
                  ? "合并估算 CLI 系统提示词、内置工具及内部扩展定义（首轮自动校准）"
                  : undefined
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
            正在刷新规则与 MCP…
          </span>
        ) : budgetError ? (
          <>
            <span className="truncate text-amber-600 dark:text-amber-400" title={budgetError}>
              规则与 MCP 统计读取失败
            </span>
            {onRetryBudget && (
              <button
                type="button"
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-foreground hover:underline"
                onClick={onRetryBudget}
              >
                <RefreshCw aria-hidden="true" className="size-3" />
                重试
              </button>
            )}
          </>
        ) : (
          <span>总量由 Agent 上报，分项为本地估算</span>
        )}
      </div>
    </div>
  );
}

function MessagesDetailView({ breakdown }: { breakdown: ContextWindowBreakdown }) {
  const { messagesDetail } = breakdown;
  const rows = [
    { label: "用户输入", tokens: messagesDetail.userTokens },
    { label: "助手回复与思考", tokens: messagesDetail.assistantTokens },
    { label: "工具调用与输出", tokens: messagesDetail.toolTokens },
    ...(messagesDetail.compactedSummaryTokens > 0
      ? [{ label: "早期压缩摘要", tokens: messagesDetail.compactedSummaryTokens }]
      : []),
  ];

  const total = rows.reduce((sum, row) => sum + row.tokens, 0);
  if (total === 0 && messagesDetail.topTools.length === 0) {
    return <p className="m-0 py-2 text-muted-foreground">当前没有活跃消息。</p>;
  }

  return (
    <>
      <div className="flex flex-col gap-1 rounded-md border border-border/70 bg-muted/30 p-2">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{row.label}</span>
            <span
              className="font-mono text-foreground tabular-nums"
              title={`${row.tokens.toLocaleString()} tokens`}
            >
              {row.tokens > 0 ? `~${formatTokens(row.tokens)}` : "0"}
            </span>
          </div>
        ))}
      </div>

      {messagesDetail.topTools.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-[11px] font-medium text-muted-foreground">
            占用最多的工具调用（当前活跃区间）
          </div>
          <ul className="flex flex-col gap-1">
            {messagesDetail.topTools.map((tool) => (
              <li
                key={tool.toolCallId}
                className="flex items-center justify-between gap-2 rounded-sm px-1.5 py-1 hover:bg-muted/50"
              >
                <span className="min-w-0 truncate text-foreground" title={tool.title}>
                  {tool.title}
                </span>
                <span
                  className="shrink-0 font-mono text-muted-foreground tabular-nums"
                  title={`${tool.tokens.toLocaleString()} tokens`}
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
  const { rulesDetail } = breakdown;
  if (rulesDetail.length === 0) {
    return <p className="m-0 py-2 text-muted-foreground">当前 Agent 未命中规则或常驻记忆。</p>;
  }

  return (
    <ul className="flex flex-col gap-1">
      {rulesDetail.map((item) => (
        <li
          key={item.id}
          title={item.path || item.summary || item.name}
          className={cn(
            "flex items-start justify-between gap-2 rounded-sm px-1.5 py-1 hover:bg-muted/50",
            !item.enabled && "opacity-60",
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-foreground">{item.name}</div>
            <div className="truncate text-[11px] text-muted-foreground">{item.sourceLabel}</div>
          </div>
          <span
            className="shrink-0 font-mono text-muted-foreground tabular-nums"
            title={`${item.tokens.toLocaleString()} tokens`}
          >
            {item.enabled ? (item.tokens > 0 ? `~${formatTokens(item.tokens)}` : "0") : "已暂停"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SkillsDetailView({ breakdown }: { breakdown: ContextWindowBreakdown }) {
  const { skillsDetail } = breakdown;
  if (skillsDetail.items.length === 0) {
    return <p className="m-0 py-2 text-muted-foreground">暂无本地技能。</p>;
  }

  return (
    <>
      <p className="m-0 text-[11px] text-muted-foreground tabular-nums">
        已注入 {skillsDetail.includedCount} / {skillsDetail.enabledCount} 个已启用技能
        {skillsDetail.truncatedCount > 0 && (
          <span className="text-amber-600 dark:text-amber-400">
            （{skillsDetail.truncatedCount} 个超出 20K 扩展上限被略过）
          </span>
        )}
      </p>
      <ul className="flex flex-col gap-1">
        {skillsDetail.items.map((skill) => {
          const status = !skill.enabled
            ? "已停用"
            : skill.deduplicated
              ? "同名略过"
              : skill.truncated
                ? "超限略过"
                : skill.included
                  ? "已注入"
                  : "未注入";
          return (
            <li
              key={skill.id}
              title={skill.description || skill.skillFilePath}
              className={cn(
                "flex items-center justify-between gap-2 rounded-sm px-1.5 py-1 hover:bg-muted/50",
                (!skill.enabled || !skill.included) && "opacity-60",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-foreground">{skill.name}</div>
                <div className="text-[11px] text-muted-foreground">{status}</div>
              </div>
              <span
                className="shrink-0 font-mono text-muted-foreground tabular-nums"
                title={`索引 ~${skill.indexTokens.toLocaleString()} tokens · 全文 ~${skill.fullTokens.toLocaleString()} tokens`}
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
  const { mcpDetail } = breakdown;
  if (mcpDetail.servers.length === 0) {
    return <p className="m-0 py-2 text-muted-foreground">暂无 MCP 服务。</p>;
  }

  return (
    <>
      <p className="m-0 text-[11px] text-muted-foreground tabular-nums">
        已启用 {mcpDetail.enabledServerCount} 个服务 · {mcpDetail.totalToolCount} 个工具
        {mcpDetail.unprobedEnabledServerCount > 0 && (
          <span>（{mcpDetail.unprobedEnabledServerCount} 个未探测）</span>
        )}
      </p>
      <ul className="flex flex-col gap-1">
        {mcpDetail.servers.map((server) => {
          const subtitle = !server.enabled
            ? "已停用"
            : server.probed
              ? `${server.toolCount} 个工具`
              : server.error
                ? "探测失败"
                : "未探测";
          return (
            <li
              key={server.key}
              className={cn(
                "flex items-center justify-between gap-2 rounded-sm px-1.5 py-1 hover:bg-muted/50",
                !server.enabled && "opacity-60",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-foreground">{server.name}</div>
                <div className="text-[11px] text-muted-foreground">{subtitle}</div>
              </div>
              <span
                className="shrink-0 font-mono text-muted-foreground tabular-nums"
                title={`${server.tokens.toLocaleString()} tokens`}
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

export function CodingContextPopover({
  open,
  onOpenChange,
  percent,
  ariaLabel,
  breakdown,
  budgetLoading = false,
  budgetError = "",
  onRetryBudget,
  onOpenContextBudget,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  percent: number | undefined;
  ariaLabel: string;
  breakdown: ContextWindowBreakdown | null;
  budgetLoading?: boolean;
  budgetError?: string;
  onRetryBudget?: () => void;
  onOpenContextBudget?: () => void;
}) {
  // 每次重新打开默认回到总览页（用 key 跟随关闭重置内部视图状态）。
  const [instanceKey, setInstanceKey] = useState(0);
  useEffect(() => {
    if (!open) setInstanceKey((k) => k + 1);
  }, [open]);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-auto"
          aria-label={ariaLabel}
          title={ariaLabel}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="size-4 -rotate-90"
            fill="none"
            strokeWidth="2"
          >
            <circle cx="10" cy="10" r="8" className="stroke-muted-foreground/40" />
            {percent !== undefined && percent > 0 && (
              <circle
                cx="10"
                cy="10"
                r="8"
                pathLength="100"
                strokeDasharray={`${percent} 100`}
                className={usageStroke(percent)}
              />
            )}
          </svg>
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" aria-label="上下文窗口" className="w-80 p-3.5">
        <CodingContextPopoverCard
          key={instanceKey}
          breakdown={breakdown}
          budgetLoading={budgetLoading}
          budgetError={budgetError}
          onRetryBudget={onRetryBudget}
          onOpenContextBudget={
            onOpenContextBudget
              ? () => {
                  onOpenChange(false);
                  onOpenContextBudget();
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}
