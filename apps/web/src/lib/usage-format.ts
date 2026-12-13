/**
 * 用量与配额界面的纯格式化与计算函数（菜单栏 Popover 与设置用量页共用）。
 */
import type { AppLocale, QuotaProviderId, QuotaWindow } from "@sololab/desktop/api";
import { getLocale, tFor } from "./i18n/index.ts";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WINDOW_DURATION_MS: Partial<Record<QuotaWindow, number>> = {
  "5h": 5 * HOUR_MS,
  weekly: 7 * DAY_MS,
};

export function quotaGroupTitle(
  name: string,
  locale: AppLocale = getLocale(),
  providerId?: QuotaProviderId,
): string {
  if (providerId === "codex" || providerId === "grok") return name;
  const lower = name.toLowerCase();
  if (lower.includes("gemini")) return "Gemini";
  if (lower.includes("claude") || lower.includes("gpt") || lower.includes("3p")) {
    return tFor(locale, "usage.group.thirdParty");
  }
  return name;
}

/** 菜单栏紧凑行用的短分组名，避免单行排版被长标题挤占。 */
export function quotaGroupShortTitle(
  name: string,
  locale: AppLocale = getLocale(),
  providerId?: QuotaProviderId,
): string {
  if (providerId === "codex" || providerId === "grok") return name;
  const lower = name.toLowerCase();
  if (lower.includes("gemini")) return "Gemini";
  if (lower.includes("claude") || lower.includes("gpt") || lower.includes("3p")) {
    return tFor(locale, "usage.group.thirdPartyShort");
  }
  return name;
}

export function quotaWindowLabel(
  window: QuotaWindow,
  locale: AppLocale = getLocale(),
  windowDurationMins?: number,
): string {
  if (window === "5h" || windowDurationMins === 300) {
    return tFor(locale, "usage.window.5h");
  }
  if (window === "weekly" || windowDurationMins === 10080) {
    return tFor(locale, "usage.window.weekly");
  }
  if (
    typeof windowDurationMins === "number" &&
    Number.isFinite(windowDurationMins) &&
    windowDurationMins > 0
  ) {
    const mins = Math.round(windowDurationMins);
    if (mins >= 1440 && mins % 1440 === 0) {
      return tFor(locale, "usage.window.days", { days: mins / 1440 });
    }
    if (mins >= 60 && mins % 60 === 0) {
      return tFor(locale, "usage.window.hours", { hours: mins / 60 });
    }
    return tFor(locale, "usage.window.minutes", { minutes: mins });
  }
  return tFor(locale, "usage.window.weekly");
}

/** 菜单栏紧凑行用的短周期标记（如 5h / 7d / 30d）。 */
export function quotaWindowShortLabel(window: QuotaWindow, windowDurationMins?: number): string {
  if (
    typeof windowDurationMins === "number" &&
    Number.isFinite(windowDurationMins) &&
    windowDurationMins > 0
  ) {
    const mins = Math.round(windowDurationMins);
    if (mins >= 1440 && mins % 1440 === 0) return `${mins / 1440}d`;
    if (mins >= 60 && mins % 60 === 0) return `${mins / 60}h`;
    if (mins >= 1440) return `${Math.round(mins / 1440)}d`;
    if (mins >= 60) return `${Math.round(mins / 60)}h`;
    return `${mins}m`;
  }
  if (window === "5h") return "5h";
  if (window === "weekly") return "7d";
  return "—";
}

export function formatRemainingPercent(fraction: number): number {
  return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
}

/**
 * 计算当前周期内「剩余时间占比」（0~1），用来在剩余配额进度条上画时间刻度线。
 * 如果剩余配额比例明显低于剩余时间比例，说明消耗速度偏快。
 */
export function remainingTimeRatio(
  window: QuotaWindow,
  resetTime: string | null,
  nowMs: number,
  windowDurationMins?: number,
): number | null {
  if (!resetTime) return null;
  const resetMs = Date.parse(resetTime);
  if (!Number.isFinite(resetMs)) return null;
  const durationMs =
    typeof windowDurationMins === "number" &&
    Number.isFinite(windowDurationMins) &&
    windowDurationMins > 0
      ? windowDurationMins * MINUTE_MS
      : WINDOW_DURATION_MS[window];
  if (!durationMs) return null;
  const remainingMs = resetMs - nowMs;
  if (remainingMs <= 0) return 0;
  return Math.min(1, Math.max(0, remainingMs / durationMs));
}

export function formatResetCountdown(
  resetTime: string | null,
  nowMs: number,
  locale: AppLocale = getLocale(),
): string {
  if (!resetTime) return tFor(locale, "usage.reset.unused");
  const resetMs = Date.parse(resetTime);
  if (!Number.isFinite(resetMs)) return tFor(locale, "usage.reset.unused");
  const diffMs = resetMs - nowMs;
  // 超过重置时间 1 分钟仍未更新，说明界面显示的是跨周期前的旧缓存。
  if (diffMs < -60_000) return tFor(locale, "usage.reset.stale");
  if (diffMs <= 60_000) return tFor(locale, "usage.reset.soon");

  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0
      ? tFor(locale, "usage.reset.daysHours", { days, hours })
      : tFor(locale, "usage.reset.days", { days });
  }
  if (hours > 0) {
    return minutes > 0
      ? tFor(locale, "usage.reset.hoursMinutes", { hours, minutes })
      : tFor(locale, "usage.reset.hours", { hours });
  }
  return tFor(locale, "usage.reset.minutes", { minutes });
}

/**
 * 菜单栏紧凑单行用的短倒计时（如 `57m`、`9h 8m`、`2d 14h`）。
 * 本周期未使用时返回空串，让进度条右侧保持干净，完整说明放在悬停提示里。
 */
export function formatResetCountdownCompact(
  resetTime: string | null,
  nowMs: number,
  locale: AppLocale = getLocale(),
): string {
  if (!resetTime) return "";
  const resetMs = Date.parse(resetTime);
  if (!Number.isFinite(resetMs)) return "";
  const diffMs = resetMs - nowMs;
  if (diffMs < -60_000) return tFor(locale, "usage.reset.staleShort");
  if (diffMs <= 60_000) return "<1m";

  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

export function formatTokens(count: number): string {
  const value = Math.max(0, count);
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

export function formatUsd(amount: number): string {
  const value = Math.max(0, amount);
  if (value === 0) return "$0.00";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1000) return `$${value.toFixed(2)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 按币种格式化账户余额（支持 CNY / USD 等多币种与负余额）。 */
export function formatCurrencyAmount(amount: number, currency: string): string {
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  const formatted =
    abs === 0
      ? "0.00"
      : abs < 0.01
        ? abs.toFixed(4)
        : abs < 1000
          ? abs.toFixed(2)
          : abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const code = currency.trim().toUpperCase();
  if (code === "CNY" || code === "RMB") return `${sign}¥${formatted}`;
  if (code === "USD") return `${sign}$${formatted}`;
  if (code === "EUR") return `${sign}€${formatted}`;
  return code ? `${sign}${code} ${formatted}` : `${sign}${formatted}`;
}

export function formatTtft(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function formatSpeed(tokPerSec: number | null): string {
  if (tokPerSec === null || !Number.isFinite(tokPerSec)) return "—";
  if (tokPerSec >= 100) return `${Math.round(tokPerSec)} tok/s`;
  return `${tokPerSec.toFixed(1)} tok/s`;
}

export function formatElapsed(startedAt: number, nowMs: number): string {
  const secs = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}
