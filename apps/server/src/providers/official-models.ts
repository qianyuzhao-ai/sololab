import type { ProviderModel } from "@sololab/protocol";

/** 官方文档基线，只补充已匹配的模型；不会把目录中的模型当成账号可用模型。 */
export function officialModel(id: string): ProviderModel | null {
  const flash = ["deepseek-flash", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"].includes(
    id,
  );
  if (!flash && id !== "deepseek-v4-pro") return null;
  return {
    id,
    name: flash ? "DeepSeek V4.1 Flash" : "DeepSeek V4 Pro",
    contextWindow: 1_048_576,
    maxOutputTokens: 393_216,
    inputModalities: flash ? ["text", "image"] : ["text"],
    outputModalities: ["text"],
    reasoningEfforts: ["low", "high", "max"],
    defaultEffort: "high",
    toolCalling: true,
    reasoning: true,
    vision: flash,
    jsonOutput: true,
    source: "official",
    sourceUrl: "https://api-docs.deepseek.com/api/list-models/",
    checkedAt: Date.parse("2026-11-05T00:00:00+08:00"),
  };
}
