/**
 * 生成一条回复：调模型（可能多步调工具），一边收流一边拼片段、通知外面。
 *
 * 从 AgentDO 里抽出来，是为了不用 DO、不用真 Key 也能测（测试里用 AI SDK 的模拟模型）。
 * AgentDO 负责的是：推给客户端、定时落库、结束时写最终状态。
 */
import {
  applyDelta,
  applyToolPart,
  type ChatError,
  type MessagePart,
  type ToolPart,
} from "@sololab/protocol";
import {
  hasToolCall,
  type LanguageModel,
  type ModelMessage,
  stepCountIs,
  streamText,
  type ToolSet,
} from "ai";
import { classifyError } from "./context.ts";

/** 一次回复最多几步（一步 = 调一次模型）。防止模型一直调工具停不下来。 */
export const MAX_STEPS = 8;
/** 工作 agent 做任务时，一轮最多几步。 */
export const TASK_MAX_STEPS = 12;

export interface RunReplyInput {
  model: LanguageModel;
  system?: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  toolLabels?: Record<string, string>;
  /** 最多几步，默认 MAX_STEPS。 */
  maxSteps?: number;
  /** 调了这些工具，这一步结束后就停（比如工作 agent 的 complete_task）。 */
  stopAfterTools?: string[];
  abortSignal: AbortSignal;
  /** 片段变了：kind/text 是新的一段文字，或者 tool 是更新后的工具片段。parts 是变化后的全部片段。 */
  onDelta: (kind: "text" | "reasoning", text: string, parts: MessagePart[]) => void;
  onTool: (part: ToolPart, parts: MessagePart[]) => void;
  /** 测试里换成假的时钟。 */
  now?: () => number;
  /** prompt：这一步要发给模型的内容拼成的文字，只用来在厂商不给用量时估算。 */
  beforeStep?: (step: number, prompt: string) => Promise<ChatError | null>;
  /** 收到一段输出（正文、思考、工具参数）。 */
  onOutput?: (text: string) => void;
  afterStep?: (step: number, usage: unknown) => Promise<ChatError | null>;
}

export interface RunReplyResult {
  parts: MessagePart[];
  error: ChatError | null;
  usage: unknown;
  aborted: boolean;
}

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return typeof e === "string" ? e : "工具出错了";
}

export async function runReply(input: RunReplyInput): Promise<RunReplyResult> {
  const now = input.now ?? Date.now;
  let parts: MessagePart[] = [];
  /** 每个工具调用开始的时间，用来算耗时。 */
  const startedAt = new Map<string, number>();
  const elapsed = (id: string) => Math.max(0, now() - (startedAt.get(id) ?? now()));
  let error: ChatError | null = null;
  let usage: unknown;
  let guardError: ChatError | null = null;
  /** 工具的名字和说明（也会发给模型）。只用来估算输入 token。 */
  const toolSummary = Object.entries(input.tools ?? {}).map(([name, t]) => [name, t.description]);

  const delta = (kind: "text" | "reasoning", text: string) => {
    if (!text) return;
    input.onOutput?.(text);
    parts = applyDelta(parts, kind, text);
    input.onDelta(kind, text, parts);
  };
  const updateTool = (part: ToolPart) => {
    const labeled = { ...part, displayName: input.toolLabels?.[part.toolName] };
    parts = applyToolPart(parts, labeled);
    input.onTool(labeled, parts);
  };

  try {
    const result = streamText({
      model: input.model,
      system: input.system || undefined,
      messages: input.messages,
      tools: input.tools,
      prepareStep: async ({ stepNumber, instructions, messages }) => {
        const prompt = input.beforeStep
          ? JSON.stringify({ instructions, messages, tools: toolSummary })
          : "";
        guardError = (await input.beforeStep?.(stepNumber, prompt)) ?? null;
        if (guardError) throw new Error(guardError.detail);
      },
      onStepEnd: async ({ stepNumber, usage }) => {
        try {
          guardError = (await input.afterStep?.(stepNumber, usage)) ?? null;
        } catch (e) {
          console.error("结算模型用量失败", e);
          guardError = { code: "internal", detail: "用量结算失败，已停止后续调用" };
        }
      },
      stopWhen: [
        () => guardError !== null,
        stepCountIs(input.maxSteps ?? MAX_STEPS),
        ...(input.stopAfterTools ?? []).map((name) => hasToolCall(name)),
      ],
      abortSignal: input.abortSignal,
      maxRetries: 1,
    });
    for await (const part of result.fullStream) {
      switch (part.type) {
        case "text-delta":
          delta("text", part.text);
          break;
        case "reasoning-delta":
          delta("reasoning", part.text);
          break;
        case "tool-call":
          input.onOutput?.(JSON.stringify(part.input ?? null));
          startedAt.set(part.toolCallId, now());
          updateTool({
            type: "tool",
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            input: part.input,
            state: "running",
          });
          break;
        case "tool-result":
          updateTool({
            type: "tool",
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            input: part.input,
            state: "done",
            output: part.output,
            durationMs: elapsed(part.toolCallId),
          });
          break;
        case "tool-error":
          updateTool({
            type: "tool",
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            input: part.input,
            state: "error",
            error: errorText(part.error),
            durationMs: elapsed(part.toolCallId),
          });
          break;
        case "error":
          error = classifyError(part.error);
          break;
        case "finish":
          usage = part.totalUsage;
          break;
      }
    }
  } catch (e) {
    if (!input.abortSignal.aborted) error = classifyError(e);
  }

  // 被停止或出错时，还在跑的工具不会再有结果了，标成出错。
  for (const p of parts) {
    if (p.type === "tool" && p.state === "running") {
      updateTool({
        ...p,
        state: "error",
        error: input.abortSignal.aborted ? "已停止" : "没有完成",
      });
    }
  }

  return { parts, error: guardError ?? error, usage, aborted: input.abortSignal.aborted };
}
