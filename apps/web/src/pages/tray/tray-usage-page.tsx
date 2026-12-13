/**
 * macOS 菜单栏用量 Popover 页面（`/tray/usage`）。
 *
 * 采用高信息密度的单行紧凑排版：
 * - 顶部一行展示 Antigravity 图标、名称与订阅等级；
 * - 中间用单张柔和卡片收拢所有分组与周期（名称 · 周期 / 短倒计时 / 迷你进度条 / 剩余百分比，四列纵向对齐）；
 * - 底部左侧保留「用量详情」，右侧收起「截屏」和「立即刷新」两个轻量图标按钮。
 */
import type { QuotaBucket, QuotaSnapshot, UsageSettings } from "@sololab/desktop/api";
import { RefreshCw, Scissors } from "lucide-react";
import { type Ref, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AgentIcon } from "../../components/provider-icon.tsx";
import { Button } from "../../components/ui/button.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import {
  formatRemainingPercent,
  formatResetCountdown,
  formatResetCountdownCompact,
  quotaGroupShortTitle,
  quotaGroupTitle,
  quotaWindowLabel,
  quotaWindowShortLabel,
  remainingTimeRatio,
  tierLabel,
} from "../../lib/usage-format.ts";

function QuotaRow({
  groupName,
  bucket,
  nowMs,
}: {
  groupName: string;
  bucket: QuotaBucket;
  nowMs: number;
}) {
  const { t, locale } = useT();
  const remainingPct = formatRemainingPercent(bucket.remainingFraction);
  const timeRatio = remainingTimeRatio(bucket.window, bucket.resetTime, nowMs);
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

  const groupShort = quotaGroupShortTitle(groupName, locale);
  const windowShort = quotaWindowShortLabel(bucket.window);
  const compactCountdown = formatResetCountdownCompact(bucket.resetTime, nowMs, locale);
  const rowTooltip = `${quotaGroupTitle(groupName, locale)} · ${quotaWindowLabel(bucket.window, locale)} · ${t("tray.remaining", { pct: remainingPct })} · ${formatResetCountdown(bucket.resetTime, nowMs, locale)}`;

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
  settings: UsageSettings | null;
  nowMs: number;
  desktopEnabled: boolean;
  onOpenDetails: () => void;
  onScreenshot: () => void;
  onRefresh: () => void;
  containerRef?: Ref<HTMLDivElement>;
};

/** 菜单栏用量 Popover 的纯展示层，方便在 Storybook 和单测中复现各种状态。 */
export function TrayUsagePanel({
  quota,
  settings,
  nowMs,
  desktopEnabled,
  onOpenDetails,
  onScreenshot,
  onRefresh,
  containerRef,
}: TrayUsagePanelProps) {
  const { t } = useT();
  const tier = tierLabel(quota?.tier ?? settings?.subscriptionTier);
  const loadingInitial = quota === null;
  const syncing = quota?.syncing ?? false;
  const rows =
    quota?.groups.flatMap((group) =>
      group.buckets.map((bucket) => ({
        key: `${group.name}:${bucket.id}`,
        groupName: group.name,
        bucket,
      })),
    ) ?? [];

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="flex w-full flex-col gap-2.5 bg-popover px-3 pt-3 pb-2 text-popover-foreground outline-none select-none"
    >
      <div className="flex flex-col gap-2">
        <header className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <AgentIcon presetId="agy" className="size-4 shrink-0" />
            <div className="flex min-w-0 items-baseline gap-1.5">
              <h1 className="m-0 truncate text-[13px] font-semibold tracking-tight text-foreground">
                Antigravity
              </h1>
              {tier && (
                <span className="shrink-0 text-xs font-normal text-muted-foreground">{tier}</span>
              )}
            </div>
          </div>
          {syncing && (
            <span className="shrink-0 text-[11px] text-muted-foreground">{t("tray.syncing")}</span>
          )}
        </header>

        {!desktopEnabled ? (
          <p className="m-0 rounded-xl bg-surface-subtle px-3 py-4 text-center text-xs text-muted-foreground">
            {t("tray.desktopOnly")}
          </p>
        ) : quota?.unavailableReason ? (
          <p className="m-0 rounded-xl bg-surface-subtle px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            {quota.unavailableReason}
          </p>
        ) : quota?.error && !rows.length ? (
          <p className="m-0 rounded-xl border border-status-error/35 bg-status-error-subtle px-3 py-2.5 text-xs leading-relaxed text-status-error">
            {quota.error}
          </p>
        ) : !rows.length ? (
          <p className="m-0 rounded-xl bg-surface-subtle px-3 py-4 text-center text-xs text-muted-foreground">
            {loadingInitial || syncing ? t("tray.loadingQuota") : t("tray.emptyQuota")}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {quota?.error && (
              <p
                role="status"
                className="m-0 rounded-lg border border-status-warning/35 bg-status-warning-subtle px-2.5 py-1.5 text-[11px] leading-snug text-status-warning"
              >
                {t("tray.refreshFailedCached", { error: quota.error })}
              </p>
            )}
            <div className="grid grid-cols-[minmax(0,1fr)_auto_3.75rem_2.25rem] items-center gap-x-2.5 gap-y-2 rounded-xl bg-surface-subtle px-3 py-2.5">
              {rows.map((row) => (
                <QuotaRow
                  key={row.key}
                  groupName={row.groupName}
                  bucket={row.bucket}
                  nowMs={nowMs}
                />
              ))}
            </div>
          </div>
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
  const [settings, setSettings] = useState<UsageSettings | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadInitial = useCallback(async () => {
    if (!isDesktop) return;
    const [q, s] = await Promise.all([
      desktop()
        .usage.getQuota()
        .catch(() => null),
      desktop()
        .usage.settings()
        .catch(() => null),
    ]);
    if (q) {
      setQuota((prev) => (!prev || q.fetchedAt > prev.fetchedAt ? q : prev));
    }
    if (s) setSettings(s);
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
      } else if (event.kind === "settingsChanged") {
        setSettings(event.settings);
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
      settings={settings}
      nowMs={nowMs}
      desktopEnabled={isDesktop}
      onOpenDetails={() => void desktop().usage.openDetails()}
      onScreenshot={() => void desktop().screenshot.start({ hideTray: true })}
      onRefresh={handleRefresh}
    />
  );
}
