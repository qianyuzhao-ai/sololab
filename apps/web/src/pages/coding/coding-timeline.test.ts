import { describe, expect, it } from "vitest";
import { isAgentMessageProgress, shouldShowAgentMessageFooter } from "./coding-timeline.tsx";

describe("CodingTimeline 阶段回复与复制栏显示判定", () => {
  it("运行中阶段回复后又出现新的执行过程时，判定为进度更新且不显示复制栏", () => {
    const isProgress = isAgentMessageProgress({
      isLatestMessage: true,
      hasFollowingActivity: true,
    });
    expect(isProgress).toBe(true);
    expect(
      shouldShowAgentMessageFooter({
        hasText: true,
        isProgress,
        isRunning: true,
      }),
    ).toBe(false);
  });

  it("运行中最新一条正文尚未结束时，不标进度更新但也暂不显示复制栏", () => {
    const isProgress = isAgentMessageProgress({
      isLatestMessage: true,
      hasFollowingActivity: false,
    });
    expect(isProgress).toBe(false);
    expect(
      shouldShowAgentMessageFooter({
        hasText: true,
        isProgress,
        isRunning: true,
      }),
    ).toBe(false);
  });

  it("已有更新回复的较早正文属于进度更新，不显示复制栏", () => {
    const isProgress = isAgentMessageProgress({
      isLatestMessage: false,
      hasFollowingActivity: false,
    });
    expect(isProgress).toBe(true);
    expect(
      shouldShowAgentMessageFooter({
        hasText: true,
        isProgress,
        isRunning: false,
      }),
    ).toBe(false);
  });

  it("整轮结束后的最终正文（含问卷前引导语）正常显示复制栏", () => {
    const isProgress = isAgentMessageProgress({
      isLatestMessage: true,
      hasFollowingActivity: false,
    });
    expect(isProgress).toBe(false);
    expect(
      shouldShowAgentMessageFooter({
        hasText: true,
        isProgress,
        isRunning: false,
      }),
    ).toBe(true);
    expect(
      shouldShowAgentMessageFooter({
        hasText: false,
        isProgress,
        isRunning: false,
      }),
    ).toBe(false);
  });
});
