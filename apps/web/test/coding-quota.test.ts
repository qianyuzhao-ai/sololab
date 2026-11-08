import type { v2 } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import {
  clampPercent,
  FIVE_HOURS,
  ONE_WEEK,
  quotaLevel,
  quotaWindow,
} from "../src/lib/coding/quota.ts";

const window = (minutes: number, usedPercent: number): v2.RateLimitWindow => ({
  usedPercent,
  windowDurationMins: minutes,
  resetsAt: null,
});

describe("订阅额度圆环", () => {
  it("按时长认出 5 小时和本周窗口，不管哪个是 primary", () => {
    const limits = {
      primary: window(ONE_WEEK, 42),
      secondary: window(FIVE_HOURS, 7),
    } as v2.RateLimitSnapshot;
    expect(quotaWindow(limits, ONE_WEEK)?.usedPercent).toBe(42);
    expect(quotaWindow(limits, FIVE_HOURS)?.usedPercent).toBe(7);
    expect(quotaWindow(undefined, ONE_WEEK)).toBeUndefined();
  });

  it("本周用到 80% 变橙，90% 变红", () => {
    expect(quotaLevel(undefined)).toBe("normal");
    expect(quotaLevel(79.9)).toBe("normal");
    expect(quotaLevel(80)).toBe("warning");
    expect(quotaLevel(89.9)).toBe("warning");
    expect(quotaLevel(90)).toBe("danger");
    expect(quotaLevel(120)).toBe("danger");
  });

  it("百分比限制在 0～100 并取整", () => {
    expect(clampPercent(-3)).toBe(0);
    expect(clampPercent(42.6)).toBe(43);
    expect(clampPercent(130)).toBe(100);
  });
});
