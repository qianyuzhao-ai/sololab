/**
 * 用量与配额界面的纯格式化与计算函数（菜单栏 Popover 与设置用量页共用）。
 */
import type { QuotaWindow, SubscriptionTier } from "@sololab/desktop/api";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WINDOW_DURATION_MS: Record<QuotaWindow, number> = {
  "5h": 5 * HOUR_MS,
  weekly: 7 * DAY_MS,
};

export function tierLabel(tier: SubscriptionTier | undefined): string | null {
  if (tier === "ultra") return "Ultra";
  if (tier === "pro") return "Pro";
  if (tier === "free") return "Free";
  return null;
}

export function quotaGroupTitle(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("gemini")) return "Gemini";
  if (lower.includes("claude") || lower.includes("gpt") || lower.includes("3p")) {
    return "第三方模型";
  }
  return name;
}

export function quotaWindowLabel(window: QuotaWindow): string {
  return window === "5h" ? "5 小时" : "本周";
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
): number | null {
  if (!resetTime) return null;
  const resetMs = Date.parse(resetTime);
  if (!Number.isFinite(resetMs)) return null;
  const remainingMs = resetMs - nowMs;
  if (remainingMs <= 0) return 0;
  return Math.min(1, Math.max(0, remainingMs / WINDOW_DURATION_MS[window]));
}

export function formatResetCountdown(resetTime: string | null, nowMs: number): string {
  if (!resetTime) return "本周期未使用";
  const resetMs = Date.parse(resetTime);
  if (!Number.isFinite(resetMs)) return "本周期未使用";
  const diffMs = resetMs - nowMs;
  // 超过重置时间 1 分钟仍未更新，说明界面显示的是跨周期前的旧缓存。
  if (diffMs < -60_000) return "周期已重置，待刷新";
  if (diffMs <= 60_000) return "即将重置";

  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `重置倒计时 ${days}天 ${hours}小时` : `重置倒计时 ${days}天`;
  }
  if (hours > 0) {
    return minutes > 0 ? `重置倒计时 ${hours}小时 ${minutes}分` : `重置倒计时 ${hours}小时`;
  }
  return `重置倒计时 ${minutes}分`;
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
