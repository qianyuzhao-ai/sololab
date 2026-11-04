/**
 * 按 Provider 的类型建 AI SDK 的模型对象。Key 已经在 UserDO 里解密好，这里只用不存。
 */
import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { ProviderTarget } from "../providers/check.ts";

export function createLanguageModel(target: ProviderTarget, modelId: string): LanguageModel {
  switch (target.kind) {
    case "deepseek":
      return createDeepSeek({ apiKey: target.apiKey })(modelId);
    case "openai":
      return createOpenAI({ apiKey: target.apiKey })(modelId);
    case "anthropic":
      return createAnthropic({ apiKey: target.apiKey })(modelId);
    case "openai_compatible":
      // 中转站一般只实现了 Chat Completions，所以用 openai-compatible 而不是 openai 的 Responses。
      return createOpenAICompatible({
        name: "relay",
        apiKey: target.apiKey,
        baseURL: target.baseUrl ?? "",
      }).chatModel(modelId);
  }
}
