import type { ComponentType } from "react";
import { AgentOutputPrototype } from "./agent-output/prototype.tsx";

export type PrototypeStatus = "baseline" | "draft" | "review";

export type PrototypeEntry = {
  id: string;
  title: string;
  summary: string;
  status: PrototypeStatus;
  /** 方便验收后定位要还原回 apps/web 的目标位置。 */
  targetHint: string;
  component: ComponentType;
};

/**
 * 原型注册表。
 * 以后每做一个新功能或视觉改版，在 src/prototypes/ 下建独立目录并在这里登记一条，
 * 审查确认后再把改动还原到 apps/web，做到实验区和正式代码完全隔离。
 */
export const PROTOTYPES: PrototypeEntry[] = [
  {
    id: "agent-output",
    title: "Agent 输出与对话流",
    summary: "用假数据验证 Markdown 排版、思考过程、工具调用、计划与审批交互",
    status: "baseline",
    targetHint: "apps/web/src/pages/coding/coding-timeline.tsx",
    component: AgentOutputPrototype,
  },
];
