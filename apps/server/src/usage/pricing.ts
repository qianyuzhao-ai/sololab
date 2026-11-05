import type { ModelPrice, ProviderKind, UsageMetrics } from "@sololab/protocol";

const checkedAt = "2026-11-05";
const sources = {
  deepseek: "https://api-docs.deepseek.com/quick_start/pricing/",
  openai: "https://developers.openai.com/api/docs/models/gpt-5.4",
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
};
const price = (
  model: string,
  source: string,
  input: number,
  output: number,
  cacheRead: number,
  cacheWrite: number | null,
  note: string,
): ModelPrice => ({
  model,
  currency: "USD",
  input,
  output,
  cacheRead,
  cacheWrite,
  source,
  checkedAt,
  note,
});

export function officialPrices(kind: ProviderKind): ModelPrice[] {
  switch (kind) {
    case "deepseek":
      return [
        ...["deepseek-flash", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"].map((model) =>
          price(
            model,
            sources.deepseek,
            0.3,
            1.2,
            0.006,
            null,
            "按峰时单价保守估算；低谷及节假日实际价格可能更低。",
          ),
        ),
        price(
          "deepseek-v4-pro",
          sources.deepseek,
          1.32,
          3.96,
          0.044,
          null,
          "按峰时单价保守估算；低谷及节假日实际价格可能更低。",
        ),
      ];
    case "openai":
      return ["gpt-5.4", "gpt-5.4-2026-03-05"].map((model) => ({
        ...price(
          model,
          sources.openai,
          2.5,
          15,
          0.25,
          null,
          "标准文本请求；超过 272K 输入使用长上下文单价。",
        ),
        longContext: { above: 272_000, input: 5, output: 22.5, cacheRead: 0.5, cacheWrite: null },
      }));
    case "anthropic":
      return [
        price(
          "claude-fable-5-1",
          sources.anthropic,
          10,
          50,
          0.25,
          12.5,
          "全球标准价，缓存写入按默认 5 分钟计。",
        ),
        price(
          "claude-opus-5-5",
          sources.anthropic,
          4,
          20,
          0.2,
          5,
          "全球标准价，缓存写入按默认 5 分钟计。",
        ),
        price(
          "claude-sonnet-5-5",
          sources.anthropic,
          2,
          10,
          0.1,
          2.5,
          "全球标准价，缓存写入按默认 5 分钟计。",
        ),
        price(
          "claude-sonnet-4-6",
          sources.anthropic,
          3,
          15,
          0.3,
          3.75,
          "全球标准价，缓存写入按默认 5 分钟计。",
        ),
        {
          ...price(
            "claude-haiku-5-5",
            sources.anthropic,
            0.1,
            0.5,
            0.01,
            0.125,
            "全球标准价，超过 100K 输入使用长上下文单价；缓存写入按默认 5 分钟计。",
          ),
          longContext: {
            above: 100_000,
            input: 0.5,
            output: 2.5,
            cacheRead: 0.05,
            cacheWrite: 0.625,
          },
        },
      ];
    case "openai_compatible":
      return [];
  }
}

/** 以十亿分之一货币单位存金额，避免累加小额调用时丢精度。 */
export function costNanos(usage: UsageMetrics, price: ModelPrice | null): number | null {
  if (!price || usage.inputTokens === null || usage.outputTokens === null) return null;
  const rates =
    price.longContext && usage.inputTokens > price.longContext.above ? price.longContext : price;
  const readRate = rates.cacheRead ?? rates.input;
  const writeRate = rates.cacheWrite ?? rates.input;
  // 没有单独的缓存价格时，所有输入同价；无需猜缓存明细也能算总额。
  const read = usage.cacheReadTokens ?? (readRate === rates.input ? 0 : null),
    write = usage.cacheWriteTokens ?? (writeRate === rates.input ? 0 : null);
  if (read === null || write === null || read + write > usage.inputTokens) return null;
  const total = Math.round(
    ((usage.inputTokens - read - write) * rates.input +
      read * readRate +
      write * writeRate +
      usage.outputTokens * rates.output) *
      1000,
  );
  return Number.isSafeInteger(total) ? total : null;
}
