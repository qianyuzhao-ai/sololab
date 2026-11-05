/**
 * UserDO 推来的全局事件怎么处理。纯函数，单独测试。
 */
import type { AgentActivity, ChangeTopic } from "@sololab/protocol";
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
      return map;
  }
}

/** 某类数据变了，要让哪些查询缓存失效（TanStack Query 的 key 前缀）。 */
export function queryKeysFor(topic: ChangeTopic): string[][] {
  switch (topic) {
    case "agents":
      return [["agents"], ["agent"]];
    case "providers":
      return [["providers"]];
    case "profile":
      return [["profile"]];
  }
}
