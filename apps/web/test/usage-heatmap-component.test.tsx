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
  it("默认模式展示青色 Token 热力图与完整格子说明，且不再渲染指标切换 Tab", () => {
    const html = renderToStaticMarkup(
      <UsageHeatmap daily={SAMPLE_DAILY} nowMs={NOW_MS} weeks={36} />,
    );
    expect(html).toContain("用量热力图");
    expect(html).toContain("最近 36 周");
    expect(html).toContain("bg-cyan-700");
    expect(html).toContain('aria-label="2026-12-04 周五，消耗 1.20M tokens，10 次请求，$4.50"');
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain(">请求</button>");
    expect(html).not.toContain(">成本</button>");
  });

  it("compact 变体展示近期用量标题与青色色阶且不含切换 Tab", () => {
    const compactHtml = renderToStaticMarkup(
      <UsageHeatmap daily={SAMPLE_DAILY} nowMs={NOW_MS} weeks={36} variant="compact" />,
    );
    expect(compactHtml).toContain("近期用量 · 最近 36 周");
    expect(compactHtml).toContain("bg-cyan-700");
    expect(compactHtml).not.toContain('role="tablist"');
    expect(compactHtml).not.toContain(">请求</button>");
    expect(compactHtml).not.toContain(">成本</button>");
  });
});
