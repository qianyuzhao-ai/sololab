import type { ProviderView } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import {
  defaultModelChoice,
  modelChoices,
  onboardingStart,
  parseModelChoice,
} from "../src/lib/onboarding.ts";

const state = (hasProvider: boolean, hasProfile: boolean) => ({
  hasProvider,
  hasProfile,
  primaryAgentId: null,
});

describe("从哪一步开始", () => {
  it("什么都没有的新用户 → 欢迎页", () => {
    expect(onboardingStart(state(false, false))).toBe("/onboarding/welcome");
  });
  it("填过关于你、没接模型 → 接模型", () => {
    expect(onboardingStart(state(false, true))).toBe("/onboarding/provider");
  });
  it("接了模型、没填关于你 → 关于你（可以再跳过）", () => {
    expect(onboardingStart(state(true, false))).toBe("/onboarding/profile");
  });
  it("都有了，只差 agent → 创建 agent", () => {
    expect(onboardingStart(state(true, true))).toBe("/onboarding/agent");
  });
});

const provider = (over: Partial<ProviderView>): ProviderView => ({
  id: "p1",
  kind: "deepseek",
  name: "DeepSeek",
  baseUrl: null,
  keyHint: "sk-…abcd",
  models: ["deepseek-chat", "deepseek-reasoner"],
  defaultModel: "deepseek-reasoner",
  isDefault: true,
  status: "ok",
  lastError: null,
  createdAt: 1,
  ...over,
});

describe("能选的模型", () => {
  it("只列测试成功的 Provider", () => {
    const list = [provider({}), provider({ id: "p2", status: "failed", isDefault: false })];
    expect(modelChoices(list).map((c) => c.value)).toEqual([
      "p1::deepseek-chat",
      "p1::deepseek-reasoner",
    ]);
  });

  it("默认选默认 Provider 的默认模型", () => {
    expect(defaultModelChoice([provider({})])).toBe("p1::deepseek-reasoner");
  });

  it("没有能用的就是空", () => {
    expect(defaultModelChoice([provider({ status: "failed" })])).toBe("");
  });

  it("下拉框的值拆得回来，模型名里带冒号也行", () => {
    expect(parseModelChoice("p1::org/model:free")).toEqual({
      providerId: "p1",
      model: "org/model:free",
    });
    expect(parseModelChoice("bad")).toBeNull();
  });
});
