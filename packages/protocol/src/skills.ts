import { z } from "zod";

export const SkillName = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const MAX_SKILL_BODY_BYTES = 64 * 1024;
export const MAX_SKILL_DOCUMENT_BYTES = MAX_SKILL_BODY_BYTES + 8 * 1024;
export const SaveSkillRequest = z.object({
  markdown: z.string().min(1).max(MAX_SKILL_DOCUMENT_BYTES),
});
export const ToggleSkillRequest = z.object({ enabled: z.boolean() });

export const SkillView = z.object({
  id: z.uuid(),
  name: SkillName,
  description: z.string(),
  enabled: z.boolean(),
  hasScripts: z.boolean(),
  agentCount: z.number().int().nonnegative(),
  updatedAt: z.number().int(),
});
export type SkillView = z.infer<typeof SkillView>;
export const SkillDetail = SkillView.extend({ markdown: z.string() });
export type SkillDetail = z.infer<typeof SkillDetail>;
export const SkillListResponse = z.object({ skills: z.array(SkillView) });
