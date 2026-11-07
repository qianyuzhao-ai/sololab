import { MemoryId, type MemoryView } from "@sololab/protocol";
import { tool } from "ai";
import { z } from "zod";

export interface MemoryToolContext {
  remember(content: string, tags: string[]): Promise<string>;
  recall(query: string, limit: number): Promise<MemoryView[]>;
  forget(id: string): Promise<number>;
}

export function memoryTools(ctx: MemoryToolContext) {
  return {
    remember: tool({
      description: "为当前 agent 记下一条用户明确要求记住的事实或偏好。不要保存密码、密钥等机密。",
      inputSchema: z.object({
        content: z.string().trim().min(1).max(500),
        tags: z.array(z.string().trim().min(1).max(24)).max(8).optional(),
      }),
      execute: async ({ content, tags }) => ({ id: await ctx.remember(content, tags ?? []) }),
    }),
    recall: tool({
      description: "查找当前 agent 以前记下的事实、偏好或决定。用简短的关键词或问题检索。",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(500),
        limit: z.number().int().min(1).max(10).optional(),
      }),
      execute: async ({ query, limit }) =>
        (await ctx.recall(query, limit ?? 5)).map(({ id, content, createdAt }) => ({
          id,
          content,
          createdAt,
        })),
    }),
    forget: tool({
      description: "用户明确要求忘掉一条记忆时删除它。先用 recall 找到对应的记忆 ID。",
      inputSchema: z.object({ memory_id: MemoryId }),
      execute: async ({ memory_id }) => ({ removed: (await ctx.forget(memory_id)) > 0 }),
    }),
  };
}
