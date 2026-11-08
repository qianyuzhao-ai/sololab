import type { v2 } from "@sololab/codex-protocol";

/**
 * 输入框旁的圆环显示 Codex 订阅额度的用量（2026-11-08 定，原来显示上下文占用）。
 * 圆环按「本周」用了多少画；颜色也看本周：80% 起橙色，90% 起红色，平时白色（foreground）。
 * account/rateLimits/read 返回 primary、secondary 两个窗口，靠 windowDurationMins 分辨哪个是 5 小时、哪个是一周。
 */
export const FIVE_HOURS = 5 * 60;
export const ONE_WEEK = 7 * 24 * 60;

export type QuotaLevel = "normal" | "warning" | "danger";

export function quotaWindow(
  limits: v2.RateLimitSnapshot | undefined,
  minutes: number,
): v2.RateLimitWindow | undefined {
  return [limits?.primary, limits?.secondary].find(
    (window): window is v2.RateLimitWindow => window?.windowDurationMins === minutes,
  );
}

export function quotaLevel(usedPercent: number | undefined): QuotaLevel {
  if (usedPercent === undefined) return "normal";
  if (usedPercent >= 90) return "danger";
  if (usedPercent >= 80) return "warning";
  return "normal";
}

/** 0～100 之间取整，圆环和文字都用这个。 */
export function clampPercent(value: number) {
  return Math.round(Math.min(100, Math.max(0, value)));
}
