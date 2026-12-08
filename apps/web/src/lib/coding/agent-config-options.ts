import type {
  AgentPresetId,
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionModeState,
} from "@sololab/desktop/api";
import { type MessageKey, t } from "../i18n/index.ts";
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

const THOUGHT_LABEL_KEYS: Record<string, MessageKey> = {
  off: "coding.thought.off",
  none: "coding.thought.none",
  minimal: "coding.thought.minimal",
  low: "coding.thought.low",
  medium: "coding.thought.medium",
  high: "coding.thought.high",
  xhigh: "coding.thought.xhigh",
  max: "coding.thought.max",
  ultra: "coding.thought.ultra",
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

const MODE_DESCRIPTION_KEYS: Record<string, MessageKey> = {
  default: "coding.mode.desc.default",
  "accept-edits": "coding.mode.desc.acceptEdits",
  acceptedits: "coding.mode.desc.acceptEdits",
  auto: "coding.mode.desc.auto",
  "always-approve": "coding.mode.desc.alwaysApprove",
  bypasspermissions: "coding.mode.desc.bypassPermissions",
  plan: "coding.mode.desc.plan",
  ask: "coding.mode.desc.ask",
  "read-only": "coding.mode.desc.readOnly",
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
      name: t("coding.mode.name"),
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
  const key = THOUGHT_LABEL_KEYS[option.value.toLowerCase()];
  return (key ? t(key) : undefined) ?? option.name ?? option.value;
}

/** 保留各家 CLI 原生模式名，并补一句一行以内的简短说明。 */
export function formatModeOption(option: SessionConfigSelectOption): {
  label: string;
  description?: string;
} {
  const key = option.value.toLowerCase();
  const knownKey =
    MODE_DESCRIPTION_KEYS[key] ?? MODE_DESCRIPTION_KEYS[(option.name || "").toLowerCase()];
  return {
    label: option.name || option.value,
    description: (knownKey ? t(knownKey) : undefined) ?? option.description ?? undefined,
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

export const SESSION_CONFIG_STORAGE_KEY = "sololab.coding.sessionConfig.v1";
export const MAX_SESSION_CONFIG_ENTRIES = 200;

interface StoredSessionConfigEntry {
  choices: SavedProjectConfigChoices;
  updatedAt: number;
}

type StoredSessionConfigMap = Record<string, StoredSessionConfigEntry>;

function getSessionConfigStorage(): Storage | undefined {
  try {
    return typeof localStorage !== "undefined" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

function sessionConfigEntryKey(presetId: string, sessionId: string): string {
  return `${presetId}:${sessionId}`;
}

function sanitizeSessionChoices(raw: unknown): SavedProjectConfigChoices {
  if (!raw || typeof raw !== "object") return {};
  const result: SavedProjectConfigChoices = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string" || typeof value === "boolean") {
      result[key] = value;
    }
  }
  return result;
}

function readStoredSessionConfigMap(): StoredSessionConfigMap {
  const storage = getSessionConfigStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(SESSION_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const result: StoredSessionConfigMap = {};
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const record = entry as Record<string, unknown>;
      const choices = sanitizeSessionChoices(record.choices);
      if (Object.keys(choices).length === 0) continue;
      result[key] = {
        choices,
        updatedAt:
          typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt)
            ? record.updatedAt
            : 0,
      };
    }
    return result;
  } catch {
    return {};
  }
}

function writeStoredSessionConfigMap(map: StoredSessionConfigMap): void {
  const storage = getSessionConfigStorage();
  if (!storage) return;
  try {
    if (Object.keys(map).length === 0) {
      storage.removeItem(SESSION_CONFIG_STORAGE_KEY);
      return;
    }
    storage.setItem(SESSION_CONFIG_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 忽略浏览器存储配额或隐私模式异常。
  }
}

/** 从会话或快照的 configOptions / modes 中提取可恢复的模型、思考等级与权限模式选择。 */
export function extractConfigChoicesFromState(
  state:
    | {
        configOptions?: SessionConfigOption[] | null;
        modes?: SessionModeState | null;
      }
    | null
    | undefined,
): SavedProjectConfigChoices {
  if (!state) return {};
  const choices: SavedProjectConfigChoices = {};
  const configOptions = state.configOptions ?? [];
  for (const option of configOptions) {
    if (option.type === "boolean") {
      if (typeof option.currentValue === "boolean") {
        choices[option.id] = option.currentValue;
      }
      continue;
    }
    if (option.type === "select" && typeof option.currentValue === "string") {
      choices[option.id] = option.currentValue;
    }
  }
  const hasModeConfig = configOptions.some(
    (option) => option.type === "select" && (option.category === "mode" || option.id === "mode"),
  );
  if (!hasModeConfig && state.modes?.currentModeId) {
    choices.mode = state.modes.currentModeId;
  }
  return choices;
}

/** 读取指定会话已保存的模型、思考等级与权限模式选择。 */
export function readSessionConfigChoices(
  presetId: string,
  sessionId: string,
): SavedProjectConfigChoices {
  if (!presetId || !sessionId) return {};
  const map = readStoredSessionConfigMap();
  return map[sessionConfigEntryKey(presetId, sessionId)]?.choices ?? {};
}

/** 按会话保存模型、思考等级与权限模式选择（最多保留 MAX_SESSION_CONFIG_ENTRIES 条，超出按最近更新淘汰）。 */
export function saveSessionConfigChoices(
  presetId: string,
  sessionId: string,
  choices: SavedProjectConfigChoices,
): void {
  if (!presetId || !sessionId) return;
  const sanitized = sanitizeSessionChoices(choices);
  if (Object.keys(sanitized).length === 0) return;
  const map = readStoredSessionConfigMap();
  const key = sessionConfigEntryKey(presetId, sessionId);
  // 删除再写入以保持同毫秒更新时的插入顺序，便于稳定淘汰最旧条目。
  delete map[key];
  map[key] = { choices: sanitized, updatedAt: Date.now() };
  const entries = Object.entries(map);
  if (entries.length > MAX_SESSION_CONFIG_ENTRIES) {
    entries.sort((a, b) => a[1].updatedAt - b[1].updatedAt);
    const excess = entries.length - MAX_SESSION_CONFIG_ENTRIES;
    for (let i = 0; i < excess; i += 1) {
      const oldestKey = entries[i]?.[0];
      if (oldestKey) delete map[oldestKey];
    }
  }
  writeStoredSessionConfigMap(map);
}

/** 删除指定会话的本地配置记录。 */
export function removeSessionConfigChoices(presetId: string, sessionId: string): void {
  if (!presetId || !sessionId) return;
  const map = readStoredSessionConfigMap();
  const key = sessionConfigEntryKey(presetId, sessionId);
  if (!(key in map)) return;
  delete map[key];
  writeStoredSessionConfigMap(map);
}

/** 合并本地会话配置记录与旧版会话快照（已保存的会话配置优先级更高）。 */
export function resolveSessionRestoreChoices(
  presetId: string,
  sessionId: string,
  fallbackState?: {
    configOptions?: SessionConfigOption[] | null;
    modes?: SessionModeState | null;
  } | null,
): SavedProjectConfigChoices {
  const fromSnapshot = extractConfigChoicesFromState(fallbackState);
  const fromStorage = readSessionConfigChoices(presetId, sessionId);
  return { ...fromSnapshot, ...fromStorage };
}

export interface SyncSessionConfigChoicesParams {
  configOptions: SessionConfigOption[];
  modes?: SessionModeState | null;
  desired: SavedProjectConfigChoices;
  setConfigOption: (
    configId: string,
    value: string | boolean,
  ) => Promise<{ configOptions: SessionConfigOption[] }>;
  setMode?: (modeId: string) => Promise<unknown>;
  onUpdated?: (next: {
    configOptions: SessionConfigOption[];
    modes: SessionModeState | null | undefined;
  }) => void;
}

/**
 * 按依赖顺序把期望配置同步给服务端会话：
 * 先切模型（切换模型后服务端可能返回新的思考等级/选项列表），再按最新列表依次同步其余选项与 legacy mode。
 */
export async function syncSessionConfigChoices(
  params: SyncSessionConfigChoicesParams,
): Promise<{ configOptions: SessionConfigOption[]; modes: SessionModeState | null | undefined }> {
  let currentConfigOptions = params.configOptions;
  let currentModes = params.modes;
  const attempted = new Set<string>();

  const isModelOption = (option: SessionConfigOption) =>
    option.type === "select" && (option.category === "model" || option.id === "model");

  const modelOverrides = pendingConfigOverrides(
    currentConfigOptions.filter(isModelOption),
    params.desired,
  );
  for (const override of modelOverrides) {
    attempted.add(override.configId);
    try {
      const updated = await params.setConfigOption(override.configId, override.value);
      currentConfigOptions = updated.configOptions;
      params.onUpdated?.({ configOptions: currentConfigOptions, modes: currentModes });
    } catch {
      // 单项同步失败不阻断后续选项或发送流程。
    }
  }

  while (attempted.size < 64) {
    const nextOverride = pendingConfigOverrides(currentConfigOptions, params.desired).find(
      (entry) => !attempted.has(entry.configId),
    );
    if (!nextOverride) break;
    attempted.add(nextOverride.configId);
    try {
      const updated = await params.setConfigOption(nextOverride.configId, nextOverride.value);
      currentConfigOptions = updated.configOptions;
      params.onUpdated?.({ configOptions: currentConfigOptions, modes: currentModes });
    } catch {
      // 单项同步失败不阻断后续选项或发送流程。
    }
  }

  const legacyMode = pendingLegacyModeOverride(
    currentModes ?? undefined,
    currentConfigOptions,
    params.desired,
  );
  if (legacyMode && params.setMode) {
    try {
      await params.setMode(legacyMode);
      currentModes = currentModes ? { ...currentModes, currentModeId: legacyMode } : currentModes;
      params.onUpdated?.({ configOptions: currentConfigOptions, modes: currentModes });
    } catch {
      // 单项同步失败不阻断后续流程。
    }
  }

  return { configOptions: currentConfigOptions, modes: currentModes };
}
