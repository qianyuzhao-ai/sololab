import type {
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionModeState,
} from "@sololab/desktop/api";

export type SelectConfigOption = Extract<SessionConfigOption, { type: "select" }>;
export type BooleanConfigOption = Extract<SessionConfigOption, { type: "boolean" }>;

export type GroupedSelectOptions = {
  group?: string;
  label?: string;
  options: SessionConfigSelectOption[];
};

const STORAGE_PREFIX = "sololab.coding.agentConfig:";

const THOUGHT_LABELS: Record<string, string> = {
  none: "无",
  minimal: "极低",
  low: "低",
  medium: "中等",
  high: "高",
  xhigh: "极高",
  max: "最高",
  ultra: "超高",
};

const MODE_LABELS: Record<string, { label: string; description?: string }> = {
  default: { label: "默认审批", description: "敏感操作和命令执行前由你审批。" },
  "accept-edits": { label: "自动接受编辑", description: "文件编辑自动通过，命令等操作仍需审批。" },
  auto: { label: "自动模式", description: "自动执行大多数操作，减少中断。" },
  plan: { label: "规划模式", description: "先分析与制定计划，不直接修改文件。" },
};

function isGroupList(
  options: SelectConfigOption["options"],
): options is SessionConfigSelectGroup[] {
  return options.length > 0 && "options" in (options[0] ?? {});
}

/** 无论服务端返回平铺选项还是分组选项，都统一展开成平铺数组。 */
export function flattenSelectOptions(
  options: SelectConfigOption["options"],
): SessionConfigSelectOption[] {
  if (!options.length) return [];
  if (isGroupList(options)) return options.flatMap((group) => group.options);
  return options;
}

/** 统一转换成适合下拉菜单分组渲染的结构。 */
export function groupSelectOptions(options: SelectConfigOption["options"]): GroupedSelectOptions[] {
  if (!options.length) return [];
  if (isGroupList(options)) {
    return options.map((group) => ({
      group: group.group,
      label: group.name,
      options: group.options,
    }));
  }
  return [{ options }];
}

export function findCurrentSelectOption(
  option: SelectConfigOption | undefined,
): SessionConfigSelectOption | undefined {
  if (!option) return undefined;
  return flattenSelectOptions(option.options).find((entry) => entry.value === option.currentValue);
}

/** 从 ACP configOptions（以及回退的 modes）里分拣出模型、思考等级、模式与其他配置项。 */
export function partitionConfigOptions(
  configOptions: SessionConfigOption[],
  modes?: SessionModeState | null,
): {
  model?: SelectConfigOption;
  thoughtLevel?: SelectConfigOption;
  mode?: SelectConfigOption;
  extras: SessionConfigOption[];
  modeFromLegacy: boolean;
} {
  let model: SelectConfigOption | undefined;
  let thoughtLevel: SelectConfigOption | undefined;
  let mode: SelectConfigOption | undefined;
  const extras: SessionConfigOption[] = [];

  for (const option of configOptions) {
    if (
      option.type === "select" &&
      !model &&
      (option.category === "model" || option.id === "model")
    ) {
      model = option;
      continue;
    }
    if (
      option.type === "select" &&
      !thoughtLevel &&
      (option.category === "thought_level" || option.id === "thought_level")
    ) {
      thoughtLevel = option;
      continue;
    }
    if (option.type === "select" && !mode && (option.category === "mode" || option.id === "mode")) {
      mode = option;
      continue;
    }
    extras.push(option);
  }

  let modeFromLegacy = false;
  if (!mode && modes && modes.availableModes.length > 0) {
    modeFromLegacy = true;
    mode = {
      id: "mode",
      name: "模式",
      category: "mode",
      type: "select",
      currentValue: modes.currentModeId,
      options: modes.availableModes.map((entry) => ({
        value: entry.id,
        name: entry.name,
        description: entry.description ?? undefined,
      })),
    };
  }

  return { model, thoughtLevel, mode, extras, modeFromLegacy };
}

export function formatThoughtLevelLabel(
  option: Pick<SessionConfigSelectOption, "value" | "name">,
): string {
  return THOUGHT_LABELS[option.value.toLowerCase()] ?? option.name ?? option.value;
}

export function formatModeOption(option: SessionConfigSelectOption): {
  label: string;
  description?: string;
} {
  const known = MODE_LABELS[option.value.toLowerCase()];
  if (known) {
    return {
      label: known.label,
      description: option.description || known.description,
    };
  }
  return {
    label: option.name || option.value,
    description: option.description ?? undefined,
  };
}

export type SavedProjectConfigChoices = Record<string, string | boolean>;

export function readProjectConfigChoices(project?: string): SavedProjectConfigChoices {
  if (!project) return {};
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + project);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: SavedProjectConfigChoices = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" || typeof value === "boolean") result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function saveProjectConfigChoice(
  project: string | undefined,
  configId: string,
  value: string | boolean,
): void {
  if (!project) return;
  try {
    const current = readProjectConfigChoices(project);
    localStorage.setItem(
      STORAGE_PREFIX + project,
      JSON.stringify({ ...current, [configId]: value }),
    );
  } catch {
    // 存不了不影响本次生效。
  }
}

/** 找出需要同步给新建会话的项目偏好（只挑服务端选项里确实存在、且与当前值不同的项）。 */
export function pendingConfigOverrides(
  configOptions: SessionConfigOption[],
  saved: SavedProjectConfigChoices,
): { configId: string; value: string | boolean }[] {
  const updates: { configId: string; value: string | boolean }[] = [];
  for (const option of configOptions) {
    const desired = saved[option.id];
    if (desired === undefined) continue;
    if (option.type === "boolean") {
      if (typeof desired === "boolean" && desired !== option.currentValue) {
        updates.push({ configId: option.id, value: desired });
      }
      continue;
    }
    if (typeof desired !== "string" || desired === option.currentValue) continue;
    const valid = flattenSelectOptions(option.options).some((entry) => entry.value === desired);
    if (valid) updates.push({ configId: option.id, value: desired });
  }
  return updates;
}
