import { describe, expect, it } from "vitest";
import {
  computeRemainingSplashMs,
  isCodingWorkspaceInitialLoadReady,
  LAUNCH_SPLASH_TIMING,
  launchSplashStageLabel,
  shouldShowInitialLaunchSplash,
} from "./launch-splash.ts";

describe("launch-splash", () => {
  it("只在桌面端打开 Coding 首页时启用冷启动动画", () => {
    expect(shouldShowInitialLaunchSplash({ isDesktop: true, pathname: "/" })).toBe(true);
    expect(shouldShowInitialLaunchSplash({ isDesktop: true, pathname: "/coding" })).toBe(true);
    expect(shouldShowInitialLaunchSplash({ isDesktop: true, pathname: "/notes" })).toBe(false);
    expect(shouldShowInitialLaunchSplash({ isDesktop: true, pathname: "/canvas" })).toBe(false);
    expect(shouldShowInitialLaunchSplash({ isDesktop: true, pathname: "/settings/general" })).toBe(
      false,
    );
    expect(shouldShowInitialLaunchSplash({ isDesktop: false, pathname: "/" })).toBe(false);
  });

  it("按阶段和语言返回对应提示文案", () => {
    expect(launchSplashStageLabel("connecting", "zh-CN")).toBe("正在启动工作台…");
    expect(launchSplashStageLabel("loadingSessions", "zh-CN")).toBe("正在读取本地对话…");
    expect(launchSplashStageLabel("connecting", "en")).toBe("Starting workspace…");
    expect(launchSplashStageLabel("loadingSessions", "en")).toBe("Loading local sessions…");
  });

  it("正常就绪时补齐最短展示时长，立即退场时不额外等待", () => {
    expect(
      computeRemainingSplashMs({
        startedAtMs: 1000,
        nowMs: 1120,
        minVisibleMs: 520,
      }),
    ).toBe(400);

    expect(
      computeRemainingSplashMs({
        startedAtMs: 1000,
        nowMs: 1800,
        minVisibleMs: 520,
      }),
    ).toBe(0);

    expect(
      computeRemainingSplashMs({
        startedAtMs: 1000,
        nowMs: 1050,
        immediate: true,
        minVisibleMs: LAUNCH_SPLASH_TIMING.minVisibleMs,
      }),
    ).toBe(0);
  });

  it("等本机项目、会话列表与上次会话恢复全部完成后才判定就绪", () => {
    expect(
      isCodingWorkspaceInitialLoadReady({
        projectsPending: true,
        canListSessions: true,
        sessionsPending: false,
        restoring: false,
      }),
    ).toBe(false);

    expect(
      isCodingWorkspaceInitialLoadReady({
        projectsPending: false,
        canListSessions: true,
        sessionsPending: true,
        restoring: false,
      }),
    ).toBe(false);

    expect(
      isCodingWorkspaceInitialLoadReady({
        projectsPending: false,
        canListSessions: true,
        sessionsPending: false,
        restoring: true,
      }),
    ).toBe(false);

    expect(
      isCodingWorkspaceInitialLoadReady({
        projectsPending: false,
        canListSessions: true,
        sessionsPending: false,
        restoring: false,
      }),
    ).toBe(true);

    // 不支持 session/list 的 Agent（TanStack Query enabled=false 时 isPending 恒为 true）不能被卡住。
    expect(
      isCodingWorkspaceInitialLoadReady({
        projectsPending: false,
        canListSessions: false,
        sessionsPending: true,
        restoring: false,
      }),
    ).toBe(true);
  });
});
