import type { ReasoningEffort, v2 } from "@sololab/codex-protocol";

/**
 * Coding 的模型和思考等级（2026-11-08 定）：
 * - 用户在菜单里选的，优先；
 * - 新会话（或还没有会话时）沿用这个项目上次的选择；
 * - 老会话用它自己记录的模型和思考等级，跟 Codex 桌面端一致；
 * - 都没有就用 Codex 的默认模型和该模型的默认思考等级。
 * 思考等级不在所选模型支持的范围里时，退回该模型的默认值。
 *
 * 快速模式（Codex 的 service tier，快的那一档 id 是 priority）规则一样。
 * 会话对象本身不带速度档，thread/start、thread/resume 的返回值里才有，所以开会话时记在下面的表里。
 * turn/start 传 serviceTier："default" 是标准速度，priority 是快速；不传就跟随用户的 Codex 配置。
 */
export type ModelChoice = { model?: string; effort?: ReasoningEffort; fast?: boolean };

/** 标准速度在协议里的 id。 */
export const STANDARD_TIER = "default";

const threadTiers = new Map<string, string | null>();

/** 开会话、接着聊时记下 Codex 返回的速度档。 */
export function rememberThreadServiceTier(threadId: string, tier: string | null) {
  threadTiers.set(threadId, tier);
}

export function threadServiceTier(threadId?: string) {
  return threadId ? threadTiers.get(threadId) : undefined;
}

/** 模型的快速档：model/list 里 serviceTiers 中不是标准速度的那一档。 */
export function fastTierOf(model?: v2.Model) {
  return model?.serviceTiers.find((tier) => tier.id !== STANDARD_TIER);
}

/** 把 Codex 给的英文说明（比如 "2x speed, increased usage"）变成菜单上的短提示。 */
export function describeFastTier(tier: v2.ModelServiceTier) {
  const speed = /(\d+(?:\.\d+)?)x/i.exec(tier.description)?.[1];
  return {
    short: speed ? `${speed}x` : "",
    detail: [speed && `${speed} 倍速`, /increased usage/i.test(tier.description) && "会多耗额度"]
      .filter(Boolean)
      .join("，"),
    costly: /increased usage/i.test(tier.description),
  };
}

const storagePrefix = "sololab.coding.projectModel:";

export function readProjectModelChoice(project?: string): ModelChoice {
  if (!project) return {};
  try {
    const raw = localStorage.getItem(storagePrefix + project);
    if (!raw) return {};
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null) return {};
    const { model, effort, fast } = value as Record<string, unknown>;
    return {
      model: typeof model === "string" ? model : undefined,
      effort: typeof effort === "string" ? (effort as ReasoningEffort) : undefined,
      fast: typeof fast === "boolean" ? fast : undefined,
    };
  } catch {
    return {};
  }
}

export function saveProjectModelChoice(project: string | undefined, choice: ModelChoice) {
  if (!project) return;
  try {
    localStorage.setItem(storagePrefix + project, JSON.stringify(choice));
  } catch {
    // 存不了也不影响这次选择。
  }
}

export function resolveModelChoice({
  models,
  chosen,
  remembered,
  thread,
  threadTier,
  isNew,
}: {
  /** model/list 里可见的模型。 */
  models: v2.Model[];
  /** 这次在菜单里选的。 */
  chosen: ModelChoice;
  /** 这个项目上次的选择。 */
  remembered: ModelChoice;
  /** 当前会话自己记录的设置。 */
  thread?: { model?: string | null; reasoningEffort?: ReasoningEffort | null };
  /** 当前会话的速度档（thread/start、thread/resume 返回的）。 */
  threadTier?: string | null;
  /** 刚新建、还没聊过的会话。 */
  isNew: boolean;
}): { model?: v2.Model; effort?: ReasoningEffort; fastTier?: v2.ModelServiceTier; fast: boolean } {
  const fallback: ModelChoice =
    !thread || isNew
      ? remembered
      : { model: thread.model ?? undefined, effort: thread.reasoningEffort ?? undefined };
  const wanted = chosen.model ?? fallback.model ?? (isNew ? thread?.model : undefined);
  const model =
    models.find((entry) => entry.model === wanted) ??
    models.find((entry) => entry.isDefault) ??
    models[0];
  if (!model) return { fast: false };
  // 换了模型但没选思考等级时，用新模型的默认值，不沿用别的模型的设置。
  const effortSource = chosen.model ? chosen : chosen.effort ? chosen : fallback;
  const wantedEffort =
    effortSource.model && effortSource.model !== model.model ? undefined : effortSource.effort;
  const effort = model.supportedReasoningEfforts.some(
    (entry) => entry.reasoningEffort === wantedEffort,
  )
    ? wantedEffort
    : model.defaultReasoningEffort;
  const fastTier = fastTierOf(model);
  const wantedFast =
    chosen.fast ??
    (!thread || isNew ? remembered.fast : undefined) ??
    (threadTier == null ? undefined : threadTier !== STANDARD_TIER);
  return { model, effort, fastTier, fast: Boolean(fastTier && wantedFast) };
}

/** 菜单外层只放这几个系列各自最新的一个，按这个顺序排；其余的进「更多模型」。 */
const FEATURED_SERIES = ["sol", "astra", "terra", "luna"] as const;

/** 从模型 id 里认出系列和版本，比如 gpt-6.1-sol → sol、[6, 1]。认不出就返回 undefined。 */
export function parseModelId(id: string): { series: string; version: number[] } | undefined {
  const match = /^[a-z]+-(\d+(?:\.\d+)*)-([a-z]+)$/i.exec(id);
  if (!match?.[1] || !match[2]) return undefined;
  return { series: match[2].toLowerCase(), version: match[1].split(".").map(Number) };
}

function compareVersion(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

export function groupModels(models: v2.Model[]): { featured: v2.Model[]; more: v2.Model[] } {
  const featured: v2.Model[] = [];
  for (const series of FEATURED_SERIES) {
    let best: { model: v2.Model; version: number[] } | undefined;
    for (const model of models) {
      const parsed = parseModelId(model.model);
      if (parsed?.series !== series) continue;
      if (!best || compareVersion(parsed.version, best.version) > 0) {
        best = { model, version: parsed.version };
      }
    }
    if (best) featured.push(best.model);
  }
  // 一个都认不出时（Codex 改了命名），退回 model/list 的前四个，免得外层空着。
  if (featured.length === 0) featured.push(...models.slice(0, FEATURED_SERIES.length));
  return { featured, more: models.filter((model) => !featured.includes(model)) };
}
