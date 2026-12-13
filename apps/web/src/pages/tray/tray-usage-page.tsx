/**
 * macOS 菜单栏用量 Popover 页面（`/tray/usage`）。
 *
 * 采用高信息密度的单行紧凑排版，支持多源配额与余额（Antigravity + Codex + Grok Build + DeepSeek）并列展示：
 * - 每个已启用 Agent 独立展示图标、名称、订阅套餐与柔和配额卡片（名称 · 周期 / 短倒计时 / 迷你进度条 / 剩余百分比）；
 * - 余额型服务商（如 DeepSeek）采用单行紧凑布局展示图标、名称与账户余额；
 * - 底部左侧保留「用量详情」，右侧收起「截屏」和「立即刷新」两个轻量图标按钮。
 */
import type {
  ProviderQuotaSnapshot,
  QuotaBucket,
  QuotaProviderId,
  QuotaSnapshot,
} from "@sololab/desktop/api";
import { RefreshCw, Scissors } from "lucide-react";
import { type Ref, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AgentIcon } from "../../components/provider-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import {
  formatCurrencyAmount,
  formatRemainingPercent,
  formatResetCountdown,
  formatResetCountdownCompact,
  formatUsd,
  quotaGroupShortTitle,
  quotaGroupTitle,
  quotaWindowLabel,
  quotaWindowShortLabel,
  remainingTimeRatio,
} from "../../lib/usage-format.ts";

function QuotaRow({
  providerId,
  groupName,
  bucket,
  nowMs,
}: {
  providerId: QuotaProviderId;
  groupName: string;
  bucket: QuotaBucket;
  nowMs: number;
}) {
  const { t, locale } = useT();
  const remainingPct = formatRemainingPercent(bucket.remainingFraction);
  const timeRatio = remainingTimeRatio(
    bucket.window,
    bucket.resetTime,
    nowMs,
    bucket.windowDurationMins,
  );
  const burningFast =
    timeRatio !== null && bucket.remainingFraction + 0.08 < timeRatio && remainingPct < 60;

  const toneText =
    remainingPct <= 15 || burningFast
      ? "text-status-error"
      : remainingPct <= 35
        ? "text-status-warning"
        : "text-status-success";

  const toneBar =
    remainingPct <= 15 || burningFast
      ? "bg-status-error"
      : remainingPct <= 35
        ? "bg-status-warning"
        : "bg-status-success";

  const groupShort = quotaGroupShortTitle(groupName, locale, providerId);
  const windowShort = quotaWindowShortLabel(bucket.window, bucket.windowDurationMins);
  const compactCountdown = formatResetCountdownCompact(bucket.resetTime, nowMs, locale);
  const rowTooltip = `${quotaGroupTitle(groupName, locale, providerId)} · ${quotaWindowLabel(bucket.window, locale, bucket.windowDurationMins)} · ${t("tray.remaining", { pct: remainingPct })} · ${formatResetCountdown(bucket.resetTime, nowMs, locale)}`;

  return (
    <div title={rowTooltip} className="col-span-4 grid grid-cols-subgrid items-center">
      <span className="truncate text-xs text-foreground">
        {groupShort}
        <span className="mx-1 text-muted-foreground/70">·</span>
        {windowShort}
      </span>
      <span className="text-right font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
        {compactCountdown}
      </span>
      <div className="relative h-[5px] w-full overflow-hidden rounded-full bg-foreground/10">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${toneBar}`}
          style={{
            width: `${remainingPct}%`,
            // 低百分比时保留最小圆点宽度，方便一眼看到颜色状态。
            minWidth: remainingPct > 0 ? "5px" : undefined,
          }}
        />
        {timeRatio !== null && timeRatio > 0 && timeRatio < 1 && (
          <div
            aria-hidden="true"
            title={t("tray.timeTickTitle")}
            className="absolute top-0 h-full w-0.5 bg-foreground/70"
            style={{ left: `calc(${Math.round(timeRatio * 100)}% - 1px)` }}
          />
        )}
      </div>
      <span className={`text-right font-mono text-xs font-medium tabular-nums ${toneText}`}>
        {remainingPct}%
      </span>
    </div>
  );
}

export type TrayUsagePanelProps = {
  quota: QuotaSnapshot | null;
  nowMs: number;
  desktopEnabled: boolean;
  onOpenDetails: () => void;
  onScreenshot: () => void;
  onRefresh: () => void;
  containerRef?: Ref<HTMLDivElement>;
};

function normalizeProviders(quota: QuotaSnapshot | null): ProviderQuotaSnapshot[] {
  if (!quota) {
    return [
      {
        providerId: "agy",
        name: "Antigravity",
        groups: [],
        fetchedAt: 0,
        syncing: true,
      },
    ];
  }
  if (quota.providers && quota.providers.length > 0) {
    return quota.providers;
  }
  return [
    {
      providerId: "agy",
      name: "Antigravity",
      groups: quota.groups,
      planLabel: quota.planLabel,
      fetchedAt: quota.fetchedAt,
      syncing: quota.syncing,
      error: quota.error,
      unavailableReason: quota.unavailableReason,
    },
  ];
}

function BalanceProviderSection({
  provider,
  desktopEnabled,
  loadingInitial,
}: {
  provider: ProviderQuotaSnapshot;
  desktopEnabled: boolean;
  loadingInitial: boolean;
}) {
  const { t } = useT();
  const hasBalancePayload = provider.balances !== undefined;
  const allBalances = provider.balances ?? [];
  const positiveBalances = allBalances.filter((item) => item.totalBalance > 0);
  const displayBalances = positiveBalances.length > 0 ? positiveBalances : allBalances.slice(0, 1);
  const formattedBalance = displayBalances
    .map((item) => formatCurrencyAmount(item.totalBalance, item.currency))
    .join(" · ");
  const isDepleted =
    provider.balanceAvailable === false ||
    (hasBalancePayload && allBalances.every((item) => item.totalBalance <= 0));

  const tooltipParts = displayBalances.map((item) => {
    const total = formatCurrencyAmount(item.totalBalance, item.currency);
    if (item.toppedUpBalance !== undefined && item.grantedBalance !== undefined) {
      const breakdown = t("tray.balanceBreakdown", {
        toppedUp: formatCurrencyAmount(item.toppedUpBalance, item.currency),
        granted: formatCurrencyAmount(item.grantedBalance, item.currency),
      });
      return `${total} (${breakdown})`;
    }
    return total;
  });
  const rowTooltip =
    tooltipParts.length > 0
      ? `${provider.name} · ${t("tray.balance")} ${tooltipParts.join(" / ")}`
      : undefined;

  return (
    <section className="flex flex-col gap-1.5">
      <div title={rowTooltip} className="flex items-center justify-between gap-2 px-0.5 py-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <AgentIcon presetId={provider.providerId} className="size-4 shrink-0" />
          <h1 className="m-0 truncate text-[13px] font-semibold tracking-tight text-foreground">
            {provider.name}
          </h1>
        </div>
        {desktopEnabled && (
          <div className="flex shrink-0 items-baseline gap-1.5">
            {hasBalancePayload ? (
              <>
                <span className="text-xs text-muted-foreground">{t("tray.balance")}</span>
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    isDepleted ? "text-status-error" : "text-foreground"
                  }`}
                >
                  {formattedBalance || t("tray.balanceUnavailable")}
                </span>
              </>
            ) : loadingInitial || provider.syncing ? (
              <span className="text-[11px] text-muted-foreground">{t("tray.syncing")}</span>
            ) : null}
          </div>
        )}
      </div>

      {desktopEnabled && provider.error && (
        <p
          role={hasBalancePayload ? "status" : undefined}
          className={
            hasBalancePayload
              ? "m-0 rounded-lg border border-status-warning/35 bg-status-warning-subtle px-2.5 py-1.5 text-[11px] leading-snug text-status-warning"
              : "m-0 rounded-xl border border-status-error/35 bg-status-error-subtle px-3 py-2.5 text-xs leading-relaxed text-status-error"
          }
        >
          {hasBalancePayload
            ? t("tray.refreshFailedCached", { error: provider.error })
            : provider.error}
        </p>
      )}
    </section>
  );
}

function ProviderQuotaSection({
  provider,
  nowMs,
  desktopEnabled,
  loadingInitial,
}: {
  provider: ProviderQuotaSnapshot;
  nowMs: number;
  desktopEnabled: boolean;
  loadingInitial: boolean;
}) {
  const { t } = useT();
  const badge = provider.planLabel?.trim() || null;
  const rows = provider.groups.flatMap((group) =>
    group.buckets.map((bucket) => ({
      key: `${group.name}:${bucket.id}`,
      groupName: group.name,
      bucket,
    })),
  );
  const prepaidBalanceUsd =
    typeof provider.prepaidBalanceUsd === "number" &&
    Number.isFinite(provider.prepaidBalanceUsd) &&
    provider.prepaidBalanceUsd > 0
      ? provider.prepaidBalanceUsd
      : null;
  const hasContent = rows.length > 0 || prepaidBalanceUsd !== null;

  return (
    <section className="flex flex-col gap-2">
      <header className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <AgentIcon presetId={provider.providerId} className="size-4 shrink-0" />
          <div className="flex min-w-0 items-baseline gap-1.5">
            <h1 className="m-0 truncate text-[13px] font-semibold tracking-tight text-foreground">
              {provider.name}
            </h1>
            {badge && (
              <span className="shrink-0 text-xs font-normal text-muted-foreground">{badge}</span>
            )}
          </div>
        </div>
        {provider.syncing && !loadingInitial && (
          <span className="shrink-0 text-[11px] text-muted-foreground">{t("tray.syncing")}</span>
        )}
      </header>

      {!desktopEnabled ? (
        <p className="m-0 rounded-xl bg-surface-subtle px-3 py-4 text-center text-xs text-muted-foreground">
          {t("tray.desktopOnly")}
        </p>
      ) : provider.unavailableReason ? (
        <p className="m-0 rounded-xl bg-surface-subtle px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          {provider.unavailableReason}
        </p>
      ) : provider.error && !hasContent ? (
        <p className="m-0 rounded-xl border border-status-error/35 bg-status-error-subtle px-3 py-2.5 text-xs leading-relaxed text-status-error">
          {provider.error}
        </p>
      ) : !hasContent ? (
        <p className="m-0 rounded-xl bg-surface-subtle px-3 py-4 text-center text-xs text-muted-foreground">
          {loadingInitial || provider.syncing
            ? t("tray.loadingQuota")
            : t("tray.emptyProviderQuota", { name: provider.name })}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {provider.error && (
            <p
              role="status"
              className="m-0 rounded-lg border border-status-warning/35 bg-status-warning-subtle px-2.5 py-1.5 text-[11px] leading-snug text-status-warning"
            >
              {t("tray.refreshFailedCached", { error: provider.error })}
            </p>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_auto_3.75rem_2.25rem] items-center gap-x-2.5 gap-y-2 rounded-xl bg-surface-subtle px-3 py-2.5">
            {rows.map((row) => (
              <QuotaRow
                key={row.key}
                providerId={provider.providerId}
                groupName={row.groupName}
                bucket={row.bucket}
                nowMs={nowMs}
              />
            ))}
            {prepaidBalanceUsd !== null && (
              <div
                className={`col-span-4 flex items-center justify-between gap-2 ${
                  rows.length > 0 ? "mt-0.5 border-t border-border/50 pt-2" : ""
                }`}
              >
                <span className="text-xs text-muted-foreground">{t("tray.prepaidBalance")}</span>
                <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                  {formatUsd(prepaidBalanceUsd)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** 菜单栏用量 Popover 的纯展示层，方便在 Storybook 和单测中复现各种状态。 */
export function TrayUsagePanel({
  quota,
  nowMs,
  desktopEnabled,
  onOpenDetails,
  onScreenshot,
  onRefresh,
  containerRef,
}: TrayUsagePanelProps) {
  const { t } = useT();
  const loadingInitial = quota === null;
  const providers = normalizeProviders(quota);
  const syncing = quota ? quota.syncing || providers.some((p) => p.syncing) : false;

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="flex w-full flex-col gap-2.5 bg-popover px-3 pt-3 pb-2 text-popover-foreground outline-none select-none"
    >
      <div className="flex flex-col gap-3">
        {providers.map((provider) =>
          provider.providerId === "deepseek" ? (
            <BalanceProviderSection
              key={provider.providerId}
              provider={provider}
              desktopEnabled={desktopEnabled}
              loadingInitial={loadingInitial}
            />
          ) : (
            <ProviderQuotaSection
              key={provider.providerId}
              provider={provider}
              nowMs={nowMs}
              desktopEnabled={desktopEnabled}
              loadingInitial={loadingInitial}
            />
          ),
        )}
      </div>

      <footer className="flex items-center justify-between border-t border-border/60 pt-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!desktopEnabled}
          className="h-7 px-1.5 text-xs font-normal text-muted-foreground hover:text-foreground"
          onClick={onOpenDetails}
        >
          {t("tray.details")}
        </Button>
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={!desktopEnabled}
            aria-label={t("tray.screenshot")}
            title={t("tray.screenshot")}
            className="text-muted-foreground hover:text-foreground"
            onClick={onScreenshot}
          >
            <Scissors aria-hidden="true" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={syncing || !desktopEnabled}
            aria-label={t("tray.refresh")}
            title={t("tray.refresh")}
            className="text-muted-foreground hover:text-foreground"
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden="true" className={`size-3.5 ${syncing ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </footer>
    </div>
  );
}

export function TrayUsagePage() {
  const { t } = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadInitial = useCallback(async () => {
    if (!isDesktop) return;
    const q = await desktop()
      .usage.getQuota()
      .catch(() => null);
    if (q) {
      setQuota((prev) => (!prev || q.fetchedAt > prev.fetchedAt ? q : prev));
    }
  }, []);

  const handleRefresh = useCallback(() => {
    if (!isDesktop) return;
    void desktop()
      .usage.refreshQuota()
      .then((next) => {
        setQuota(next);
        setNowMs(Date.now());
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error && error.message ? error.message : t("tray.refreshFailed");
        setQuota((prev) =>
          prev
            ? { ...prev, syncing: false, error: message }
            : { groups: [], fetchedAt: 0, syncing: false, error: message },
        );
      });
  }, [t]);

  useEffect(() => {
    if (!isDesktop) return;
    const off = desktop().usage.onEvent((event) => {
      if (event.kind === "quotaUpdated") {
        setQuota(event.quota);
        if (!event.quota.syncing) setNowMs(Date.now());
      }
    });
    void loadInitial();
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    const clearButtonFocus = () => {
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== containerRef.current
      ) {
        document.activeElement.blur();
      }
      containerRef.current?.focus({ preventScroll: true });
    };
    const onFocus = () => {
      setNowMs(Date.now());
      clearButtonFocus();
      window.requestAnimationFrame(clearButtonFocus);
    };
    const onBlur = () => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      off();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [loadInitial]);

  useLayoutEffect(() => {
    if (!isDesktop) return;
    const el = containerRef.current;
    if (!el) return;
    const syncHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0)
        void desktop()
          .usage.resizeTray(height)
          .catch(() => {});
    };
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <TrayUsagePanel
      containerRef={containerRef}
      quota={quota}
      nowMs={nowMs}
      desktopEnabled={isDesktop}
      onOpenDetails={() => void desktop().usage.openDetails()}
      onScreenshot={() => void desktop().screenshot.start({ hideTray: true })}
      onRefresh={handleRefresh}
    />
  );
}
