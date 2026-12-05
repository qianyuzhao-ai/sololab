import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel } from "ai";
import type { AIProviderId } from "../shared/ai.ts";
import type { NotesAISettingsInput } from "../shared/notes-ai.ts";

export function createAIMessageModel(
  config: {
    provider: AIProviderId;
    model: string;
    baseURL: string;
    apiKey: string;
  },
  requestFetch: typeof fetch = fetch,
): LanguageModel {
  const options = {
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    fetch: ((input, init) => requestFetch(input, { ...init, redirect: "error" })) as typeof fetch,
  };
  switch (config.provider) {
    case "deepseek":
      return createDeepSeek(options)(config.model);
    case "google":
      return createGoogleGenerativeAI(options)(config.model);
    case "xai":
      return createXai(options)(config.model);
    case "openai":
      return createOpenAI(options)(config.model);
    case "dashscope":
    case "custom":
      // @ai-sdk/openai v3 默认走 /responses，阿里云百炼与通用兼容服务需显式走 /chat/completions。
      return createOpenAI(options).chat(config.model);
  }
}

export function notesAIModel(
  config: NotesAISettingsInput & { apiKey: string },
  requestFetch: typeof fetch = fetch,
) {
  return createAIMessageModel(config, requestFetch);
}
