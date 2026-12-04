import type { UsageDailyPoint } from "@sololab/desktop/api";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UsageHeatmap } from "../src/components/usage-heatmap.tsx";

const NOW_MS = new Date(2026, 11, 4, 12, 0, 0).getTime();

const SAMPLE_DAILY: UsageDailyPoint[] = [
  {
    date: "2026-12-03",
    requests: 25,
    inputTokens: 120_000,
    outputTokens: 30_000,
    cachedReadTokens: 150_000,
    totalTokens: 300_000,
    estimatedCostUsd: 0.85,
  },
  {
    date: "2026-12-04",
    requests: 10,
    inputTokens: 300_000,
    outputTokens: 100_000,
    cachedReadTokens: 800_000,
    totalTokens: 1_200_000,
    estimatedCostUsd: 4.5,
  },
];

describe("UsageHeatmap component", () => {
  it("切换不同指标时分别渲染对应的标题汇总、色板类名与前置 aria-label", () => {
    const tokensHtml = renderToStaticMarkup(
      <UsageHeatmap
        daily={SAMPLE_DAILY}
        metric="totalTokens"
        onMetricChange={() => {}}
        nowMs={NOW_MS}
        weeks={36}
      />,
    );
    expect(tokensHtml).toContain("共 1.50M Tokens · 峰值 1.20M");
    expect(tokensHtml).toContain("bg-cyan-700");
    expect(tokensHtml).not.toContain("bg-emerald-");
    expect(tokensHtml).not.toContain("bg-amber-");
    expect(tokensHtml).toContain('aria-label="2026-12-04 周五，消耗 1.20M tokens，10 次请求，');
    expect(tokensHtml).toContain(">Tokens</button>");
    expect(tokensHtml).toContain(">请求</button>");
    expect(tokensHtml).toContain(">成本</button>");

    const requestsHtml = renderToStaticMarkup(
      <UsageHeatmap
        daily={SAMPLE_DAILY}
        metric="requests"
        onMetricChange={() => {}}
        nowMs={NOW_MS}
        weeks={36}
      />,
    );
    expect(requestsHtml).toContain("共 35 次 · 峰值 25 次");
    expect(requestsHtml).toContain("bg-emerald-700");
    expect(requestsHtml).not.toContain("bg-cyan-");
    expect(requestsHtml).not.toContain("bg-amber-");
    expect(requestsHtml).toContain('aria-label="2026-12-04 周五，10 次请求，消耗 1.20M tokens，');

    const costHtml = renderToStaticMarkup(
      <UsageHeatmap
        daily={SAMPLE_DAILY}
        metric="estimatedCostUsd"
        onMetricChange={() => {}}
        nowMs={NOW_MS}
        weeks={36}
      />,
    );
    expect(costHtml).toContain("共 $5.35 · 峰值 $4.50");
    expect(costHtml).toContain("bg-amber-700");
    expect(costHtml).not.toContain("bg-cyan-");
    expect(costHtml).not.toContain("bg-emerald-");
    expect(costHtml).toContain(
      'aria-label="2026-12-04 周五，成本 $4.50，消耗 1.20M tokens，10 次请求"',
    );
  });

  it("compact 变体保持青色样式且不渲染指标切换 Tabs", () => {
    const compactHtml = renderToStaticMarkup(
      <UsageHeatmap
        daily={SAMPLE_DAILY}
        metric="totalTokens"
        nowMs={NOW_MS}
        weeks={36}
        variant="compact"
      />,
    );
    expect(compactHtml).toContain("近期用量 · 最近 36 周");
    expect(compactHtml).toContain("bg-cyan-700");
    expect(compactHtml).not.toContain(">请求</button>");
    expect(compactHtml).not.toContain(">成本</button>");
    expect(compactHtml).not.toContain("共 1.50M Tokens");
  });
});
