/**
 * macOS 菜单栏用量 Popover 页面（`/tray/usage`）。
 *
 * 刻意保持精简：仅展示 Antigravity 订阅等级与 5 小时 / 本周剩余百分比、重置倒计时，
 * 并提供「用量详情」「截屏」「立即刷新」轻量操作。
 */
import type { QuotaBucket, QuotaSnapshot, UsageSettings } from "@sololab/desktop/api";
import { RefreshCw, Scissors, Settings2, Sparkles } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import {
  formatRemainingPercent,
  formatResetCountdown,
  quotaGroupTitle,
  quotaWindowLabel,
  remainingTimeRatio,
  tierLabel,
} from "../../lib/usage-format.ts";

function QuotaRow({ bucket, nowMs }: { bucket: QuotaBucket; nowMs: number }) {
  const remainingPct = formatRemainingPercent(bucket.remainingFraction);
  const timeRatio = remainingTimeRatio(bucket.window, bucket.resetTime, nowMs);
  const burningFast =
    timeRatio !== null && bucket.remainingFraction + 0.08 < timeRatio && remainingPct < 60;

  const toneText =
    remainingPct <= 15 || burningFast
      ? "text-red-600 dark:text-red-400"
      : remainingPct <= 35
        ? "text-amber-600 dark:text-amber-400"
        : "text-green-600 dark:text-green-400";

  const toneBar =
    remainingPct <= 15 || burningFast
      ? "bg-red-600 dark:bg-red-400"
      : remainingPct <= 35
        ? "bg-amber-600 dark:bg-amber-400"
        : "bg-green-600 dark:bg-green-400";

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-foreground">{quotaWindowLabel(bucket.window)}</span>
        <span className={`font-mono font-medium tabular-nums ${toneText}`}>
          剩余 {remainingPct}%
        </span>
      </div>
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-foreground/15">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${toneBar}`}
          style={{ width: `${remainingPct}%` }}
        />
        {timeRatio !== null && (
          <div
            aria-hidden="true"
            title="周期剩余时间刻度"
            className="absolute top-0 h-full w-0.5 bg-foreground/80"
            style={{ left: `calc(${Math.round(timeRatio * 100)}% - 1px)` }}
          />
        )}
      </div>
      <p className="m-0 text-[11px] text-muted-foreground">
        {formatResetCountdown(bucket.resetTime, nowMs)}
      </p>
    </div>
  );
}

export function TrayUsagePage() {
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
          error instanceof Error && error.message ? error.message : "刷新配额失败，请稍后重试";
        setQuota((prev) =>
          prev
            ? { ...prev, syncing: false, error: message }
            : { groups: [], fetchedAt: 0, syncing: false, error: message },
        );
      });
  }, []);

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

  const tier = tierLabel(quota?.tier ?? settings?.subscriptionTier);
  const loadingInitial = quota === null;
  const syncing = quota?.syncing ?? false;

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
    <div
      ref={containerRef}
      tabIndex={-1}
      className="flex w-full flex-col gap-3 bg-background/85 p-3.5 text-foreground outline-none select-none"
    >
      <div className="flex flex-col gap-3">
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles aria-hidden="true" className="size-3.5 text-primary" />
            <h1 className="m-0 text-sm font-semibold tracking-tight">Coding 用量</h1>
          </div>
          <div className="flex items-center gap-1.5">
            {syncing && <span className="text-[11px] text-muted-foreground">正在同步…</span>}
            {tier && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-medium">
                {tier}
              </Badge>
            )}
          </div>
        </header>

        {!isDesktop ? (
          <p className="m-0 py-6 text-center text-xs text-muted-foreground">
            请在 macOS 客户端中查看菜单栏配额。
          </p>
        ) : quota?.unavailableReason ? (
          <p className="m-0 rounded-md border border-border bg-muted/50 p-2.5 text-xs text-muted-foreground">
            {quota.unavailableReason}
          </p>
        ) : quota?.error && !quota.groups.length ? (
          <p className="m-0 rounded-md border border-border bg-muted/50 p-2.5 text-xs text-red-600 dark:text-red-400">
            {quota.error}
          </p>
        ) : !quota?.groups.length ? (
          <p className="m-0 py-4 text-center text-xs text-muted-foreground">
            {loadingInitial || syncing ? "正在获取配额信息…" : "暂无 Antigravity 配额数据"}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {quota.error && (
              <p
                role="status"
                className="m-0 rounded-md border border-border bg-muted/50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-600 dark:text-amber-400"
              >
                刷新失败，当前显示上次缓存：{quota.error}
              </p>
            )}
            {quota.groups.map((group) => (
              <section key={group.name} className="flex flex-col gap-2">
                <h2 className="m-0 text-[11px] font-medium text-muted-foreground">
                  {quotaGroupTitle(group.name)}
                </h2>
                <div className="flex flex-col gap-2">
                  {group.buckets.map((bucket) => (
                    <QuotaRow key={bucket.id} bucket={bucket} nowMs={nowMs} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <footer className="flex items-center justify-between border-t border-border pt-2.5">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => void desktop().usage.openDetails()}
          >
            <Settings2 aria-hidden="true" className="size-3.5" />
            用量详情
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!isDesktop}
            className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => void desktop().screenshot.start({ hideTray: true })}
          >
            <Scissors aria-hidden="true" className="size-3.5" />
            截屏
          </Button>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={syncing || !isDesktop}
          className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
          onClick={handleRefresh}
        >
          <RefreshCw aria-hidden="true" className={`size-3.5 ${syncing ? "animate-spin" : ""}`} />
          立即刷新
        </Button>
      </footer>
    </div>
  );
}
