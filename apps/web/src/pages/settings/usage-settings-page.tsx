/**
 * 设置 → Coding → 用量 页面（`/settings/coding/usage`）。
 *
 * 集中展示 SoloLab 本地记录的 ACP 会话统计：
 * - 活跃任务（实时耗时、模型、生成状态）；
 * - 估算费用、输入/输出/缓存 Token 拆解与缓存命中率；
 * - TTFT 与输出速度（tok/s）；
 * - 每日趋势柱状图与按模型明细；
 * - macOS 菜单栏常驻开关与订阅等级徽章配置。
 */
import type {
  SubscriptionTier,
  UsageRange,
  UsageSettings,
  UsageSummary,
} from "@sololab/desktop/api";
import { Activity, Coins, Gauge, Layers, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Badge } from "../../components/ui/badge.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "../../components/ui/chart.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table.tsx";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import {
  formatElapsed,
  formatSpeed,
  formatTokens,
  formatTtft,
  formatUsd,
} from "../../lib/usage-format.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

const RANGE_OPTIONS: { value: UsageRange; label: string }[] = [
  { value: "today", label: "今日" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
  { value: "all", label: "全部" },
];

const PRESET_LABELS: Record<string, string> = {
  agy: "Antigravity",
  grok: "Grok Build",
  codex: "Codex",
  claude: "Claude Code",
  gemini: "Gemini CLI",
  custom: "自定义 Agent",
};

function formatPresetLabel(presetId: string): string {
  return PRESET_LABELS[presetId] ?? presetId;
}

const CHART_CONFIG = {
  estimatedCostUsd: {
    label: "估算费用 (USD)",
    color: "var(--chart-1)",
  },
  totalTokens: {
    label: "总 Tokens",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig;

export function UsageSettingsPage() {
  const [range, setRange] = useState<UsageRange>("30d");
  const [chartMetric, setChartMetric] = useState<"estimatedCostUsd" | "totalTokens">(
    "estimatedCostUsd",
  );
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [settings, setSettings] = useState<UsageSettings | null>(null);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadSummary = useCallback(async (targetRange: UsageRange) => {
    if (!isDesktop) return;
    try {
      const data = await desktop().usage.summary(targetRange);
      setSummary(data);
      setError("");
    } catch {
      setError("无法读取用量统计数据。");
    }
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    void loadSummary(range);
  }, [loadSummary, range]);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void desktop()
      .usage.settings()
      .then((loaded) => {
        if (active) setSettings(loaded);
      })
      .catch(() => {});

    const off = desktop().usage.onEvent((event) => {
      if (event.kind === "activeTasksChanged") {
        setSummary((prev) => (prev ? { ...prev, activeTasks: event.tasks } : prev));
      } else if (event.kind === "recordAdded") {
        void loadSummary(range);
      } else if (event.kind === "settingsChanged") {
        setSettings(event.settings);
      }
    });
    return () => {
      active = false;
      off();
    };
  }, [loadSummary, range]);

  // 有活跃任务时每秒刷新一次耗时显示。
  const hasActiveTasks = (summary?.activeTasks.length ?? 0) > 0;
  useEffect(() => {
    if (!hasActiveTasks) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveTasks]);

  const updateSettings = async (patch: Partial<UsageSettings>) => {
    if (!isDesktop) return;
    try {
      const saved = await desktop().usage.saveSettings(patch);
      setSettings(saved);
    } catch {
      setError("保存菜单栏设置失败，请重试。");
    }
  };

  const cacheHitPercent =
    summary?.cacheHitRate !== null && summary?.cacheHitRate !== undefined
      ? `${(summary.cacheHitRate * 100).toFixed(1)}%`
      : "—";

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl font-semibold">用量</h1>
          <p className="m-0 text-sm text-muted-foreground">
            统计 SoloLab 本地 ACP 会话的 Token、速度与参考费用；账号配额可在 macOS 菜单栏查看。
          </p>
        </div>
        {isDesktop && (
          <Tabs value={range} onValueChange={(value) => setRange(value as UsageRange)}>
            <TabsList>
              {RANGE_OPTIONS.map((opt) => (
                <TabsTrigger key={opt.value} value={opt.value}>
                  {opt.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
      </header>

      {!isDesktop ? (
        <p className="text-sm text-muted-foreground">请在 Mac App 中查看用量统计与菜单栏设置。</p>
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        <>
          {/* 活跃任务 */}
          <SettingsGroup title="活跃任务">
            {summary?.activeTasks.length ? (
              summary.activeTasks.map((task) => (
                <div
                  key={task.sessionId}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="size-2 shrink-0 animate-pulse rounded-full bg-green-600 dark:bg-green-400" />
                    <span className="truncate font-medium">
                      {task.title || task.sessionId.slice(0, 12)}
                    </span>
                    {task.presetId && (
                      <Badge variant="secondary" className="shrink-0 text-xs font-normal">
                        {formatPresetLabel(task.presetId)}
                      </Badge>
                    )}
                    {task.modelId && (
                      <Badge variant="outline" className="shrink-0 text-xs font-normal">
                        {task.modelId}
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    <span>{task.streaming ? "生成中" : "等待首字"}</span>
                    <span className="font-mono tabular-nums">
                      {formatElapsed(task.startedAt, nowMs)}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
                <Activity aria-hidden="true" className="size-4" />
                <span>当前没有运行中的 ACP 任务</span>
              </div>
            )}
          </SettingsGroup>

          {/* 核心指标概览 */}
          <section
            aria-label="用量总览"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <StatCard
              icon={<Coins className="size-4 text-muted-foreground" />}
              label="预估费用"
              value={formatUsd(summary?.estimatedCostUsd ?? 0)}
              detail={
                summary && summary.savedByCacheUsd > 0
                  ? `缓存省 ${formatUsd(summary.savedByCacheUsd)} · ${summary.requests} 次请求`
                  : `${summary?.requests ?? 0} 次请求`
              }
            />
            <StatCard
              icon={<Layers className="size-4 text-muted-foreground" />}
              label="总 Tokens"
              value={formatTokens(summary?.totalTokens ?? 0)}
              detail={`缓存命中率 ${cacheHitPercent}`}
            />
            <StatCard
              icon={<Zap className="size-4 text-muted-foreground" />}
              label="平均 TTFT"
              value={formatTtft(summary?.avgTtftMs ?? null)}
              detail={
                summary?.latestTtftMs !== null && summary?.latestTtftMs !== undefined
                  ? `最近 ${formatTtft(summary.latestTtftMs)}`
                  : "暂无首字样本"
              }
            />
            <StatCard
              icon={<Gauge className="size-4 text-muted-foreground" />}
              label="平均输出速度"
              value={formatSpeed(summary?.avgTokensPerSec ?? null)}
              detail={
                summary?.latestTokensPerSec !== null && summary?.latestTokensPerSec !== undefined
                  ? `最近 ${formatSpeed(summary.latestTokensPerSec)}`
                  : "暂无速度样本"
              }
            />
          </section>

          {/* Token 拆解 */}
          <section aria-label="Token 构成" className="flex flex-col gap-3">
            <h2 className="m-0 text-base font-medium">Token 构成</h2>
            <Card className="border border-border bg-muted py-0 ring-0">
              <CardContent className="grid grid-cols-2 gap-4 py-4 sm:grid-cols-4">
                <TokenBreakdownItem
                  label="新增输入"
                  value={formatTokens(summary?.inputTokens ?? 0)}
                />
                <TokenBreakdownItem label="输出" value={formatTokens(summary?.outputTokens ?? 0)} />
                <TokenBreakdownItem
                  label="缓存读取"
                  value={formatTokens(summary?.cachedReadTokens ?? 0)}
                  accent
                />
                <TokenBreakdownItem
                  label="思考 / 缓存写入"
                  value={`${formatTokens(summary?.thoughtTokens ?? 0)} / ${formatTokens(summary?.cachedWriteTokens ?? 0)}`}
                />
              </CardContent>
            </Card>
          </section>

          {/* 每日趋势 */}
          <section aria-label="每日趋势" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="m-0 text-base font-medium">每日趋势</h2>
              <Tabs
                value={chartMetric}
                onValueChange={(value) =>
                  setChartMetric(value as "estimatedCostUsd" | "totalTokens")
                }
              >
                <TabsList>
                  <TabsTrigger value="estimatedCostUsd">费用</TabsTrigger>
                  <TabsTrigger value="totalTokens">Tokens</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            <Card className="border border-border bg-muted py-0 ring-0">
              <CardContent className="pt-4 pb-2">
                {summary?.daily.length ? (
                  <ChartContainer config={CHART_CONFIG} className="h-52 w-full">
                    <BarChart
                      data={summary.daily}
                      margin={{ left: 0, right: 8, top: 4, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        tickFormatter={(value: string) => value.slice(5)}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={54}
                        tickFormatter={(value: number) =>
                          chartMetric === "estimatedCostUsd"
                            ? formatUsd(value)
                            : formatTokens(value)
                        }
                      />
                      <ChartTooltip
                        content={
                          <ChartTooltipContent
                            formatter={(value) =>
                              chartMetric === "estimatedCostUsd"
                                ? formatUsd(Number(value))
                                : formatTokens(Number(value))
                            }
                          />
                        }
                      />
                      <Bar
                        dataKey={chartMetric}
                        fill={`var(--color-${chartMetric})`}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ChartContainer>
                ) : (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    该时间范围内还没有 ACP 对话记录
                  </p>
                )}
              </CardContent>
            </Card>
          </section>

          {/* 按 Agent 分布 */}
          {summary && summary.byPreset.length > 0 && (
            <section aria-label="按 Agent 分布" className="flex flex-col gap-3">
              <h2 className="m-0 text-base font-medium">按 Agent 分布</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {summary.byPreset.map((item) => {
                  const hitRate =
                    item.cacheHitRate !== null ? `${(item.cacheHitRate * 100).toFixed(1)}%` : "—";
                  return (
                    <Card key={item.presetId} className="border border-border bg-muted py-0 ring-0">
                      <CardContent className="flex flex-col gap-1.5 py-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">
                            {formatPresetLabel(item.presetId)}
                          </span>
                          <span className="font-mono text-sm font-semibold tabular-nums">
                            {formatUsd(item.estimatedCostUsd)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
                          <span>{item.requests} 次请求</span>
                          <span>{formatTokens(item.totalTokens)} tokens</span>
                          <span>缓存 {hitRate}</span>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}

          {/* 按模型统计 */}
          <section aria-label="按模型分布" className="flex flex-col gap-3">
            <h2 className="m-0 text-base font-medium">按模型分布</h2>
            <Card className="border border-border bg-muted py-0 ring-0">
              <CardContent className="px-0 py-0">
                {summary?.byModel.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>模型</TableHead>
                        <TableHead className="text-right">请求</TableHead>
                        <TableHead className="text-right">输入 / 输出 / 缓存</TableHead>
                        <TableHead className="text-right">TTFT / 速度</TableHead>
                        <TableHead className="text-right">参考费用</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.byModel.map((row) => {
                        const share =
                          summary.estimatedCostUsd > 0
                            ? `${((row.estimatedCostUsd / summary.estimatedCostUsd) * 100).toFixed(1)}%`
                            : "—";
                        return (
                          <TableRow key={row.modelId}>
                            <TableCell className="font-medium">{row.modelId}</TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {row.requests}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                              {formatTokens(row.inputTokens)} / {formatTokens(row.outputTokens)} /{" "}
                              {formatTokens(row.cachedReadTokens)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                              {formatTtft(row.avgTtftMs)} · {formatSpeed(row.avgTokensPerSec)}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              <span>{formatUsd(row.estimatedCostUsd)}</span>
                              <span className="ml-1.5 text-xs text-muted-foreground">{share}</span>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="m-0 py-6 text-center text-sm text-muted-foreground">
                    发送 Coding 对话后，这里会自动按模型汇总消耗
                  </p>
                )}
              </CardContent>
            </Card>
          </section>

          {/* macOS 菜单栏设置 */}
          {settings && (
            <SettingsGroup title="macOS 菜单栏">
              <SettingRow
                title="在菜单栏显示配额"
                description="常驻系统顶部菜单栏，点击查看 Antigravity 剩余限额与 Grok Build 今日用量。"
              >
                <Switch
                  aria-label="在菜单栏显示配额"
                  checked={settings.menuBarEnabled}
                  onCheckedChange={(checked) => void updateSettings({ menuBarEnabled: checked })}
                />
              </SettingRow>
              <SettingRow
                title="订阅等级徽章"
                description="显示在菜单栏弹窗右上角（官方 CLI 暂不返回该字段，可按账号等级手动选择）。"
              >
                <NativeSelect
                  aria-label="订阅等级徽章"
                  value={settings.subscriptionTier}
                  onChange={(event) =>
                    void updateSettings({
                      subscriptionTier: event.target.value as SubscriptionTier,
                    })
                  }
                >
                  <NativeSelectOption value="ultra">Ultra</NativeSelectOption>
                  <NativeSelectOption value="pro">Pro</NativeSelectOption>
                  <NativeSelectOption value="free">Free</NativeSelectOption>
                  <NativeSelectOption value="none">不显示</NativeSelectOption>
                </NativeSelect>
              </SettingRow>
            </SettingsGroup>
          )}
        </>
      )}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <Card className="border border-border bg-muted py-0 ring-0">
      <CardContent className="flex flex-col gap-1.5 py-4">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{label}</span>
          {icon}
        </div>
        <div className="font-mono text-xl font-semibold tracking-tight tabular-nums">{value}</div>
        <div className="text-xs text-muted-foreground">{detail}</div>
      </CardContent>
    </Card>
  );
}

function TokenBreakdownItem({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={`font-mono text-base font-medium tabular-nums ${accent ? "text-primary" : "text-foreground"}`}
      >
        {value}
      </span>
    </div>
  );
}
