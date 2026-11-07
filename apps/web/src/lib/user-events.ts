/**
 * UserDO 推来的全局事件怎么处理。纯函数，单独测试。
 */
import {
  ACTIVE_TASK_STATUSES,
  type AgentActivity,
  type ChangeTopic,
  type TaskStatus,
  type TaskView,
} from "@sololab/protocol";
import type { UserServerMessage } from "./agent-connection.ts";

/** agent id → 状态。 */
export type ActivityMap = Readonly<Record<string, AgentActivity>>;

/** snapshot 整个换掉；activity 只改那一个 agent。changed 不影响状态。 */
export function applyActivityEvent(map: ActivityMap, event: UserServerMessage): ActivityMap {
  switch (event.type) {
    case "user.snapshot":
      return Object.fromEntries(event.agents.map((a) => [a.agentId, a]));
    case "user.activity": {
      const prev = map[event.activity.agentId];
      // 没带预览就沿用之前的（跟服务端存的规则一样）。
      const preview = event.activity.preview ?? prev?.preview ?? null;
      return { ...map, [event.activity.agentId]: { ...event.activity, preview } };
    }
    case "user.changed":
    case "user.task":
      return map;
  }
}

/** task id → 任务。 */
export type TaskMap = Readonly<Record<string, TaskView>>;

/** snapshot 整个换掉；user.task 更新那一个（旧的不覆盖新的）。 */
export function applyTaskEvent(map: TaskMap, event: UserServerMessage): TaskMap {
  switch (event.type) {
    case "user.snapshot":
      return Object.fromEntries(event.tasks.map((t) => [t.id, t]));
    case "user.task": {
      const prev = map[event.task.id];
      if (prev && prev.updatedAt > event.task.updatedAt) return map;
      return { ...map, [event.task.id]: event.task };
    }
    default:
      return map;
  }
}

/** 某个工作 agent 有没有没做完的任务（侧栏显示「进行中」）。 */
export function hasActiveTask(tasks: TaskMap, agentId: string): boolean {
  return Object.values(tasks).some(
    (t) => t.toAgentId === agentId && ACTIVE_TASK_STATUSES.includes(t.status),
  );
}

/** 任务状态的文字和语气（对应 StatusChip 的 tone）。 */
export const TASK_STATUS: Record<
  TaskStatus,
  { label: string; tone: "running" | "waiting" | "done" | "failed" | "neutral" }
> = {
  pending: { label: "等待开始", tone: "neutral" },
  running: { label: "进行中", tone: "running" },
  needs_input: { label: "等待回答", tone: "waiting" },
  done: { label: "已完成", tone: "done" },
  failed: { label: "失败", tone: "failed" },
  cancelled: { label: "已取消", tone: "neutral" },
};

/** 某类数据变了，要让哪些查询缓存失效（TanStack Query 的 key 前缀）。 */
export function queryKeysFor(topic: ChangeTopic): string[][] {
  switch (topic) {
    case "agents":
      return [["agents"], ["agent"], ["skills"]];
    case "providers":
      return [["providers"]];
    case "profile":
      return [["profile"]];
    case "usage":
      return [["usage"], ["budget"], ["prices"], ["task-cost"]];
    case "mcp":
      return [["mcp"], ["local-mcp"]];
  }
}
