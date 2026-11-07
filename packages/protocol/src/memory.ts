import { z } from "zod";

export const MemoryId = z.uuid();
export const MemoryListQuery = z.object({
  before: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
});
export const MemoryView = z.object({
  id: MemoryId,
  content: z.string(),
  tags: z.array(z.string()),
  sourceSession: z.string(),
  sourceSeq: z.number().int().positive(),
  createdAt: z.number().int().nonnegative(),
});
export type MemoryView = z.infer<typeof MemoryView>;

export const MemoryListResponse = z.object({
  memories: z.array(MemoryView),
  nextCursor: z.number().int().positive().nullable(),
});
export type MemoryListResponse = z.infer<typeof MemoryListResponse>;
