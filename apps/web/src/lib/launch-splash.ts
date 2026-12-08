/**
 * App 冷启动时的过渡启动屏状态与时机控制。
 *
 * 为什么做成独立的纯逻辑模块：
 * - 启动屏只在「桌面端首次进入 Coding 首页」时出现一次，等本机项目与本地对话都读完再平滑淡出；
 * - 读取太快时补齐很短的最小展示时长，避免画面闪一下就消失；
 * - 遇到未装 CLI、未登录、连接报错、用户切去笔记/设置，或者超时兜底时必须立刻让路，绝不能把人卡在动画里。
 */

import type { AppLocale } from "@sololab/desktop/api";
import { getLocale, tFor } from "./i18n/index.ts";

export type LaunchSplashStage = "connecting" | "loadingSessions";

export type LaunchSplashPhase = "visible" | "exiting" | "done";

export const LAUNCH_SPLASH_TIMING = {
  /** 正常加载完成时的最短停留时间，防止瞬间闪屏。 */
  minVisibleMs: 520,
  /** 淡出过渡时长，与 styles.css 里的离场动画保持一致。 */
  exitDurationMs: 320,
  /** 超过这个时长还没读完，就渐显「先进入页面」按钮给用户逃生口。 */
  skipHintDelayMs: 4500,
  /** 兜底上限：即使 ACP 进程卡死，到点也会自动淡出进入工作台。 */
  maxWaitMs: 10000,
} as const;

/** 判断当前启动上下文是否需要展示冷启动过渡动画。 */
export function shouldShowInitialLaunchSplash({
  isDesktop,
  pathname,
}: {
  isDesktop: boolean;
  pathname: string;
}): boolean {
  if (!isDesktop) return false;
  return pathname === "/" || pathname === "/coding";
}

/** 根据当前阶段返回启动屏底部提示文案。 */
export function launchSplashStageLabel(
  stage: LaunchSplashStage,
  locale: AppLocale = getLocale(),
): string {
  return tFor(
    locale,
    stage === "connecting" ? "splash.stage.connecting" : "splash.stage.loadingSessions",
  );
}

/**
 * 计算还需等多久才能开始淡出：
 * - immediate 为 true（出错、需要登录、手动跳过或路由切走）时返回 0，立刻让路；
 * - 正常就绪时补齐到 minVisibleMs，已超过则返回 0。
 */
export function computeRemainingSplashMs({
  startedAtMs,
  nowMs,
  immediate = false,
  minVisibleMs = LAUNCH_SPLASH_TIMING.minVisibleMs,
}: {
  startedAtMs: number;
  nowMs: number;
  immediate?: boolean;
  minVisibleMs?: number;
}): number {
  if (immediate) return 0;
  const elapsed = Math.max(0, nowMs - startedAtMs);
  return Math.max(0, minVisibleMs - elapsed);
}

/** 判断 Coding 工作台的首次本地数据是否已经就绪。 */
export function isCodingWorkspaceInitialLoadReady({
  projectsPending,
  canListSessions,
  sessionsPending,
  restoring,
}: {
  projectsPending: boolean;
  canListSessions: boolean;
  sessionsPending: boolean;
  restoring: boolean;
}): boolean {
  if (projectsPending) return false;
  if (canListSessions && sessionsPending) return false;
  if (restoring) return false;
  return true;
}
