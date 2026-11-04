/**
 * 引导流程里不依赖界面的逻辑。
 */
import type { OnboardingState, ProviderView } from "@sololab/protocol";

export const ONBOARDING_STEPS = ["欢迎", "模型", "关于你", "第一个 agent"];

export type OnboardingPath =
  | "/onboarding/welcome"
  | "/onboarding/provider"
  | "/onboarding/profile"
  | "/onboarding/agent";

/**
 * 没做完引导时该从哪一步开始：中途关掉网页，下次回来从缺的那一步接着走。
 * 什么都没有的新用户从欢迎页开始。「关于你」可以跳过，没填就再给一次机会。
 */
export function onboardingStart(state: OnboardingState): OnboardingPath {
  if (!state.hasProvider) return state.hasProfile ? "/onboarding/provider" : "/onboarding/welcome";
  if (!state.hasProfile) return "/onboarding/profile";
  return "/onboarding/agent";
}

/** 创建 agent 时能选的模型：只列测试连接成功过的 Provider 下的模型。 */
export function modelChoices(providers: ProviderView[]) {
  return providers
    .filter((p) => p.status === "ok" && p.models.length > 0)
    .flatMap((p) =>
      p.models.map((m) => ({
        value: `${p.id}::${m}`,
        label: m,
        provider: p.name,
        providerId: p.id,
      })),
    );
}

/** 默认选中的模型：默认 Provider 的默认模型；没有就选第一个能用的。 */
export function defaultModelChoice(providers: ProviderView[]): string {
  const choices = modelChoices(providers);
  const def = providers.find((p) => p.isDefault && p.status === "ok" && p.defaultModel);
  const preferred = def ? `${def.id}::${def.defaultModel}` : undefined;
  return choices.find((c) => c.value === preferred)?.value ?? choices[0]?.value ?? "";
}

/** 把下拉框的值拆回 Provider 和模型。 */
export function parseModelChoice(value: string): { providerId: string; model: string } | null {
  const i = value.indexOf("::");
  if (i <= 0 || i === value.length - 2) return null;
  return { providerId: value.slice(0, i), model: value.slice(i + 2) };
}
