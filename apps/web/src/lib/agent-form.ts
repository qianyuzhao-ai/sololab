/**
 * agent 编辑页的表单逻辑：跟接口格式互转、模型下拉的选项。纯函数，单独测试。
 */
import {
  type AgentColor,
  type AgentDetail,
  EMPTY_PROFILE,
  type ProviderView,
  type UpdateAgentRequest,
  type UserProfile,
} from "@sololab/protocol";
import { modelChoices, parseModelChoice } from "./onboarding.ts";

export interface AgentForm {
  name: string;
  color: AgentColor;
  persona: string;
  /** 下拉框的值：「providerId::model」。 */
  model: string;
  /** 打开了「单独写给它的关于你」。 */
  overrideOn: boolean;
  override: UserProfile;
  /** 勾上的 MCP 连接：这个 agent 能用哪些。 */
  mcpIds: string[];
  skillIds: string[];
  localMcpIds: string[];
}

export const NEW_AGENT_FORM: AgentForm = {
  name: "",
  color: "blue",
  persona: "",
  model: "",
  overrideOn: false,
  override: EMPTY_PROFILE,
  // 默认一个都不给
  mcpIds: [],
  skillIds: [],
  localMcpIds: [],
};

export function formFromDetail(d: AgentDetail): AgentForm {
  return {
    name: d.name,
    color: d.color,
    persona: d.persona,
    model: d.model ? `${d.model.providerId}::${d.model.model}` : "",
    overrideOn: d.profileOverride !== null,
    override: d.profileOverride ?? EMPTY_PROFILE,
    mcpIds: d.mcpIds,
    skillIds: d.skillIds ?? [],
    localMcpIds: d.localMcpIds ?? [],
  };
}

/** 表单 → 接口的请求体。没选模型（或名字空）返回 null，保存按钮不能点。 */
export function formToRequest(f: AgentForm): UpdateAgentRequest | null {
  const model = parseModelChoice(f.model);
  const name = f.name.trim();
  if (!model || !name) return null;
  return {
    name,
    color: f.color,
    persona: f.persona.trim(),
    model,
    // 开关关着就是用默认的；开着就整份用这三项（可以都空着）。
    profileOverride: f.overrideOn
      ? {
          name: f.override.name.trim(),
          background: f.override.background.trim(),
          preferences: f.override.preferences.trim(),
        }
      : null,
    mcpIds: f.mcpIds,
    skillIds: f.skillIds,
    localMcpIds: f.localMcpIds,
  };
}

/** 勾选 / 取消一个 MCP。 */
export function toggleMcpId(ids: string[], id: string, on: boolean): string[] {
  return on ? (ids.includes(id) ? ids : [...ids, id]) : ids.filter((x) => x !== id);
}

/**
 * 模型下拉的选项：测试通过的 Provider 下的模型，标上是哪个 Provider。
 * 这个 agent 现在用的模型如果不在里面（Provider 连不上了、模型被删了），也放进去，标「当前」，免得一打开就被换掉。
 */
export function modelOptions(
  providers: ProviderView[],
  current: string,
): { value: string; label: string }[] {
  const options = modelChoices(providers).map((c) => ({
    value: c.value,
    label: `${c.label}（${c.provider}）`,
  }));
  const picked = parseModelChoice(current);
  if (picked && !options.some((o) => o.value === current)) {
    const provider = providers.find((p) => p.id === picked.providerId);
    options.unshift({
      value: current,
      label: `${picked.model}（${provider ? `${provider.name}，当前不可用` : "Provider 已删除"}）`,
    });
  }
  return options;
}
