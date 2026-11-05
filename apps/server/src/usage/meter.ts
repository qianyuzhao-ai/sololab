import type { ChatError, ModelPrice, UsageRecord } from "@sololab/protocol";
import { usageMetrics } from "./metrics.ts";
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

export function createUsageMeter(input: MeterInput) {
  let current: { id: string; price: ModelPrice | null } | null = null;
  const failure = (error: unknown): ChatError => {
    console.error("用量上报失败，保留待重试记录", error);
    return { code: "internal", detail: "用量记录暂时无法同步，已停止后续调用；稍后重试" };
  };
  return {
    async beforeStep(step: number): Promise<ChatError | null> {
      try {
        await input.outbox.flush(input.report);
        const permit = await input.permit();
        if (!permit.allowed) return permit.error;
        current = { id: `${input.messageId}:${step}`, price: permit.price };
        input.outbox.begin({
          id: current.id,
          agentId: input.agentId,
          agentName: permit.agentName,
          providerId: input.providerId,
          providerName: permit.providerName,
          model: input.model,
          taskId: input.taskId,
          at: Date.now(),
          usage: usageMetrics(null),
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
        input.outbox.settle(id, usageMetrics(raw));
        current = null;
        await input.outbox.flush(input.report);
        return await input.check(price);
      } catch (e) {
        return failure(e);
      }
    },
    async finish(): Promise<ChatError | null> {
      try {
        if (current) {
          input.outbox.settle(current.id);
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
