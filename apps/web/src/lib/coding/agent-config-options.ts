import type {
  AgentPresetId,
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

export type ModelMenuEntry =
  | { kind: "option"; option: SessionConfigSelectOption }
  | {
      kind: "submenu";
      key: string;
      label: string;
      options: {
        option: SessionConfigSelectOption;
        variantLabel: string;
      }[];
    };

const ORCHESTRATOR_VARIANT_RE = /^Orchestrator\s*\((.+)\)$/i;

/**
 * 将同组内的多个 `Orchestrator (X)` 模型收拢为一个二级菜单项，保持原有位置与顺序；
 * 仅存在 0 或 1 个时原样平铺展示。
 */
export function collapseModelMenuEntries(options: SessionConfigSelectOption[]): ModelMenuEntry[] {
  const orchestratorItems: { option: SessionConfigSelectOption; variantLabel: string }[] = [];
  for (const option of options) {
    const match = ORCHESTRATOR_VARIANT_RE.exec(option.name.trim());
    if (match?.[1]?.trim()) {
      orchestratorItems.push({ option, variantLabel: match[1].trim() });
    }
  }
  if (orchestratorItems.length < 2) {
    return options.map((option) => ({ kind: "option", option }));
  }

  const entries: ModelMenuEntry[] = [];
  let inserted = false;
  for (const option of options) {
    const isOrchestrator = ORCHESTRATOR_VARIANT_RE.test(option.name.trim());
    if (isOrchestrator) {
      if (!inserted) {
        inserted = true;
        entries.push({
          kind: "submenu",
          key: "orchestrator-group",
          label: "Orchestrator",
          options: orchestratorItems,
        });
      }
      continue;
    }
    entries.push({ kind: "option", option });
  }
  return entries;
}

const STORAGE_PREFIX = "sololab.coding.agentConfig:";
const PRESET_STORAGE_PREFIX = "sololab.coding.projectPreset:";
const PROJECTLESS_STORAGE_KEY = "__projectless__";

export function readProjectAgentPreset(project?: string): AgentPresetId | undefined {
  try {
    const raw = localStorage.getItem(
      PRESET_STORAGE_PREFIX + (project?.trim() || PROJECTLESS_STORAGE_KEY),
    );
    return raw ? (raw as AgentPresetId) : undefined;
  } catch {
    return undefined;
  }
}

export function saveProjectAgentPreset(project: string | undefined, presetId: AgentPresetId): void {
  try {
    localStorage.setItem(
      PRESET_STORAGE_PREFIX + (project?.trim() || PROJECTLESS_STORAGE_KEY),
      presetId,
    );
  } catch {
    // 存不了不影响本次生效。
  }
}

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

const THOUGHT_ORDER: Record<string, number> = {
  none: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
  ultra: 7,
};

/** 将思考强度选项按从低到高排序（左低右高，适配左右滑块）。 */
export function sortThoughtLevelOptions(
  options: readonly SessionConfigSelectOption[],
): SessionConfigSelectOption[] {
  return [...options].sort((a, b) => {
    const rankA = THOUGHT_ORDER[a.value.toLowerCase()];
    const rankB = THOUGHT_ORDER[b.value.toLowerCase()];
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return 0;
  });
}

const MODE_LABELS: Record<string, { label: string; description?: string }> = {
  default: { label: "默认审批", description: "敏感操作和命令执行前由你审批。" },
  "accept-edits": { label: "自动接受编辑", description: "文件编辑自动通过，命令等操作仍需审批。" },
  auto: { label: "自动模式", description: "自动执行大多数操作，减少中断。" },
  plan: { label: "规划模式", description: "先分析与制定计划，不直接修改文件。" },
  ask: { label: "仅提问", description: "只读分析与问答，不执行修改或命令。" },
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

function projectChoiceStorageKey(project?: string, presetId?: AgentPresetId): string {
  const base = STORAGE_PREFIX + (project?.trim() || PROJECTLESS_STORAGE_KEY);
  return presetId ? `${base}:${presetId}` : base;
}

export function readProjectConfigChoices(
  project?: string,
  presetId?: AgentPresetId,
): SavedProjectConfigChoices {
  try {
    const raw =
      localStorage.getItem(projectChoiceStorageKey(project, presetId)) ??
      (presetId ? localStorage.getItem(projectChoiceStorageKey(project)) : null);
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
  presetId?: AgentPresetId,
): void {
  try {
    const current = readProjectConfigChoices(project, presetId);
    localStorage.setItem(
      projectChoiceStorageKey(project, presetId),
      JSON.stringify({ ...current, [configId]: value }),
    );
  } catch {
    // 存不了不影响本次生效。
  }
}

/** 把已保存或草稿临时选中的配置值叠加到 Agent 配置模板上，用于新聊天草稿窗口渲染（含按模型切换思考强度范围）。 */
export function applyConfigChoicesToTemplate(
  template: {
    configOptions: SessionConfigOption[];
    modes?: SessionModeState;
    thoughtLevelByModel?: Record<string, SelectConfigOption | null>;
  },
  choices: SavedProjectConfigChoices,
): { configOptions: SessionConfigOption[]; modes?: SessionModeState } {
  // 1. 先解析当前选中的模型，决定该模型对应的思考强度范围。
  let templateDefaultModelValue: string | undefined;
  let selectedModelValue: string | undefined;
  for (const option of template.configOptions) {
    if (option.type === "select" && (option.category === "model" || option.id === "model")) {
      templateDefaultModelValue = option.currentValue;
      const desired = choices[option.id];
      const valid =
        typeof desired === "string" &&
        flattenSelectOptions(option.options).some((entry) => entry.value === desired);
      selectedModelValue = valid ? desired : option.currentValue;
      break;
    }
  }

  const hasPerModelThought = Boolean(
    selectedModelValue &&
      template.thoughtLevelByModel &&
      Object.hasOwn(template.thoughtLevelByModel, selectedModelValue),
  );
  const perModelThought =
    hasPerModelThought && selectedModelValue
      ? template.thoughtLevelByModel?.[selectedModelValue]
      : undefined;

  let baseOptions = template.configOptions;
  if (hasPerModelThought) {
    const withoutThought = baseOptions.filter(
      (option) =>
        !(
          option.type === "select" &&
          (option.category === "thought_level" || option.id === "thought_level")
        ),
    );
    if (perModelThought) {
      const modelIndex = withoutThought.findIndex(
        (option) =>
          option.type === "select" && (option.category === "model" || option.id === "model"),
      );
      if (modelIndex >= 0) {
        baseOptions = [
          ...withoutThought.slice(0, modelIndex + 1),
          perModelThought,
          ...withoutThought.slice(modelIndex + 1),
        ];
      } else {
        baseOptions = [...withoutThought, perModelThought];
      }
    } else {
      baseOptions = withoutThought;
    }
  } else if (
    selectedModelValue &&
    templateDefaultModelValue &&
    selectedModelValue !== templateDefaultModelValue
  ) {
    // 草稿态切到了尚未获知真实思考范围的另一个模型：不借用旧模型的思考档位（避免把 Neon 的 4 档误显在 Carbon 上）。
    baseOptions = baseOptions.filter(
      (option) =>
        !(
          option.type === "select" &&
          (option.category === "thought_level" || option.id === "thought_level")
        ),
    );
  }

  const configOptions = baseOptions.map((option) => {
    const desired = choices[option.id];
    if (desired === undefined) return option;
    if (option.type === "boolean") {
      return typeof desired === "boolean" ? { ...option, currentValue: desired } : option;
    }
    if (typeof desired !== "string") return option;
    const valid = flattenSelectOptions(option.options).some((entry) => entry.value === desired);
    return valid ? { ...option, currentValue: desired } : option;
  });

  let modes = template.modes;
  if (modes && typeof choices.mode === "string") {
    const desiredMode = choices.mode;
    const validMode = modes.availableModes.some((entry) => entry.id === desiredMode);
    if (validMode && desiredMode !== modes.currentModeId) {
      modes = { ...modes, currentModeId: desiredMode };
    }
  }

  return { configOptions, modes };
}

/** 若 Agent 的模式走的是 legacy modes（不在 configOptions 内），找出需要通过 setMode 同步的值。 */
export function pendingLegacyModeOverride(
  modes: SessionModeState | undefined,
  configOptions: SessionConfigOption[],
  saved: SavedProjectConfigChoices,
): string | undefined {
  if (!modes || modes.availableModes.length === 0) return undefined;
  const hasModeConfig = configOptions.some(
    (option) => option.type === "select" && (option.category === "mode" || option.id === "mode"),
  );
  if (hasModeConfig) return undefined;
  const desired = saved.mode;
  if (typeof desired !== "string" || desired === modes.currentModeId) return undefined;
  return modes.availableModes.some((entry) => entry.id === desired) ? desired : undefined;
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
