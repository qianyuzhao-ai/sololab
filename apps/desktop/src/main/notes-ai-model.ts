import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import type { NotesAISettingsInput } from "../shared/notes-ai.ts";

export function notesAIModel(
  config: NotesAISettingsInput & { apiKey: string },
  requestFetch: typeof fetch = fetch,
) {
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
  }
}
