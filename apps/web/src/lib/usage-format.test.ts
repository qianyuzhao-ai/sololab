import { describe, expect, it } from "vitest";
import {
  formatCurrencyAmount,
  formatRemainingPercent,
  formatResetCountdown,
  formatResetCountdownCompact,
  formatSpeed,
  formatTokens,
  formatTtft,
  formatUsd,
  quotaGroupShortTitle,
  quotaWindowLabel,
  quotaWindowShortLabel,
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

  it("格式化菜单栏紧凑标签与短倒计时", () => {
    const now = Date.parse("2026-12-04T08:00:00Z");
    expect(quotaGroupShortTitle("Gemini Models", "zh-CN")).toBe("Gemini");
    expect(quotaGroupShortTitle("Claude and GPT models", "zh-CN")).toBe("第三方");
    expect(quotaGroupShortTitle("Claude and GPT models", "en")).toBe("Third-party");
    expect(quotaGroupShortTitle("Codex", "zh-CN", "codex")).toBe("Codex");
    expect(quotaGroupShortTitle("GPT-6-Luna", "zh-CN", "codex")).toBe("GPT-6-Luna");
    expect(quotaGroupShortTitle("Grok", "zh-CN", "grok")).toBe("Grok");
    expect(quotaWindowShortLabel("5h")).toBe("5h");
    expect(quotaWindowShortLabel("weekly")).toBe("7d");
    expect(quotaWindowShortLabel("custom", 43200)).toBe("30d");
    expect(quotaWindowLabel("custom", "zh-CN", 43200)).toBe("30 天");
    expect(quotaWindowLabel("custom", "en", 43200)).toBe("30 Days");
    expect(
      remainingTimeRatio(
        "custom",
        new Date(now + 15 * 24 * 60 * 60 * 1000).toISOString(),
        now,
        43200,
      ),
    ).toBeCloseTo(0.5, 4);

    expect(formatResetCountdownCompact(null, now)).toBe("");
    expect(formatResetCountdownCompact("2026-12-04T07:58:00Z", now, "zh-CN")).toBe("待刷新");
    expect(formatResetCountdownCompact("2026-12-04T07:58:00Z", now, "en")).toBe("Stale");
    expect(formatResetCountdownCompact("2026-12-04T08:00:30Z", now)).toBe("<1m");
    expect(formatResetCountdownCompact("2026-12-04T08:57:00Z", now)).toBe("57m");
    expect(formatResetCountdownCompact("2026-12-04T17:08:00Z", now)).toBe("9h 8m");
    expect(formatResetCountdownCompact("2026-12-06T22:00:00Z", now)).toBe("2d 14h");
  });

  it("格式化 Token、金额、TTFT 与输出速度", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(12_400)).toBe("12.4K");
    expect(formatTokens(3_040_000)).toBe("3.04M");
    expect(formatTokens(2_850_000_000)).toBe("2.85B");

    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.0042)).toBe("$0.0042");
    expect(formatUsd(24.57)).toBe("$24.57");

    expect(formatCurrencyAmount(36.73, "CNY")).toBe("¥36.73");
    expect(formatCurrencyAmount(0, "CNY")).toBe("¥0.00");
    expect(formatCurrencyAmount(1234.5, "CNY")).toBe("¥1,234.50");
    expect(formatCurrencyAmount(-0.05, "CNY")).toBe("-¥0.05");
    expect(formatCurrencyAmount(12.5, "USD")).toBe("$12.50");
    expect(formatCurrencyAmount(9.99, "EUR")).toBe("€9.99");
    expect(formatCurrencyAmount(10, "JPY")).toBe("JPY 10.00");

    expect(formatTtft(null)).toBe("—");
    expect(formatTtft(650)).toBe("650 ms");
    expect(formatTtft(6600)).toBe("6.6 s");

    expect(formatSpeed(null)).toBe("—");
    expect(formatSpeed(42.34)).toBe("42.3 tok/s");
    expect(formatSpeed(267.4)).toBe("267 tok/s");
  });
});
