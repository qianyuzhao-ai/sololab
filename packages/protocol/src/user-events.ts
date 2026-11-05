import { z } from "zod";
import { TaskView } from "./tasks.ts";

/**
 * 用户级的全局事件：走客户端到 UserDO 的那条连接（GET /api/me/ws）。
 * 跟 agent 的连接用同样的握手和心跳。以后（P1）任务状态、设备上下线也走这里。
 */

/** 最后一条消息的预览：侧栏用。 */
export const MessagePreview = z.object({
  role: z.enum(["user", "assistant", "event"]),
  /** 前 100 个字，去掉换行。 */
  text: z.string(),
  at: z.number().int(),
});
export type MessagePreview = z.infer<typeof MessagePreview>;

/** 一个 agent 现在在干嘛。 */
export const AgentActivity = z.object({
  agentId: z.string(),
  /** 正在生成回复 */
  busy: z.boolean(),
  preview: MessagePreview.nullable(),
});
export type AgentActivity = z.infer<typeof AgentActivity>;

/** 哪类数据变了，客户端收到后重新拉一次。 */
export const ChangeTopic = z.enum(["agents", "providers", "profile", "usage", "mcp"]);
export type ChangeTopic = z.infer<typeof ChangeTopic>;

// ---- 客户端 → 服务端 ----

/** 握手后发一次，要当前所有 agent 的状态。 */
export const ClientUserSync = z.object({ type: z.literal("user.sync") });

// ---- 服务端 → 客户端 ----

/** 回复 user.sync：每个 agent 的当前状态，加上进行中的和最近的任务。 */
export const ServerUserSnapshot = z.object({
  type: z.literal("user.snapshot"),
  agents: z.array(AgentActivity),
  tasks: z.array(TaskView),
});

/** 某个任务有变化（新建、开工、提问、完成……）。 */
export const ServerUserTask = z.object({
  type: z.literal("user.task"),
  task: TaskView,
});

/** 某个 agent 开始回复、回复完了。 */
export const ServerUserActivity = z.object({
  type: z.literal("user.activity"),
  activity: AgentActivity,
});

/** 某类数据有变化（可能是别的标签页、别的设备改的）。 */
export const ServerUserChanged = z.object({
  type: z.literal("user.changed"),
  topic: ChangeTopic,
});
