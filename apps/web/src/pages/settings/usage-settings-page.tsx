/**
 * 设置 → Coding → 用量 页面（`/settings/coding/usage`）。
 *
 * 采用 4 段式结构展示 SoloLab 本地 ACP 用量统计：
 * 1. 顶部筛选条（Agent 下拉筛选 + 模型筛选 + 时间范围）；
 * 2. 4 张核心 KPI 卡片 + 可折叠「更多指标」（Token 构成、平均 TTFT、输出速度）；
 * 3. 36 周 × 7 天用量热力图矩阵（展示每日 Token 消耗，悬停查看请求与成本明细）；
 * 4. 底部多 Tab 明细表（请求日志 / 按 Agent / 按模型 / 定价），菜单栏设置收进右上角弹出层。
 */
import type {
  SubscriptionTier,
  UsageDailyPoint,
  UsagePriceItem,
  UsageRange,
  UsageSettings,
  UsageSummary,
  UsageTurnLog,
} from "@sololab/desktop/api";
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Coins,
  Hash,
  Layers,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentIcon } from "../../components/provider-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";
import { UsageHeatmap } from "../../components/usage-heatmap.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { formatSpeed, formatTokens, formatTtft, formatUsd } from "../../lib/usage-format.ts";

const RANGE_OPTIONS: { value: UsageRange; label: string }[] = [
  { value: "today", label: "今日" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
  { value: "all", label: "全部" },
];

const LOG_PAGE_SIZE = 20;

const PRESET_LABELS: Record<string, string> = {
  agy: "Antigravity",
  grok: "Grok Build",
  codex: "Codex",
  claude: "Claude Code",
  pi: "Pi",
  gemini: "Gemini CLI",
  custom: "自定义 Agent",
};

function formatPresetLabel(presetId: string): string {
  return PRESET_LABELS[presetId] ?? presetId;
}

function formatLogTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}:${ss}`;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day} ${hh}:${mm}`;
}

export function UsageSettingsPage() {
  const [range, setRange] = useState<UsageRange>("30d");
  const [presetFilter, setPresetFilter] = useState<string>("all");
  const [modelFilter, setModelFilter] = useState<string>("all");
  const [detailTab, setDetailTab] = useState<"logs" | "presets" | "models" | "pricing">("logs");
  const [showMoreMetrics, setShowMoreMetrics] = useState(false);
  const [logPage, setLogPage] = useState(1);

  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [heatmapDaily, setHeatmapDaily] = useState<UsageDailyPoint[]>([]);
  const [logs, setLogs] = useState<UsageTurnLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [pricing, setPricing] = useState<UsagePriceItem[]>([]);
  const [settings, setSettings] = useState<UsageSettings | null>(null);
  const [enabledPresets, setEnabledPresets] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");

  const summarySeqRef = useRef(0);
  const logsSeqRef = useRef(0);
  const hasSummaryRef = useRef(false);
  const queryRef = useRef({ range, presetFilter, modelFilter, logPage });
  queryRef.current = { range, presetFilter, modelFilter, logPage };

  const loadLogs = useCallback(
    async (targetRange: UsageRange, presetId: string, modelId: string, page: number) => {
      if (!isDesktop) return;
      const seq = ++logsSeqRef.current;
      const filter = {
        presetId: presetId !== "all" ? presetId : undefined,
        modelId: modelId !== "all" ? modelId : undefined,
      };
      setLogsLoading(true);
      try {
        const recentLogs = await desktop().usage.logs({
          range: targetRange,
          ...filter,
          limit: LOG_PAGE_SIZE,
          offset: Math.max(0, page - 1) * LOG_PAGE_SIZE,
        });
        if (seq !== logsSeqRef.current) return;
        setLogs(recentLogs);
      } catch {
        if (seq !== logsSeqRef.current) return;
        if (hasSummaryRef.current) toast.error("读取请求日志失败，请稍后重试。");
        else setLoadError("无法读取用量统计数据。");
      } finally {
        if (seq === logsSeqRef.current) {
          setLogsLoading(false);
        }
      }
    },
    [],
  );

  const loadSummary = useCallback(
    async (targetRange: UsageRange, presetId: string, modelId: string, notifyError = false) => {
      if (!isDesktop) return;
      const seq = ++summarySeqRef.current;
      const filter = {
        presetId: presetId !== "all" ? presetId : undefined,
        modelId: modelId !== "all" ? modelId : undefined,
      };
      setRefreshing(true);
      try {
        const summaryPromise = desktop().usage.summary(targetRange, filter);
        const allSummaryPromise =
          targetRange === "all" ? summaryPromise : desktop().usage.summary("all", filter);
        const [data, allData] = await Promise.all([summaryPromise, allSummaryPromise]);
        if (seq !== summarySeqRef.current) return;
        hasSummaryRef.current = true;
        setSummary(data);
        setHeatmapDaily(allData.daily);
        setLoadError("");
      } catch {
        if (seq !== summarySeqRef.current) return;
        if (hasSummaryRef.current || notifyError) {
          toast.error("刷新用量统计失败，请稍后重试。");
        } else {
          setLoadError("无法读取用量统计数据。");
        }
      } finally {
        if (seq === summarySeqRef.current) {
          setRefreshing(false);
        }
      }
    },
    [],
  );

  const loadAll = useCallback(
    async (
      targetRange: UsageRange,
      presetId: string,
      modelId: string,
      page: number,
      notify = false,
    ) => {
      await Promise.all([
        loadSummary(targetRange, presetId, modelId, notify),
        loadLogs(targetRange, presetId, modelId, page),
      ]);
      if (notify && hasSummaryRef.current) {
        toast.success("已刷新用量数据");
      }
    },
    [loadLogs, loadSummary],
  );

  useEffect(() => {
    if (!isDesktop) return;
    void loadSummary(range, presetFilter, modelFilter);
  }, [loadSummary, range, presetFilter, modelFilter]);

  useEffect(() => {
    if (!isDesktop) return;
    void loadLogs(range, presetFilter, modelFilter, logPage);
  }, [loadLogs, range, presetFilter, modelFilter, logPage]);

  // 静态配置和事件订阅只在挂载时执行一次，避免翻页/改筛选时反复重查定价表和重绑监听。
  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void Promise.all([
      desktop()
        .usage.settings()
        .then((loaded) => {
          if (active) setSettings(loaded);
        })
        .catch(() => {}),
      desktop()
        .usage.pricing()
        .then((items) => {
          if (active) setPricing(items);
        })
        .catch(() => {}),
      desktop()
        .agent.getConfig()
        .then((snapshot) => {
          if (active) setEnabledPresets(snapshot.config.enabledPresetIds);
        })
        .catch(() => {}),
    ]);

    const off = desktop().usage.onEvent((event) => {
      if (event.kind === "recordAdded") {
        const latest = queryRef.current;
        void loadAll(latest.range, latest.presetFilter, latest.modelFilter, latest.logPage);
      } else if (event.kind === "settingsChanged") {
        setSettings(event.settings);
      }
    });
    return () => {
      active = false;
      off();
    };
  }, [loadAll]);

  const presetOptions = useMemo(() => {
    const merged = new Set<string>(enabledPresets);
    for (const id of summary?.availablePresets ?? []) {
      if (id) merged.add(id);
    }
    return Array.from(merged);
  }, [enabledPresets, summary?.availablePresets]);

  const modelOptions = useMemo(() => summary?.availableModels ?? [], [summary?.availableModels]);

  const updateSettings = async (patch: Partial<UsageSettings>) => {
    if (!isDesktop) return;
    try {
      const saved = await desktop().usage.saveSettings(patch);
      setSettings(saved);
    } catch {
      // 局部设置失败走轻提示，绝不清空整个统计看板。
      toast.error("保存菜单栏设置失败，请重试。");
    }
  };

  const cacheHitPercent =
    summary?.cacheHitRate !== null && summary?.cacheHitRate !== undefined
      ? `${(summary.cacheHitRate * 100).toFixed(1)}%`
      : "—";

  const totalLogCount = summary?.requests ?? logs.length;
  const totalLogPages = Math.max(1, Math.ceil(totalLogCount / LOG_PAGE_SIZE));
  const currentLogPage = Math.min(logPage, totalLogPages);

  return (
    <div className="flex flex-col gap-6">
      {/* 顶部标题与菜单栏设置 */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="m-0 text-2xl font-semibold">用量统计</h1>
          <p className="m-0 text-sm text-muted-foreground">
            统计 SoloLab 本地 ACP 会话的 Token、请求流水与参考费用。
          </p>
        </div>

        {isDesktop && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshing}
              className="h-8 gap-1.5 text-xs"
              onClick={() => void loadAll(range, presetFilter, modelFilter, currentLogPage, true)}
            >
              <RefreshCw
                aria-hidden="true"
                className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              立即刷新
            </Button>

            {settings && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
                    <SlidersHorizontal aria-hidden="true" className="size-3.5" />
                    菜单栏设置
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 p-3.5">
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium">macOS 菜单栏配额</span>
                      <span className="text-xs text-muted-foreground">
                        常驻系统顶部菜单栏，查看 Antigravity 订阅剩余配额与重置倒计时。
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5">
                      <span className="text-xs font-medium">在菜单栏显示配额</span>
                      <Switch
                        aria-label="在菜单栏显示配额"
                        checked={settings.menuBarEnabled}
                        onCheckedChange={(checked) =>
                          void updateSettings({ menuBarEnabled: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className={`text-xs font-medium ${
                          settings.menuBarEnabled ? "" : "text-muted-foreground"
                        }`}
                      >
                        订阅等级徽章
                      </span>
                      <NativeSelect
                        aria-label="订阅等级徽章"
                        className="h-7 text-xs"
                        disabled={!settings.menuBarEnabled}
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
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            )}
          </div>
        )}
      </header>

      {!isDesktop ? (
        <p className="text-sm text-muted-foreground">请在 Mac App 中查看用量统计与菜单栏设置。</p>
      ) : !summary && loadError ? (
        <Card className="border border-border bg-muted py-0 ring-0">
          <CardContent className="flex items-center justify-between gap-4 py-6">
            <p role="alert" className="m-0 text-sm text-destructive">
              {loadError}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadAll(range, presetFilter, modelFilter, currentLogPage)}
            >
              重试
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 第 1 段：筛选条 */}
          <section
            aria-label="筛选条件"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label="按 Agent 筛选"
                className="h-8 text-xs"
                value={presetFilter}
                onChange={(event) => {
                  setPresetFilter(event.target.value);
                  setModelFilter("all");
                  setLogPage(1);
                }}
              >
                <NativeSelectOption value="all">全部 Agent</NativeSelectOption>
                {presetOptions.map((presetId) => (
                  <NativeSelectOption key={presetId} value={presetId}>
                    {formatPresetLabel(presetId)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>

              <NativeSelect
                aria-label="按模型筛选"
                className="h-8 text-xs"
                value={modelFilter}
                onChange={(event) => {
                  setModelFilter(event.target.value);
                  setLogPage(1);
                }}
              >
                <NativeSelectOption value="all">全部模型</NativeSelectOption>
                {modelOptions.map((modelId) => (
                  <NativeSelectOption key={modelId} value={modelId}>
                    {modelId}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            <Tabs
              value={range}
              onValueChange={(value) => {
                setRange(value as UsageRange);
                setLogPage(1);
              }}
            >
              <TabsList>
                {RANGE_OPTIONS.map((opt) => (
                  <TabsTrigger key={opt.value} value={opt.value}>
                    {opt.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </section>

          {/* 第 2 段：4 张核心 KPI 卡片 + 可折叠更多指标 */}
          <section aria-label="核心指标" className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                icon={<Coins className="size-4 text-muted-foreground" />}
                label="总成本"
                value={formatUsd(summary?.estimatedCostUsd ?? 0)}
                detail={
                  summary && summary.savedByCacheUsd > 0
                    ? `缓存已省 ${formatUsd(summary.savedByCacheUsd)}`
                    : "参考估算费用"
                }
              />
              <StatCard
                icon={<Hash className="size-4 text-muted-foreground" />}
                label="总请求数"
                value={(summary?.requests ?? 0).toLocaleString()}
                detail={
                  presetFilter === "all"
                    ? "全部已记录轮次"
                    : `${formatPresetLabel(presetFilter)} 轮次`
                }
              />
              <StatCard
                icon={<Layers className="size-4 text-muted-foreground" />}
                label="总消耗 Tokens"
                value={formatTokens(summary?.totalTokens ?? 0)}
                detail={`输入 ${formatTokens(summary?.inputTokens ?? 0)} · 输出 ${formatTokens(summary?.outputTokens ?? 0)}`}
              />
              <StatCard
                icon={<Sparkles className="size-4 text-muted-foreground" />}
                label="缓存命中率"
                value={cacheHitPercent}
                detail={`缓存读取 ${formatTokens(summary?.cachedReadTokens ?? 0)}`}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setShowMoreMetrics((prev) => !prev)}
              >
                <span>更多指标</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`size-3.5 transition-transform duration-150 ${showMoreMetrics ? "rotate-180" : ""}`}
                />
              </Button>
            </div>

            {showMoreMetrics && (
              <Card className="border border-border bg-muted py-0 ring-0">
                <CardContent className="grid grid-cols-2 gap-4 py-4 sm:grid-cols-3 lg:grid-cols-6">
                  <TokenBreakdownItem
                    label="新增输入"
                    value={formatTokens(summary?.inputTokens ?? 0)}
                  />
                  <TokenBreakdownItem
                    label="输出"
                    value={formatTokens(summary?.outputTokens ?? 0)}
                  />
                  <TokenBreakdownItem
                    label="缓存读取"
                    value={formatTokens(summary?.cachedReadTokens ?? 0)}
                    accent
                  />
                  <TokenBreakdownItem
                    label="思考 / 缓存写入"
                    value={`${formatTokens(summary?.thoughtTokens ?? 0)} / ${formatTokens(summary?.cachedWriteTokens ?? 0)}`}
                  />
                  <TokenBreakdownItem
                    label="平均 TTFT"
                    value={formatTtft(summary?.avgTtftMs ?? null)}
                  />
                  <TokenBreakdownItem
                    label="平均输出速度"
                    value={formatSpeed(summary?.avgTokensPerSec ?? null)}
                  />
                </CardContent>
              </Card>
            )}
          </section>

          {/* 第 3 段：36 周 × 7 天用量热力图 */}
          <UsageHeatmap
            daily={heatmapDaily}
            weeks={36}
            subtitle="近 36 周总览（不受时间范围筛选影响）"
          />

          {/* 第 4 段：底部多 Tab 明细表 */}
          <section aria-label="用量明细" className="flex flex-col gap-3">
            <Tabs
              value={detailTab}
              onValueChange={(value) =>
                setDetailTab(value as "logs" | "presets" | "models" | "pricing")
              }
            >
              <TabsList>
                <TabsTrigger value="logs">请求日志</TabsTrigger>
                <TabsTrigger value="presets">按 Agent</TabsTrigger>
                <TabsTrigger value="models">按模型</TabsTrigger>
                <TabsTrigger value="pricing">定价</TabsTrigger>
              </TabsList>

              <TabsContent value="logs" className="mt-3">
                <Card className="border border-border bg-muted py-0 ring-0">
                  <CardContent className="px-0 py-0">
                    {logs.length ? (
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="px-3 whitespace-nowrap">时间</TableHead>
                              <TableHead className="px-3 whitespace-nowrap">Agent</TableHead>
                              <TableHead className="px-3 whitespace-nowrap">模型</TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                新增输入
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                输出
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                缓存命中
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                思考
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                成本
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                速度
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {logs.map((row) => (
                              <TableRow key={row.id}>
                                <TableCell className="px-3 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                  {formatLogTime(row.finishedAt)}
                                </TableCell>
                                <TableCell className="px-3 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                                    <AgentIcon presetId={row.presetId} className="size-3.5" />
                                    <span>{formatPresetLabel(row.presetId)}</span>
                                  </span>
                                </TableCell>
                                <TableCell
                                  title={row.modelId}
                                  className="max-w-36 truncate px-3 text-xs font-medium"
                                >
                                  {row.modelId}
                                </TableCell>
                                <TableCell className="px-3 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                                  {formatTokens(row.inputTokens)}
                                </TableCell>
                                <TableCell className="px-3 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                                  {formatTokens(row.outputTokens)}
                                </TableCell>
                                <TableCell className="px-3 text-right font-mono text-xs whitespace-nowrap text-primary tabular-nums">
                                  {formatTokens(row.cachedReadTokens)}
                                </TableCell>
                                <TableCell className="px-3 text-right font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                  {formatTokens(row.thoughtTokens)}
                                </TableCell>
                                <TableCell className="px-3 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                                  {formatUsd(row.estimatedCostUsd)}
                                </TableCell>
                                <TableCell className="px-3 text-right font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                  {formatSpeed(row.tokensPerSec)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <EmptyDetail message="当前筛选条件下还没有请求日志" />
                    )}
                    {totalLogCount > 0 && (
                      <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
                        <span className="tabular-nums">
                          共 {totalLogCount.toLocaleString()} 条 · 第 {currentLogPage} /{" "}
                          {totalLogPages} 页
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 px-2.5 text-xs"
                            disabled={currentLogPage <= 1 || logsLoading || refreshing}
                            onClick={() => setLogPage((page) => Math.max(1, page - 1))}
                          >
                            <ChevronLeft aria-hidden="true" className="size-3.5" />
                            上一页
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 px-2.5 text-xs"
                            disabled={currentLogPage >= totalLogPages || logsLoading || refreshing}
                            onClick={() => setLogPage((page) => Math.min(totalLogPages, page + 1))}
                          >
                            下一页
                            <ChevronRight aria-hidden="true" className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="presets" className="mt-3">
                <Card className="border border-border bg-muted py-0 ring-0">
                  <CardContent className="px-0 py-0">
                    {summary?.byPreset.length ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Agent</TableHead>
                            <TableHead className="text-right">请求</TableHead>
                            <TableHead className="text-right">输入 / 输出 / 缓存</TableHead>
                            <TableHead className="text-right">缓存命中率</TableHead>
                            <TableHead className="text-right">参考费用</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {summary.byPreset.map((row) => {
                            const hitRate =
                              row.cacheHitRate !== null
                                ? `${(row.cacheHitRate * 100).toFixed(1)}%`
                                : "—";
                            const share =
                              summary.estimatedCostUsd > 0
                                ? `${((row.estimatedCostUsd / summary.estimatedCostUsd) * 100).toFixed(1)}%`
                                : "—";
                            return (
                              <TableRow key={row.presetId}>
                                <TableCell className="font-medium">
                                  <span className="inline-flex items-center gap-2">
                                    <AgentIcon presetId={row.presetId} className="size-3.5" />
                                    <span>{formatPresetLabel(row.presetId)}</span>
                                  </span>
                                </TableCell>
                                <TableCell className="text-right font-mono tabular-nums">
                                  {row.requests}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                                  {formatTokens(row.inputTokens)} / {formatTokens(row.outputTokens)}{" "}
                                  / {formatTokens(row.cachedReadTokens)}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                  {hitRate}
                                </TableCell>
                                <TableCell className="text-right font-mono tabular-nums">
                                  <span>{formatUsd(row.estimatedCostUsd)}</span>
                                  <span className="ml-1.5 text-xs text-muted-foreground">
                                    {share}
                                  </span>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    ) : (
                      <EmptyDetail message="当前筛选条件下还没有 Agent 统计" />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="models" className="mt-3">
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
                                <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                                  {formatTokens(row.inputTokens)} / {formatTokens(row.outputTokens)}{" "}
                                  / {formatTokens(row.cachedReadTokens)}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                                  {formatTtft(row.avgTtftMs)} · {formatSpeed(row.avgTokensPerSec)}
                                </TableCell>
                                <TableCell className="text-right font-mono tabular-nums">
                                  <span>{formatUsd(row.estimatedCostUsd)}</span>
                                  <span className="ml-1.5 text-xs text-muted-foreground">
                                    {share}
                                  </span>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    ) : (
                      <EmptyDetail message="发送 Coding 对话后，这里会自动按模型汇总消耗" />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="pricing" className="mt-3">
                <Card className="border border-border bg-muted py-0 ring-0">
                  <CardContent className="px-0 py-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>模型系列</TableHead>
                          <TableHead className="text-right">新增输入 / 1M</TableHead>
                          <TableHead className="text-right">输出（含思考）/ 1M</TableHead>
                          <TableHead className="text-right">缓存读取 / 1M</TableHead>
                          <TableHead className="text-right">缓存写入 / 1M</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pricing.map((item) => (
                          <TableRow key={item.label}>
                            <TableCell className="font-medium">{item.label}</TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {formatUsd(item.inputPerM)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {formatUsd(item.outputPerM)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {formatUsd(item.cachedReadPerM)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {formatUsd(item.cachedWritePerM)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </section>
        </>
      )}
    </div>
  );
}

function EmptyDetail({ message }: { message: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
      <Activity aria-hidden="true" className="size-4" />
      <span>{message}</span>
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
        <div className="font-mono text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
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
