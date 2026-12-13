/**
 * 模型单价表与费用估算（单位：美元 / 百万 Token）。
 *
 * 用于将 ACP 会话返回的 Token 用量折算为参考费用与缓存节省金额。
 * 价格为参考口径，按模型名关键词由具体到通用依次匹配，未命中时使用默认兜底单价。
 */

import type { UsagePriceItem } from "../shared/usage.ts";
import { mt } from "./i18n/index.ts";

export type ModelPrice = {
  /** 非缓存输入单价（USD / 1M tokens）。 */
  inputPerM: number;
  /** 输出（含思考）单价（USD / 1M tokens）。 */
  outputPerM: number;
  /** 缓存读取单价（USD / 1M tokens）。 */
  cachedReadPerM: number;
  /** 缓存写入单价（USD / 1M tokens）。 */
  cachedWritePerM: number;
};

type PriceRule = {
  label: string;
  match: RegExp;
  price: ModelPrice;
};

/** 常见模型参考单价表（USD / 1M tokens）。 */
const PRICE_RULES: readonly PriceRule[] = [
  // DeepSeek 系列（需放在通用 pro / flash 规则之前，避免被 deepseek-v4-pro / deepseek-flash 误匹配）
  {
    label: "DeepSeek Flash",
    match: /deepseek.*flash/i,
    price: { inputPerM: 0.3, outputPerM: 1.2, cachedReadPerM: 0.006, cachedWritePerM: 0.3 },
  },
  {
    label: "DeepSeek",
    match: /deepseek/i,
    price: { inputPerM: 1.32, outputPerM: 3.96, cachedReadPerM: 0.044, cachedWritePerM: 1.32 },
  },
  // Gemini 4 / Antigravity 系列
  {
    label: "Gemini 4 Neon / Pro",
    match: /neon|pro/i,
    price: { inputPerM: 2.0, outputPerM: 12.0, cachedReadPerM: 0.2, cachedWritePerM: 2.0 },
  },
  {
    label: "Gemini 4 Carbon / Flash Lite",
    match: /carbon|flash-lite/i,
    price: { inputPerM: 0.15, outputPerM: 0.6, cachedReadPerM: 0.015, cachedWritePerM: 0.15 },
  },
  {
    label: "Gemini 4 Hydrogen / Argon / Flash",
    match: /hydrogen|argon|flash/i,
    price: { inputPerM: 0.5, outputPerM: 3.0, cachedReadPerM: 0.05, cachedWritePerM: 0.5 },
  },
  // Claude 系列
  {
    label: "Claude Opus",
    match: /opus/i,
    price: { inputPerM: 15.0, outputPerM: 75.0, cachedReadPerM: 1.5, cachedWritePerM: 18.75 },
  },
  {
    label: "Claude Sonnet",
    match: /sonnet/i,
    price: { inputPerM: 3.0, outputPerM: 15.0, cachedReadPerM: 0.3, cachedWritePerM: 3.75 },
  },
  {
    label: "Claude Haiku",
    match: /haiku/i,
    price: { inputPerM: 0.8, outputPerM: 4.0, cachedReadPerM: 0.08, cachedWritePerM: 1.0 },
  },
  // xAI Grok 系列（与 grok agent stdio 返回的 costUsdTicks 口径一致）
  {
    label: "xAI Grok Fast",
    match: /grok.*fast/i,
    price: { inputPerM: 4.0, outputPerM: 12.0, cachedReadPerM: 1.0, cachedWritePerM: 4.0 },
  },
  {
    label: "xAI Grok",
    match: /grok/i,
    price: { inputPerM: 2.0, outputPerM: 6.0, cachedReadPerM: 0.5, cachedWritePerM: 2.0 },
  },
  // OpenAI GPT / Codex / o 系列
  {
    label: "OpenAI GPT-6 / GPT-5 / Codex / o3 / o4",
    match: /gpt-6|gpt-5|gpt-4\.1|codex|o3|o4/i,
    price: { inputPerM: 2.5, outputPerM: 10.0, cachedReadPerM: 0.25, cachedWritePerM: 2.5 },
  },
  {
    label: "OpenAI Mini / Nano",
    match: /mini|nano/i,
    price: { inputPerM: 0.4, outputPerM: 1.6, cachedReadPerM: 0.04, cachedWritePerM: 0.4 },
  },
];

const FALLBACK_PRICE: ModelPrice = {
  inputPerM: 1.5,
  outputPerM: 6.0,
  cachedReadPerM: 0.15,
  cachedWritePerM: 1.5,
};

/** 列出用于界面展示的参考模型单价表（USD / 1M tokens）。 */
export function listModelPrices(): UsagePriceItem[] {
  return [
    ...PRICE_RULES.map((rule) => ({
      label: rule.label,
      pattern: rule.match.source,
      ...rule.price,
    })),
    {
      label: mt("usage.pricing.fallback"),
      pattern: "*",
      ...FALLBACK_PRICE,
    },
  ];
}

export function resolveModelPrice(modelId: string): ModelPrice {
  const normalized = modelId.trim();
  if (!normalized) return FALLBACK_PRICE;
  for (const rule of PRICE_RULES) {
    if (rule.match.test(normalized)) return rule.price;
  }
  return FALLBACK_PRICE;
}

export type TurnTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens?: number;
  cachedWriteTokens?: number;
  thoughtTokens?: number;
};

export type TurnCostEstimate = {
  costUsd: number;
  savedByCacheUsd: number;
};

const ONE_MILLION = 1_000_000;

/**
 * 估算单轮调用的参考费用与缓存节省金额。
 *
 * ACP `PromptResponse.usage` 中 `inputTokens` 通常表示新增非缓存输入；
 * 若遇到 `cachedReadTokens` 已包含在 `inputTokens` 中的情况（极端值），保持非负计费。
 */
export function estimateTurnCost(modelId: string, usage: TurnTokenUsage): TurnCostEstimate {
  const price = resolveModelPrice(modelId);
  const input = Math.max(0, usage.inputTokens);
  const output = Math.max(0, usage.outputTokens);
  const thought = Math.max(0, usage.thoughtTokens ?? 0);
  const cachedRead = Math.max(0, usage.cachedReadTokens ?? 0);
  const cachedWrite = Math.max(0, usage.cachedWriteTokens ?? 0);

  const costUsd =
    (input * price.inputPerM +
      (output + thought) * price.outputPerM +
      cachedRead * price.cachedReadPerM +
      cachedWrite * price.cachedWritePerM) /
    ONE_MILLION;

  const savedByCacheUsd =
    cachedRead > 0 && price.inputPerM > price.cachedReadPerM
      ? (cachedRead * (price.inputPerM - price.cachedReadPerM)) / ONE_MILLION
      : 0;

  return { costUsd, savedByCacheUsd };
}
