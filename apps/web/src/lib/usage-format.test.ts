import { describe, expect, it } from "vitest";
import {
  formatRemainingPercent,
  formatResetCountdown,
  formatSpeed,
  formatTokens,
  formatTtft,
  formatUsd,
  remainingTimeRatio,
} from "./usage-format.ts";

describe("usage-format", () => {
  it("格式化剩余百分比并夹紧到 0~100", () => {
    expect(formatRemainingPercent(0.784)).toBe(78);
    expect(formatRemainingPercent(-0.1)).toBe(0);
    expect(formatRemainingPercent(1.2)).toBe(100);
  });

  it("格式化重置倒计时与剩余时间比例", () => {
    const now = Date.parse("2026-12-04T08:00:00Z");
    expect(formatResetCountdown(null, now)).toBe("本周期未使用");
    expect(formatResetCountdown("2026-12-04T07:58:00Z", now)).toBe("周期已重置，待刷新");
    expect(formatResetCountdown("2026-12-04T07:59:15Z", now)).toBe("即将重置");
    expect(formatResetCountdown("2026-12-04T08:00:30Z", now)).toBe("即将重置");
    expect(formatResetCountdown("2026-12-04T10:13:00Z", now, "zh-CN")).toBe(
      "重置倒计时 2小时 13分",
    );
    expect(formatResetCountdown("2026-12-07T10:00:00Z", now, "zh-CN")).toBe("重置倒计时 3天 2小时");
    expect(formatResetCountdown(null, now, "en")).toBe("Unused this cycle");
    expect(formatResetCountdown("2026-12-04T10:13:00Z", now, "en")).toBe("Resets in 2h 13m");
    expect(formatResetCountdown("2026-12-07T10:00:00Z", now, "en")).toBe("Resets in 3d 2h");

    expect(remainingTimeRatio("5h", "2026-12-04T10:30:00Z", now)).toBeCloseTo(0.5, 4);
    expect(remainingTimeRatio("5h", null, now)).toBeNull();
  });

  it("格式化 Token、金额、TTFT 与输出速度", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(12_400)).toBe("12.4K");
    expect(formatTokens(3_040_000)).toBe("3.04M");
    expect(formatTokens(2_850_000_000)).toBe("2.85B");

    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.0042)).toBe("$0.0042");
    expect(formatUsd(24.57)).toBe("$24.57");

    expect(formatTtft(null)).toBe("—");
    expect(formatTtft(650)).toBe("650 ms");
    expect(formatTtft(6600)).toBe("6.6 s");

    expect(formatSpeed(null)).toBe("—");
    expect(formatSpeed(42.34)).toBe("42.3 tok/s");
    expect(formatSpeed(267.4)).toBe("267 tok/s");
  });
});
