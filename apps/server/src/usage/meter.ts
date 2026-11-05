import type { ChatError, ModelPrice, UsageRecord } from "@sololab/protocol";
import { estimateTokens, fillEstimate, usageMetrics } from "./metrics.ts";
import type { UsageOutbox } from "./outbox.ts";

export type UsagePermit =
  | { allowed: true; agentName: string; providerName: string; price: ModelPrice | null }
  | { allowed: false; error: ChatError };
export interface MeterInput {
  agentId: string;
  providerId: string;
  model: string;
  taskId: string | null;
  messageId: string;
  outbox: UsageOutbox;
  permit: () => Promise<UsagePermit>;
  report: (record: UsageRecord) => Promise<unknown>;
  check: (price: ModelPrice | null) => Promise<ChatError | null>;
}

/**
 * 每一步模型调用的记账：调用前检查预算并留一条待上报记录，调用后结算。
 *
 * 厂商没返回用量时（回复被停止、中途出错、DO 重启、中转站不给），按字数估算补上，标成 estimated。
 * 为什么不记成「未知」：启用了预算时，一条未知记录会让后面整个月的调用都过不了预算检查，
 * 而它永远不会被补全。估算偏多不偏少，预算照样有约束。
 */
export function createUsageMeter(input: MeterInput) {
  let current: {
    id: string;
    price: ModelPrice | null;
    /** 这一步发给模型的内容估算出的输入 token。 */
    inputEstimate: number;
    /** 这一步已经收到的输出（正文、思考、工具参数）的字数，按 UTF-8 字节算。 */
    outputText: string[];
  } | null = null;
  const estimate = () => ({
    inputTokens: current?.inputEstimate ?? 0,
    outputTokens: estimateTokens(current?.outputText.join("") ?? ""),
  });
  const failure = (error: unknown): ChatError => {
    console.error("用量上报失败，保留待重试记录", error);
    return { code: "internal", detail: "用量记录暂时无法同步，已停止后续调用；稍后重试" };
  };
  return {
    /** prompt 是这一步要发给模型的全部内容（系统提示词、消息、工具说明）拼成的文字，只用来估算。 */
    async beforeStep(step: number, prompt = ""): Promise<ChatError | null> {
      try {
        await input.outbox.flush(input.report);
        const permit = await input.permit();
        if (!permit.allowed) return permit.error;
        current = {
          id: `${input.messageId}:${step}`,
          price: permit.price,
          inputEstimate: estimateTokens(prompt),
          outputText: [],
        };
        input.outbox.begin({
          id: current.id,
          agentId: input.agentId,
          agentName: permit.agentName,
          providerId: input.providerId,
          providerName: permit.providerName,
          model: input.model,
          taskId: input.taskId,
          at: Date.now(),
          // 先存一份只有输入估算的用量：DO 中途重启时，恢复出来的就是这一份（输出没法知道，按 0）。
          usage: fillEstimate(usageMetrics(null), estimate()),
          price: permit.price,
        });
        return null;
      } catch (e) {
        return failure(e);
      }
    },
    async afterStep(_step: number, raw: unknown): Promise<ChatError | null> {
      if (!current) return { code: "internal", detail: "缺少本次调用的计量记录" };
      const { id, price } = current;
      try {
        input.outbox.settle(id, fillEstimate(usageMetrics(raw), estimate()));
        current = null;
        await input.outbox.flush(input.report);
        return await input.check(price);
      } catch (e) {
        return failure(e);
      }
    },
    /** 收到一段输出（正文、思考、工具调用参数）。只用来在厂商不给用量时估算。 */
    observeOutput(text: string): void {
      current?.outputText.push(text);
    },
    async finish(): Promise<ChatError | null> {
      try {
        // 这一步开始了但没等到结束（停止、出错）：按已经发出去和收到的字数估算。
        if (current) {
          input.outbox.settle(current.id, fillEstimate(usageMetrics(null), estimate()));
          current = null;
        }
        await input.outbox.flush(input.report);
        return null;
      } catch (e) {
        return failure(e);
      }
    },
  };
}
