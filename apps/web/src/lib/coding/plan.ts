import type { AgentPlanItem, AgentTimelineItem, AgentToolCallItem } from "./session-reducer.ts";

export type CodingPlanStepStatus = "pending" | "in_progress" | "completed" | "skipped" | "failed";

export type CodingPlanStep = {
  title: string;
  status: CodingPlanStepStatus;
  activeTitle?: string;
  priority?: "high" | "medium" | "low";
};

export type CodingPlan = {
  explanation?: string;
  steps: CodingPlanStep[];
};

export type CodingPlanSummary = {
  total: number;
  completed: number;
  skipped: number;
  failed: number;
  inProgress: number;
  pending: number;
  allDone: boolean;
  activeStep?: CodingPlanStep;
};

const PLAN_TOOL_NAME_RE =
  /^(?:update_steps|update_plan|TodoWrite|todo_write|write_todos|update_todos)$/i;

const PLAN_TOOL_TITLE_RE =
  /^(?:(?:Run\s+)?(?:update_steps|update_plan|TodoWrite|todo_write|write_todos|update_todos)|更新执行计划|更新任务清单)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRawInput(rawInput: unknown): Record<string, unknown> | undefined {
  if (isRecord(rawInput)) return rawInput;
  if (typeof rawInput === "string") {
    const trimmed = rawInput.trim();
    if (!trimmed) return undefined;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isRecord(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function normalizeStepStatus(raw: unknown): CodingPlanStepStatus {
  if (typeof raw !== "string") return "pending";
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  switch (normalized) {
    case "done":
    case "completed":
    case "complete":
    case "finished":
      return "completed";
    case "in_progress":
    case "inprogress":
    case "running":
    case "active":
      return "in_progress";
    case "skipped":
    case "skip":
    case "cancelled":
    case "canceled":
      return "skipped";
    case "failed":
    case "fail":
    case "error":
      return "failed";
    default:
      return "pending";
  }
}

function normalizePriority(raw: unknown): CodingPlanStep["priority"] | undefined {
  if (typeof raw !== "string") return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === "high" || lower === "medium" || lower === "low") return lower;
  return undefined;
}

function parseStep(raw: unknown): CodingPlanStep | undefined {
  if (typeof raw === "string") {
    const title = raw.trim();
    return title ? { title, status: "pending" } : undefined;
  }
  if (!isRecord(raw)) return undefined;
  const rawTitle =
    typeof raw.title === "string"
      ? raw.title
      : typeof raw.content === "string"
        ? raw.content
        : typeof raw.step === "string"
          ? raw.step
          : typeof raw.label === "string"
            ? raw.label
            : typeof raw.text === "string"
              ? raw.text
              : "";
  const title = rawTitle.trim();
  if (!title) return undefined;

  const activeTitle =
    typeof raw.activeForm === "string" && raw.activeForm.trim() ? raw.activeForm.trim() : undefined;
  const priority = normalizePriority(raw.priority);

  return {
    title,
    status: normalizeStepStatus(raw.status),
    ...(activeTitle ? { activeTitle } : {}),
    ...(priority ? { priority } : {}),
  };
}

/** 判断一个工具调用是否是更新执行计划 / 任务清单类工具。 */
export function isPlanToolCall(item: Pick<AgentToolCallItem, "name" | "title">): boolean {
  const name = item.name?.trim() ?? "";
  const title = item.title?.trim() ?? "";
  return PLAN_TOOL_NAME_RE.test(name) || PLAN_TOOL_TITLE_RE.test(title);
}

/**
 * 从 `update_steps` / `update_plan` / `TodoWrite` 等工具调用参数中提取标准化执行计划。
 */
export function extractPlanFromToolCall(
  item: Pick<AgentToolCallItem, "name" | "title" | "rawInput">,
): CodingPlan | undefined {
  if (!isPlanToolCall(item)) return undefined;
  const input = parseRawInput(item.rawInput);
  if (!input) return undefined;
  const rawList = input.steps ?? input.plan ?? input.todos ?? input.entries;
  if (!Array.isArray(rawList)) return undefined;

  const steps = rawList
    .map((entry) => parseStep(entry))
    .filter((entry): entry is CodingPlanStep => entry !== undefined);
  if (steps.length === 0) return undefined;

  const explanation =
    typeof input.explanation === "string" && input.explanation.trim()
      ? input.explanation.trim()
      : undefined;
  return explanation ? { explanation, steps } : { steps };
}

/** 将标准 ACP `plan` 时间线条目转换为统一的 `CodingPlan`。 */
export function extractPlanFromPlanItem(
  item: Pick<AgentPlanItem, "entries">,
): CodingPlan | undefined {
  if (!item.entries.length) return undefined;
  const steps = item.entries
    .map((entry) => parseStep(entry))
    .filter((entry): entry is CodingPlanStep => entry !== undefined);
  return steps.length > 0 ? { steps } : undefined;
}

/**
 * 合并同一轮对话内的标准 `plan` 与工具调用 `update_steps`/`TodoWrite`/`update_plan`，
 * 始终返回最新一份计划清单及所有被合并的条目 ID。
 */
export function extractTurnPlan(
  items: readonly AgentTimelineItem[],
): { plan: CodingPlan; consumedItemIds: ReadonlySet<string> } | undefined {
  let latestPlan: CodingPlan | undefined;
  const consumedItemIds = new Set<string>();
  const pendingPlanToolIds = new Set<string>();

  for (const item of items) {
    if (item.type === "plan") {
      const parsed = extractPlanFromPlanItem(item);
      if (parsed) {
        latestPlan = parsed;
        consumedItemIds.add(item.id);
      }
      continue;
    }
    if (item.type === "toolCall") {
      const parsed = extractPlanFromToolCall(item);
      if (parsed) {
        latestPlan = parsed;
        consumedItemIds.add(item.id);
      } else if (isPlanToolCall(item) && item.status !== "failed") {
        pendingPlanToolIds.add(item.id);
      }
    }
  }

  if (!latestPlan) return undefined;
  for (const id of pendingPlanToolIds) consumedItemIds.add(id);
  return { plan: latestPlan, consumedItemIds };
}

/** 汇总步骤清单的进度统计与当前活跃步骤。 */
export function summarizePlan(plan: CodingPlan): CodingPlanSummary {
  let completed = 0;
  let skipped = 0;
  let failed = 0;
  let inProgress = 0;
  let pending = 0;
  let activeStep: CodingPlanStep | undefined;

  for (const step of plan.steps) {
    switch (step.status) {
      case "completed":
        completed += 1;
        break;
      case "skipped":
        skipped += 1;
        break;
      case "failed":
        failed += 1;
        break;
      case "in_progress":
        inProgress += 1;
        activeStep ??= step;
        break;
      case "pending":
        pending += 1;
        break;
    }
  }

  const total = plan.steps.length;
  const allDone = total > 0 && pending === 0 && inProgress === 0 && failed === 0;
  return {
    total,
    completed,
    skipped,
    failed,
    inProgress,
    pending,
    allDone,
    ...(activeStep ? { activeStep } : {}),
  };
}
