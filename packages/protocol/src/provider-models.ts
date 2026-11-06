import { z } from "zod";

export const ProviderModelFields = z.object({
  name: z.string().trim().max(120).nullable().optional(),
  contextWindow: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  maxOutputTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  inputModalities: z.array(z.string().max(40)).max(20).nullable().optional(),
  outputModalities: z.array(z.string().max(40)).max(20).nullable().optional(),
  reasoningEfforts: z.array(z.string().max(40)).max(20).nullable().optional(),
  defaultEffort: z.string().max(40).nullable().optional(),
  toolCalling: z.boolean().nullable().optional(),
  reasoning: z.boolean().nullable().optional(),
  vision: z.boolean().nullable().optional(),
  jsonOutput: z.boolean().nullable().optional(),
});
export const SaveProviderModel = ProviderModelFields.extend({
  id: z.string().trim().min(1).max(128),
});
export type SaveProviderModel = z.infer<typeof SaveProviderModel>;
export const ProviderModel = SaveProviderModel.extend({
  source: z.enum(["provider", "manual", "official"]),
  sourceUrl: z.string().optional(),
  checkedAt: z.number().int().nonnegative(),
  overridden: z.boolean().optional(),
});
export type ProviderModel = z.infer<typeof ProviderModel>;

export const VerifyProviderModel = z.object({ model: z.string().min(1).max(128) });
export const ModelVerification = z.object({
  model: z.string(),
  checkedAt: z.number().int().nonnegative(),
  text: z.enum(["passed", "failed"]),
  error: z.string().optional(),
});
export type ModelVerification = z.infer<typeof ModelVerification>;
