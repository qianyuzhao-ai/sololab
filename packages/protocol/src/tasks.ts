import { z } from "zod";

/**
 * 委派任务（Task）：主 agent 交给工作 agent 的一件事。数据在 UserDO 里，是唯一的事实来源。
 * 状态机见架构文档第 5 节：pending → running ⇄ needs_input → done / failed / cancelled。
 */

export const TaskStatus = z.enum([
  /** 刚建好，工作 agent 还没开工 */
  "pending",
  /** 工作 agent 正在做 */
  "running",
  /** 工作 agent 反问了，等主 agent（或用户）回答 */
  "needs_input",
  "done",
  "failed",
  "cancelled",
]);
export type TaskStatus = z.infer<typeof TaskStatus>;

/** 还没结束的状态。 */
export const ACTIVE_TASK_STATUSES: readonly TaskStatus[] = ["pending", "running", "needs_input"];

export const TaskView = z.object({
  id: z.string(),
  /** 发起的主 agent */
  fromAgentId: z.string(),
  /** 执行的工作 agent */
  toAgentId: z.string(),
  /** 要做什么 */
  brief: z.string(),
  /** 期望交回什么 */
  expectedOutput: z.string(),
  status: TaskStatus,
  /** 完成时的结果 */
  result: z.string().nullable(),
  /** 等待回答时，工作 agent 问的问题 */
  question: z.string().nullable(),
  /** 失败的原因 */
  error: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type TaskView = z.infer<typeof TaskView>;

/** 主 agent 收到的任务通知是哪种。 */
export const TaskEventKind = z.enum(["done", "failed", "needs_input"]);
export type TaskEventKind = z.infer<typeof TaskEventKind>;

/**
 * 任务通知片段：放在 role 是 event 的消息里，插进主 agent 的对话。
 * 是插进去那一刻的快照，之后 Task 再变也不改它。
 */
export const TaskPart = z.object({
  type: z.literal("task"),
  taskId: z.string(),
  agentId: z.string(),
  agentName: z.string(),
  event: TaskEventKind,
  brief: z.string(),
  /** 完成：结果；失败：原因；提问：问题。 */
  text: z.string(),
});
export type TaskPart = z.infer<typeof TaskPart>;
