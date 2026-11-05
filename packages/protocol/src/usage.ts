import { z } from "zod";

const Count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const UsageMetrics = z.object({
  inputTokens: Count.nullable(),
  outputTokens: Count.nullable(),
  totalTokens: Count.nullable(),
  cacheReadTokens: Count.nullable(),
  cacheWriteTokens: Count.nullable(),
  reasoningTokens: Count.nullable(),
  /**
   * 厂商没返回用量（回复被停止、中途出错、DO 重启，或者中转站根本不给），
   * 缺的输入 / 输出 token 按发出去和已经收到的字数估算的。估算偏多不偏少，缓存按 0 算（按全价计费）。
   */
  estimated: z.boolean().optional(),
});
export type UsageMetrics = z.infer<typeof UsageMetrics>;
export const Currency = z.enum(["USD", "CNY"]);
export type Currency = z.infer<typeof Currency>;
const Rate = z.number().finite().min(0).max(100_000);
export const ModelPrice = z.object({
  model: z.string().trim().min(1).max(128),
  currency: Currency,
  input: Rate,
  output: Rate,
  cacheRead: Rate.nullable(),
  cacheWrite: Rate.nullable(),
  source: z.string(),
  checkedAt: z.string(),
  note: z.string(),
  longContext: z
    .object({
      above: Count,
      input: Rate,
      output: Rate,
      cacheRead: Rate.nullable(),
      cacheWrite: Rate.nullable(),
    })
    .optional(),
});
export type ModelPrice = z.infer<typeof ModelPrice>;
export const SaveModelPrice = ModelPrice.pick({
  model: true,
  currency: true,
  input: true,
  output: true,
  cacheRead: true,
  cacheWrite: true,
});
export type SaveModelPrice = z.infer<typeof SaveModelPrice>;
export const PriceListResponse = z.object({ prices: z.array(ModelPrice) });

export const BudgetLimit = z.object({
  tokens: Count.max(1_000_000_000).nullable(),
  amount: z.number().finite().min(0).max(1_000_000).nullable(),
  currency: Currency,
});
export type BudgetLimit = z.infer<typeof BudgetLimit>;
export const AgentBudget = z.object({ task: BudgetLimit, month: BudgetLimit });
export type AgentBudget = z.infer<typeof AgentBudget>;
export const BudgetUsage = z.object({
  tokens: Count,
  amounts: z.array(z.object({ currency: Currency, nanos: Count })),
  missingUsage: Count,
  unpriced: Count,
});
export type BudgetUsage = z.infer<typeof BudgetUsage>;
export const BudgetResponse = z.object({ budget: AgentBudget, month: BudgetUsage });
export type BudgetResponse = z.infer<typeof BudgetResponse>;

export const UsageQuery = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    agentId: z.string().min(1).max(128).optional(),
    providerId: z.string().min(1).max(128).optional(),
    model: z.string().min(1).max(128).optional(),
  })
  .refine((v) => v.from <= v.to && Date.parse(v.to) - Date.parse(v.from) <= 366 * 86_400_000, {
    message: "日期范围必须有序，且不超过一年",
  });
export type UsageQuery = z.infer<typeof UsageQuery>;
export const UsageRow = z.object({
  day: z.string(),
  agentId: z.string(),
  agentName: z.string(),
  providerId: z.string(),
  providerName: z.string(),
  model: z.string(),
  inputTokens: Count,
  outputTokens: Count,
  totalTokens: Count,
  cacheReadTokens: Count,
  cacheWriteTokens: Count,
  reasoningTokens: Count,
  calls: Count,
  missingUsage: Count,
  missingDetails: Count,
  /** 其中用量是估算的调用次数。 */
  estimated: Count,
  unpriced: Count,
  currency: Currency.nullable(),
  costNanos: Count,
});
export type UsageRow = z.infer<typeof UsageRow>;
export const UsageResponse = z.object({
  since: z.number().int(),
  rows: z.array(UsageRow),
  timeZone: z.literal("Asia/Shanghai"),
});
export type UsageResponse = z.infer<typeof UsageResponse>;

/** 服务端两个 DO 之间传递的计量记录，不包含提示词或密钥。 */
export interface UsageRecord {
  id: string;
  agentId: string;
  agentName: string;
  providerId: string;
  providerName: string;
  model: string;
  taskId: string | null;
  at: number;
  usage: UsageMetrics;
  price: ModelPrice | null;
}
