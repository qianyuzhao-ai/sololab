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
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentIcon } from "../../components/provider-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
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
import { formatLocaleNumber, type MessageKey, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { formatSpeed, formatTokens, formatTtft, formatUsd } from "../../lib/usage-format.ts";
import { useSettingsHeaderAction } from "./settings-layout.tsx";

const RANGE_VALUES: UsageRange[] = ["today", "7d", "30d", "all"];

const LOG_PAGE_SIZE = 20;

const KNOWN_PRESET_IDS = new Set(["agy", "grok", "codex", "claude", "pi", "gemini", "custom"]);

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
  const { t, locale } = useT();
  const formatPresetLabel = useCallback(
    (presetId: string): string =>
      KNOWN_PRESET_IDS.has(presetId)
        ? t(`settings.agentPreset.${presetId}` as MessageKey)
        : presetId,
    [t],
  );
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
        if (hasSummaryRef.current) toast.error(t("settings.usage.logsError"));
        else setLoadError(t("settings.usage.loadError"));
      } finally {
        if (seq === logsSeqRef.current) {
          setLogsLoading(false);
        }
      }
    },
    [t],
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
          toast.error(t("settings.usage.refreshError"));
        } else {
          setLoadError(t("settings.usage.loadError"));
        }
      } finally {
        if (seq === summarySeqRef.current) {
          setRefreshing(false);
        }
      }
    },
    [t],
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
        toast.success(t("settings.usage.refreshedToast"));
      }
    },
    [loadLogs, loadSummary, t],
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
      toast.error(t("settings.usage.menuBarSaveError"));
    }
  };

  const cacheHitPercent =
    summary?.cacheHitRate !== null && summary?.cacheHitRate !== undefined
      ? `${(summary.cacheHitRate * 100).toFixed(1)}%`
      : "—";

  const totalLogCount = summary?.requests ?? logs.length;
  const totalLogPages = Math.max(1, Math.ceil(totalLogCount / LOG_PAGE_SIZE));
  const currentLogPage = Math.min(logPage, totalLogPages);

  // 把刷新按钮放到浮卡无下划线顶栏右侧，菜单栏配额设置提升为下方置顶卡片。
  const headerAction = useMemo(
    () =>
      isDesktop ? (
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={refreshing}
          className="gap-1.5"
          onClick={() => void loadAll(range, presetFilter, modelFilter, currentLogPage, true)}
        >
          <RefreshCw aria-hidden="true" className={`size-3 ${refreshing ? "animate-spin" : ""}`} />
          {t("settings.usage.refreshNow")}
        </Button>
      ) : null,
    [currentLogPage, loadAll, modelFilter, presetFilter, range, refreshing, t],
  );
  useSettingsHeaderAction(headerAction);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.usage.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.usage.subtitle")}</p>
      </header>

      {isDesktop && settings && (
        <Card className="gap-0 overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
            <div className="flex min-w-48 flex-1 flex-col gap-0.5">
              <span className="text-[13px] font-medium text-foreground">
                {t("settings.usage.menuBarTitle")}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("settings.usage.menuBarDesc")}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Select
                disabled={!settings.menuBarEnabled}
                value={settings.subscriptionTier}
                onValueChange={(value) =>
                  value &&
                  void updateSettings({
                    subscriptionTier: value as SubscriptionTier,
                  })
                }
              >
                <SelectTrigger
                  size="sm"
                  aria-label={t("settings.usage.tierBadge")}
                  className="w-32 bg-background text-xs font-medium dark:bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="end">
                  <SelectItem value="ultra" className="text-xs">
                    Ultra
                  </SelectItem>
                  <SelectItem value="pro" className="text-xs">
                    Pro
                  </SelectItem>
                  <SelectItem value="free" className="text-xs">
                    Free
                  </SelectItem>
                  <SelectItem value="none" className="text-xs">
                    {t("settings.usage.tierNone")}
                  </SelectItem>
                </SelectContent>
              </Select>
              <Switch
                aria-label={t("settings.usage.menuBarToggle")}
                checked={settings.menuBarEnabled}
                onCheckedChange={(checked) => void updateSettings({ menuBarEnabled: checked })}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {!isDesktop ? (
        <p className="text-sm text-muted-foreground">{t("settings.usage.desktopOnly")}</p>
      ) : !summary && loadError ? (
        <Card className="overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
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
              {t("common.retry")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 第 1 段：筛选条 */}
          <section
            aria-label={t("settings.usage.filtersAria")}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={presetFilter}
                onValueChange={(value) => {
                  setPresetFilter(value);
                  setModelFilter("all");
                  setLogPage(1);
                }}
              >
                <SelectTrigger
                  aria-label={t("settings.usage.filterAgentAria")}
                  className="h-8 min-w-36 text-xs font-medium"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="all" className="text-xs">
                    {t("settings.usage.allAgents")}
                  </SelectItem>
                  {presetOptions.map((presetId) => (
                    <SelectItem key={presetId} value={presetId} className="text-xs">
                      {formatPresetLabel(presetId)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={modelFilter}
                onValueChange={(value) => {
                  setModelFilter(value);
                  setLogPage(1);
                }}
              >
                <SelectTrigger
                  aria-label={t("settings.usage.filterModelAria")}
                  className="h-8 min-w-40 text-xs font-medium"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="all" className="text-xs">
                    {t("settings.usage.allModels")}
                  </SelectItem>
                  {modelOptions.map((modelId) => (
                    <SelectItem key={modelId} value={modelId} className="text-xs">
                      {modelId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Tabs
              value={range}
              onValueChange={(value) => {
                setRange(value as UsageRange);
                setLogPage(1);
              }}
            >
              <TabsList>
                {RANGE_VALUES.map((value) => (
                  <TabsTrigger key={value} value={value}>
                    {t(`settings.usage.range.${value}` as MessageKey)}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </section>

          {/* 第 2 段：4 张核心 KPI 卡片 + 可折叠更多指标 */}
          <section aria-label={t("settings.usage.kpiAria")} className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                icon={<Coins className="size-4 text-muted-foreground" />}
                label={t("settings.usage.kpi.cost")}
                value={formatUsd(summary?.estimatedCostUsd ?? 0)}
                detail={
                  summary && summary.savedByCacheUsd > 0
                    ? t("settings.usage.kpi.cacheSaved", {
                        amount: formatUsd(summary.savedByCacheUsd),
                      })
                    : t("settings.usage.kpi.estimatedCost")
                }
              />
              <StatCard
                icon={<Hash className="size-4 text-muted-foreground" />}
                label={t("settings.usage.kpi.requests")}
                value={formatLocaleNumber(summary?.requests ?? 0, undefined, locale)}
                detail={
                  presetFilter === "all"
                    ? t("settings.usage.kpi.allTurns")
                    : t("settings.usage.kpi.agentTurns", {
                        agent: formatPresetLabel(presetFilter),
                      })
                }
              />
              <StatCard
                icon={<Layers className="size-4 text-muted-foreground" />}
                label={t("settings.usage.kpi.tokens")}
                value={formatTokens(summary?.totalTokens ?? 0)}
                detail={t("settings.usage.kpi.inOut", {
                  input: formatTokens(summary?.inputTokens ?? 0),
                  output: formatTokens(summary?.outputTokens ?? 0),
                })}
              />
              <StatCard
                icon={<Sparkles className="size-4 text-muted-foreground" />}
                label={t("settings.usage.kpi.cacheHit")}
                value={cacheHitPercent}
                detail={t("settings.usage.kpi.cacheRead", {
                  tokens: formatTokens(summary?.cachedReadTokens ?? 0),
                })}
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
                <span>{t("settings.usage.moreMetrics")}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`size-3.5 transition-transform duration-150 ${showMoreMetrics ? "rotate-180" : ""}`}
                />
              </Button>
            </div>

            {showMoreMetrics && (
              <Card className="overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
                <CardContent className="grid grid-cols-2 gap-4 py-4 sm:grid-cols-3 lg:grid-cols-6">
                  <TokenBreakdownItem
                    label={t("settings.usage.metric.newInput")}
                    value={formatTokens(summary?.inputTokens ?? 0)}
                  />
                  <TokenBreakdownItem
                    label={t("settings.usage.metric.output")}
                    value={formatTokens(summary?.outputTokens ?? 0)}
                  />
                  <TokenBreakdownItem
                    label={t("settings.usage.metric.cacheRead")}
                    value={formatTokens(summary?.cachedReadTokens ?? 0)}
                    accent
                  />
                  <TokenBreakdownItem
                    label={t("settings.usage.metric.thoughtCacheWrite")}
                    value={`${formatTokens(summary?.thoughtTokens ?? 0)} / ${formatTokens(summary?.cachedWriteTokens ?? 0)}`}
                  />
                  <TokenBreakdownItem
                    label={t("settings.usage.metric.avgTtft")}
                    value={formatTtft(summary?.avgTtftMs ?? null)}
                  />
                  <TokenBreakdownItem
                    label={t("settings.usage.metric.avgSpeed")}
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
            subtitle={t("settings.usage.heatmapSubtitle")}
          />

          {/* 第 4 段：底部多 Tab 明细表 */}
          <section aria-label={t("settings.usage.detailsAria")} className="flex flex-col gap-3">
            <Tabs
              value={detailTab}
              onValueChange={(value) =>
                setDetailTab(value as "logs" | "presets" | "models" | "pricing")
              }
            >
              <TabsList>
                <TabsTrigger value="logs">{t("settings.usage.tab.logs")}</TabsTrigger>
                <TabsTrigger value="presets">{t("settings.usage.tab.presets")}</TabsTrigger>
                <TabsTrigger value="models">{t("settings.usage.tab.models")}</TabsTrigger>
                <TabsTrigger value="pricing">{t("settings.usage.tab.pricing")}</TabsTrigger>
              </TabsList>

              <TabsContent value="logs" className="mt-3">
                <Card className="overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
                  <CardContent className="px-0 py-0">
                    {logs.length ? (
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="px-3 whitespace-nowrap">
                                {t("settings.usage.col.time")}
                              </TableHead>
                              <TableHead className="px-3 whitespace-nowrap">
                                {t("settings.usage.col.agent")}
                              </TableHead>
                              <TableHead className="px-3 whitespace-nowrap">
                                {t("settings.usage.col.model")}
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                {t("settings.usage.col.newInput")}
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                {t("settings.usage.col.output")}
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                {t("settings.usage.col.cacheHit")}
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                {t("settings.usage.col.thought")}
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                {t("settings.usage.col.cost")}
                              </TableHead>
                              <TableHead className="px-3 text-right whitespace-nowrap">
                                {t("settings.usage.col.speed")}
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
                      <EmptyDetail message={t("settings.usage.emptyLogs")} />
                    )}
                    {totalLogCount > 0 && (
                      <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
                        <span className="tabular-nums">
                          {t("settings.usage.pagination", {
                            total: formatLocaleNumber(totalLogCount, undefined, locale),
                            page: currentLogPage,
                            pages: totalLogPages,
                          })}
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
                            {t("settings.usage.prevPage")}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 px-2.5 text-xs"
                            disabled={currentLogPage >= totalLogPages || logsLoading || refreshing}
                            onClick={() => setLogPage((page) => Math.min(totalLogPages, page + 1))}
                          >
                            {t("settings.usage.nextPage")}
                            <ChevronRight aria-hidden="true" className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="presets" className="mt-3">
                <Card className="overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
                  <CardContent className="px-0 py-0">
                    {summary?.byPreset.length ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("settings.usage.col.agent")}</TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.requests")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.ioCache")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.cacheHitRate")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.estimatedCost")}
                            </TableHead>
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
                      <EmptyDetail message={t("settings.usage.emptyPresets")} />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="models" className="mt-3">
                <Card className="overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
                  <CardContent className="px-0 py-0">
                    {summary?.byModel.length ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("settings.usage.col.model")}</TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.requests")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.ioCache")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.ttftSpeed")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("settings.usage.col.estimatedCost")}
                            </TableHead>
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
                      <EmptyDetail message={t("settings.usage.emptyModels")} />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="pricing" className="mt-3">
                <Card className="overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
                  <CardContent className="px-0 py-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("settings.usage.col.modelFamily")}</TableHead>
                          <TableHead className="text-right">
                            {t("settings.usage.col.inputPerM")}
                          </TableHead>
                          <TableHead className="text-right">
                            {t("settings.usage.col.outputPerM")}
                          </TableHead>
                          <TableHead className="text-right">
                            {t("settings.usage.col.cacheReadPerM")}
                          </TableHead>
                          <TableHead className="text-right">
                            {t("settings.usage.col.cacheWritePerM")}
                          </TableHead>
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
    <Card className="rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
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
