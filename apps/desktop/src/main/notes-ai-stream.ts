import {
  aiDocumentFormats,
  injectDocumentStateMessages,
  toolDefinitionsToToolSet,
} from "@blocknote/xl-ai/server";
import {
  convertToModelMessages,
  type LanguageModel,
  type LanguageModelUsage,
  streamText,
  validateUIMessages,
} from "ai";
import { z } from "zod";
import { mt } from "./i18n/index.ts";

const schema = z.object({
  messages: z.array(z.unknown()).min(1),
  toolDefinitions: z.record(
    z.string(),
    z.object({
      description: z.string().optional(),
      inputSchema: z.record(z.string(), z.unknown()),
      outputSchema: z.record(z.string(), z.unknown()),
    }),
  ),
});

/** 模型由主进程配置层提供，界面不能指定凭据或任意模型地址。 */
export async function streamNotesAI(
  model: LanguageModel,
  input: unknown,
  signal: AbortSignal,
  options: { maxOutputTokens?: number; onUsage?: (usage: LanguageModelUsage) => void } = {},
) {
  signal.throwIfAborted();
  const request = schema.parse(input);
  if (Object.keys(request.toolDefinitions).length === 0) {
    throw new Error(mt("notesAi.missingTools"));
  }
  const tools = toolDefinitionsToToolSet(request.toolDefinitions);
  const messages = await validateUIMessages({ messages: request.messages });
  const result = streamText({
    model,
    system: aiDocumentFormats.html.systemPrompt,
    messages: await convertToModelMessages(injectDocumentStateMessages(messages)),
    tools,
    toolChoice: "required",
    abortSignal: signal,
    maxRetries: 0,
    maxOutputTokens: options.maxOutputTokens ?? 4096,
    providerOptions: { deepseek: { thinking: { type: "disabled" } } },
    onFinish: ({ totalUsage }) => options.onUsage?.(totalUsage),
  });
  // Provider 错误可能带请求地址和正文，避免把原始错误直接回传界面或写日志。
  return result.toUIMessageStream({ onError: () => mt("notesAi.streamFailed") });
}
