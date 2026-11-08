import type { ReasoningEffort, v2 } from "@sololab/codex-protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  describeFastTier,
  groupModels,
  parseModelId,
  readProjectModelChoice,
  resolveModelChoice,
  saveProjectModelChoice,
} from "../src/lib/coding/model-choice.ts";

function model(
  id: string,
  efforts: ReasoningEffort[],
  defaultEffort: ReasoningEffort,
  isDefault = false,
): v2.Model {
  return {
    id,
    model: id,
    displayName: id,
    description: `${id} 的说明`,
    hidden: false,
    isDefault,
    supportedReasoningEfforts: efforts.map((reasoningEffort) => ({
      reasoningEffort,
      description: "",
    })),
    defaultReasoningEffort: defaultEffort,
    serviceTiers: [{ id: "priority", name: "Fast", description: "2x speed, increased usage" }],
  } as unknown as v2.Model;
}

const sol = model("sol", ["low", "medium", "high", "xhigh"], "medium", true);
const luna = model("luna", ["low", "medium"], "low");
const models = [sol, luna];

describe("选哪个模型和思考等级", () => {
  it("什么都没有时用 Codex 的默认模型和它的默认思考等级", () => {
    expect(resolveModelChoice({ models, chosen: {}, remembered: {}, isNew: true })).toMatchObject({
      model: sol,
      effort: "medium",
    });
  });

  it("新会话沿用项目上次的选择", () => {
    const result = resolveModelChoice({
      models,
      chosen: {},
      remembered: { model: "luna", effort: "medium" },
      thread: { model: "sol", reasoningEffort: "high" },
      isNew: true,
    });
    expect(result).toMatchObject({ model: luna, effort: "medium" });
  });

  it("老会话用它自己的设置，不管项目上次选了什么", () => {
    const result = resolveModelChoice({
      models,
      chosen: {},
      remembered: { model: "luna", effort: "low" },
      thread: { model: "sol", reasoningEffort: "high" },
      isNew: false,
    });
    expect(result).toMatchObject({ model: sol, effort: "high" });
  });

  it("菜单里选的优先；只换模型时用新模型的默认思考等级", () => {
    const result = resolveModelChoice({
      models,
      chosen: { model: "luna" },
      remembered: {},
      thread: { model: "sol", reasoningEffort: "xhigh" },
      isNew: false,
    });
    expect(result).toMatchObject({ model: luna, effort: "low" });
  });

  it("只改思考等级时保留当前模型", () => {
    const result = resolveModelChoice({
      models,
      chosen: { effort: "xhigh" },
      remembered: {},
      thread: { model: "sol", reasoningEffort: "medium" },
      isNew: false,
    });
    expect(result).toMatchObject({ model: sol, effort: "xhigh" });
  });

  it("模型不支持的思考等级、已下架的模型都退回默认", () => {
    expect(
      resolveModelChoice({
        models,
        chosen: { model: "luna", effort: "xhigh" },
        remembered: {},
        isNew: true,
      }),
    ).toMatchObject({ model: luna, effort: "low" });
    expect(
      resolveModelChoice({
        models,
        chosen: {},
        remembered: { model: "gone", effort: "high" },
        isNew: true,
      }),
    ).toMatchObject({ model: sol, effort: "medium" });
  });
});

describe("按项目记住", () => {
  // 测试环境没有 localStorage，放一个最小的内存版。
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });

  it("存了能读回来，项目之间互不影响", () => {
    saveProjectModelChoice("/a", { model: "luna", effort: "low" });
    expect(readProjectModelChoice("/a")).toEqual({ model: "luna", effort: "low" });
    expect(readProjectModelChoice("/b")).toEqual({});
  });

  it("没有项目时不存不读；存坏了当没存", () => {
    saveProjectModelChoice(undefined, { model: "luna" });
    expect(readProjectModelChoice(undefined)).toEqual({});
    localStorage.setItem("sololab.coding.projectModel:/a", "{坏的");
    expect(readProjectModelChoice("/a")).toEqual({});
  });
});

describe("菜单外层放哪些模型", () => {
  const named = (id: string) => model(id, ["medium"], "medium");
  const list = [
    "gpt-6.1-sol",
    "gpt-6-astra",
    "gpt-6.1-terra",
    "gpt-6-sol",
    "gpt-6-luna",
    "gpt-5.6-sol",
    "gpt-5.6-terra",
    "gpt-5.6-luna",
  ].map(named);

  it("Sol、Astra、Terra、Luna 各取最新的一个，按这个顺序", () => {
    const { featured, more } = groupModels(list);
    expect(featured.map((m) => m.model)).toEqual([
      "gpt-6.1-sol",
      "gpt-6-astra",
      "gpt-6.1-terra",
      "gpt-6-luna",
    ]);
    expect(more.map((m) => m.model)).toEqual([
      "gpt-6-sol",
      "gpt-5.6-sol",
      "gpt-5.6-terra",
      "gpt-5.6-luna",
    ]);
  });

  it("版本号按数字比，不按字符串比", () => {
    const { featured } = groupModels(["gpt-6.9-sol", "gpt-6.10-sol"].map(named));
    expect(featured.map((m) => m.model)).toEqual(["gpt-6.10-sol"]);
  });

  it("一个系列都认不出时，外层退回列表的前四个", () => {
    const odd = ["a", "b", "c", "d", "e"].map(named);
    const { featured, more } = groupModels(odd);
    expect(featured.map((m) => m.model)).toEqual(["a", "b", "c", "d"]);
    expect(more.map((m) => m.model)).toEqual(["e"]);
  });

  it("认模型 id", () => {
    expect(parseModelId("gpt-6.1-sol")).toEqual({ series: "sol", version: [6, 1] });
    expect(parseModelId("o3")).toBeUndefined();
  });
});

describe("快速模式", () => {
  const slowOnly = { ...luna, serviceTiers: [] } as v2.Model;

  it("老会话跟随它自己的速度档", () => {
    const base = { models, chosen: {}, remembered: { fast: false }, thread: { model: "sol" } };
    expect(resolveModelChoice({ ...base, threadTier: "priority", isNew: false }).fast).toBe(true);
    expect(resolveModelChoice({ ...base, threadTier: "default", isNew: false }).fast).toBe(false);
  });

  it("新会话沿用项目上次的选择；没选过就跟随会话（也就是用户的 Codex 配置）", () => {
    const base = {
      models,
      chosen: {},
      thread: { model: "sol" },
      threadTier: "priority",
      isNew: true,
    };
    expect(resolveModelChoice({ ...base, remembered: { fast: false } }).fast).toBe(false);
    expect(resolveModelChoice({ ...base, remembered: {} }).fast).toBe(true);
  });

  it("菜单里选的优先；模型没有快速档时一律算标准速度", () => {
    const base = { remembered: {}, thread: { model: "sol" }, threadTier: "priority", isNew: false };
    expect(resolveModelChoice({ ...base, models, chosen: { fast: false } }).fast).toBe(false);
    const result = resolveModelChoice({
      ...base,
      models: [slowOnly],
      chosen: { fast: true },
    });
    expect(result.fast).toBe(false);
    expect(result.fastTier).toBeUndefined();
  });

  it("把 Codex 的英文说明变成短提示", () => {
    expect(
      describeFastTier({ id: "priority", name: "Fast", description: "2x speed, increased usage" }),
    ).toEqual({ short: "2x", detail: "2 倍速，会多耗额度", costly: true });
    expect(describeFastTier({ id: "priority", name: "Fast", description: "1.5x speed" })).toEqual({
      short: "1.5x",
      detail: "1.5 倍速",
      costly: false,
    });
  });
});
