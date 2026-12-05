import type {
  AgentPresetId,
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionModeState,
} from "@sololab/desktop/api";
import type { CodingDefaultPermission } from "../preferences.ts";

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
  off: "关闭",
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
  off: 0,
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

const MODE_DESCRIPTIONS: Record<string, string> = {
  default: "敏感操作与命令执行前逐次确认",
  "accept-edits": "自动写文件，执行命令前仍需确认",
  acceptedits: "自动写文件，执行命令前仍需确认",
  auto: "自动执行操作，减少审批中断",
  "always-approve": "自动批准工具执行，不再逐次确认",
  bypasspermissions: "跳过权限审批，自动执行操作",
  plan: "先分析与制定计划，不改动文件",
  ask: "仅只读问答，不执行修改或命令",
  "read-only": "仅只读分析，不执行修改或命令",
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

/** 保留各家 CLI 原生模式名，并补一句一行以内的简短中文注释。 */
export function formatModeOption(option: SessionConfigSelectOption): {
  label: string;
  description?: string;
} {
  const key = option.value.toLowerCase();
  const knownNote = MODE_DESCRIPTIONS[key] ?? MODE_DESCRIPTIONS[(option.name || "").toLowerCase()];
  return {
    label: option.name || option.value,
    description: knownNote ?? option.description ?? undefined,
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

const DEFAULT_PERMISSION_CANDIDATES: Record<
  Exclude<CodingDefaultPermission, "agent">,
  readonly string[]
> = {
  default: ["default", "ask-before-edits", "ask_before_edits", "normal", "standard"],
  "accept-edits": ["accept-edits", "acceptedits", "accept_edits", "auto-edit", "auto_edit", "edit"],
  auto: [
    "auto",
    "bypasspermissions",
    "bypass-permissions",
    "bypass_permissions",
    "always-approve",
    "always_approve",
    "full-access",
    "full_access",
    "dontask",
    "dont-ask",
    "yolo",
  ],
  plan: ["plan", "architect", "read-only", "read_only", "ask"],
};

/** 将全局「默认权限」映射为当前 Agent 模式列表里最匹配的一项，未匹配时返回 undefined（保持 Agent 默认）。 */
export function matchDefaultPermissionMode(
  options: readonly Pick<SessionConfigSelectOption, "value" | "name">[],
  permission: CodingDefaultPermission,
): string | undefined {
  if (permission === "agent" || options.length === 0) return undefined;
  const candidates = DEFAULT_PERMISSION_CANDIDATES[permission];
  for (const candidate of candidates) {
    const found = options.find(
      (entry) =>
        entry.value.toLowerCase() === candidate || (entry.name ?? "").toLowerCase() === candidate,
    );
    if (found) return found.value;
  }
  return undefined;
}

/**
 * 合并新建/草稿会话的配置选择与全局「默认权限」：
 * - 若当前草稿被用户本次手动切过模式（draftModeOverride），优先用本次选择；
 * - 否则若用户在设置里选了明确的默认权限（非 "agent"），按该权限匹配当前 Agent 的模式（不被旧项目缓存覆盖）；
 * - 若全局默认权限为 "agent"，保持沿用项目级已保存偏好或 Agent 自身默认。
 */
export function mergeDefaultPermissionChoices(
  template: {
    configOptions: SessionConfigOption[];
    modes?: SessionModeState;
  },
  saved: SavedProjectConfigChoices,
  defaultPermission: CodingDefaultPermission,
  draftModeOverride?: string,
): SavedProjectConfigChoices {
  const modeOption = template.configOptions.find(
    (option): option is SelectConfigOption =>
      option.type === "select" && (option.category === "mode" || option.id === "mode"),
  );
  const modeKey = modeOption?.id ?? "mode";
  const availableOptions: Pick<SessionConfigSelectOption, "value" | "name">[] = modeOption
    ? flattenSelectOptions(modeOption.options)
    : (template.modes?.availableModes ?? []).map((entry) => ({
        value: entry.id,
        name: entry.name,
      }));
  if (availableOptions.length === 0) return saved;

  if (draftModeOverride && availableOptions.some((entry) => entry.value === draftModeOverride)) {
    return { ...saved, [modeKey]: draftModeOverride };
  }

  if (defaultPermission === "agent") return saved;

  const next: SavedProjectConfigChoices = { ...saved };
  delete next[modeKey];
  delete next.mode;
  const matched = matchDefaultPermissionMode(availableOptions, defaultPermission);
  if (matched) {
    next[modeKey] = matched;
  }
  return next;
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
