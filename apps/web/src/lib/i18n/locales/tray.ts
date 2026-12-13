import type { AppLocale } from "@sololab/desktop/api";

export const trayZhCN = {
  "tray.title": "Coding 用量",
  "tray.syncing": "正在同步…",
  "tray.remaining": "剩余 {pct}%",
  "tray.balance": "余额",
  "tray.balanceUnavailable": "余额不足",
  "tray.balanceBreakdown": "充值 {toppedUp} · 赠金 {granted}",
  "tray.prepaidBalance": "预付余额",
  "tray.timeTickTitle": "周期剩余时间刻度",
  "tray.desktopOnly": "请在 macOS 客户端中查看菜单栏配额。",
  "tray.loadingQuota": "正在获取配额信息…",
  "tray.emptyQuota": "暂无配额数据",
  "tray.emptyProviderQuota": "暂无 {name} 配额数据",
  "tray.refreshFailedCached": "刷新失败，当前显示上次缓存：{error}",
  "tray.refreshFailed": "刷新配额失败，请稍后重试",
  "tray.details": "用量详情",
  "tray.screenshot": "截屏",
  "tray.refresh": "立即刷新",
} as const;

export type TrayMessageKey = keyof typeof trayZhCN;

export const trayEn = {
  "tray.title": "Coding Usage",
  "tray.syncing": "Syncing…",
  "tray.remaining": "{pct}% left",
  "tray.balance": "Balance",
  "tray.balanceUnavailable": "Unavailable",
  "tray.balanceBreakdown": "Topped up {toppedUp} · Granted {granted}",
  "tray.prepaidBalance": "Prepaid balance",
  "tray.timeTickTitle": "Remaining cycle time marker",
  "tray.desktopOnly": "Open the macOS app to view menu bar quota.",
  "tray.loadingQuota": "Loading quota…",
  "tray.emptyQuota": "No quota data yet",
  "tray.emptyProviderQuota": "No {name} quota data yet",
  "tray.refreshFailedCached": "Refresh failed (showing cached): {error}",
  "tray.refreshFailed": "Could not refresh quota. Please try again.",
  "tray.details": "Details",
  "tray.screenshot": "Capture",
  "tray.refresh": "Refresh",
} as const satisfies Record<TrayMessageKey, string>;

export const trayMessages: Record<AppLocale, Record<TrayMessageKey, string>> = {
  "zh-CN": trayZhCN,
  en: trayEn,
};
