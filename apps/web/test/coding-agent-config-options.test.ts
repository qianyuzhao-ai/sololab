import type { SessionConfigOption } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  applyConfigChoicesToTemplate,
  collapseModelMenuEntries,
  findCurrentSelectOption,
  flattenSelectOptions,
  formatModeOption,
  formatThoughtLevelLabel,
  matchDefaultPermissionMode,
  mergeDefaultPermissionChoices,
  partitionConfigOptions,
  pendingConfigOverrides,
  pendingLegacyModeOverride,
  sortThoughtLevelOptions,
} from "../src/lib/coding/agent-config-options.ts";

const sampleOptions: SessionConfigOption[] = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "gemini-4-neon",
    options: [
      {
        group: "google",
        name: "Gemini",
        options: [
          { value: "gemini-4-neon", name: "Gemini 4 Neon" },
          { value: "gemini-4-carbon", name: "Gemini 4 Carbon" },
        ],
      },
      {
        group: "anthropic",
        name: "Claude",
        options: [{ value: "claude-opus-5.5", name: "Claude Opus 5.5" }],
      },
    ],
  },
  {
    id: "thought_level",
    name: "Thought Level",
    category: "thought_level",
    type: "select",
    currentValue: "high",
    options: [
      { value: "low", name: "Low" },
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
      { value: "xhigh", name: "Extra High" },
    ],
  },
  {
    id: "mode",
    name: "Mode",
    category: "mode",
    type: "select",
    currentValue: "default",
    options: [
      { value: "default", name: "Default" },
      { value: "accept-edits", name: "Accept Edits" },
      { value: "auto", name: "Auto" },
      { value: "plan", name: "Plan" },
    ],
  },
  {
    id: "fast_mode",
    name: "快速响应",
    type: "boolean",
    currentValue: false,
  },
];

describe("ACP configOptions 辅助函数", () => {
  it("按 category 分拣出 model、thoughtLevel、mode 和额外配置项", () => {
    const parts = partitionConfigOptions(sampleOptions);
    expect(parts.model?.id).toBe("model");
    expect(parts.thoughtLevel?.id).toBe("thought_level");
    expect(parts.mode?.id).toBe("mode");
    expect(parts.modeFromLegacy).toBe(false);
    expect(parts.extras.map((e) => e.id)).toEqual(["fast_mode"]);
    expect(flattenSelectOptions(parts.model?.options ?? [])).toHaveLength(3);
    expect(findCurrentSelectOption(parts.model)?.name).toBe("Gemini 4 Neon");
  });

  it("没有 mode configOption 时回退到 legacy SessionModeState", () => {
    const parts = partitionConfigOptions([], {
      currentModeId: "plan",
      availableModes: [
        { id: "default", name: "Default" },
        { id: "plan", name: "Plan" },
      ],
    });
    expect(parts.modeFromLegacy).toBe(true);
    expect(parts.mode?.currentValue).toBe("plan");
  });

  it("格式化思考等级与模式文案", () => {
    expect(formatThoughtLevelLabel({ value: "off", name: "Off" })).toBe("关闭");
    expect(formatThoughtLevelLabel({ value: "xhigh", name: "Extra High" })).toBe("极高");
    expect(formatThoughtLevelLabel({ value: "custom-lv", name: "Custom" })).toBe("Custom");
    expect(
      sortThoughtLevelOptions([
        { value: "max", name: "Max" },
        { value: "off", name: "Off" },
        { value: "high", name: "High" },
      ]).map((o) => o.value),
    ).toEqual(["off", "high", "max"]);
    expect(formatModeOption({ value: "accept-edits", name: "Accept Edits" })).toEqual({
      label: "Accept Edits",
      description: "自动写文件，执行命令前仍需确认",
    });
    expect(formatModeOption({ value: "custom-mode", name: "自定义模式" }).label).toBe("自定义模式");
  });

  it("只计算合法且与当前值不同的项目偏好覆盖", () => {
    const overrides = pendingConfigOverrides(sampleOptions, {
      model: "claude-opus-5.5",
      thought_level: "high", // 与当前一致，跳过
      mode: "nonexistent", // 不在选项中，跳过
      fast_mode: true,
    });
    expect(overrides).toEqual([
      { configId: "model", value: "claude-opus-5.5" },
      { configId: "fast_mode", value: true },
    ]);
  });

  it("草稿模板叠加偏好时只应用合法值并同步 legacy modes", () => {
    const applied = applyConfigChoicesToTemplate(
      {
        configOptions: sampleOptions,
        modes: {
          currentModeId: "default",
          availableModes: [
            { id: "default", name: "Default" },
            { id: "plan", name: "Plan" },
          ],
        },
      },
      {
        model: "claude-opus-5.5",
        mode: "plan",
        thought_level: "invalid",
        fast_mode: true,
      },
    );
    const parts = partitionConfigOptions(applied.configOptions, applied.modes);
    expect(parts.model?.currentValue).toBe("claude-opus-5.5");
    // 未记录 claude-opus-5.5 的思考档位时，不借用 gemini-4-neon 的 thought_level。
    expect(parts.thoughtLevel).toBeUndefined();
    expect(parts.mode?.currentValue).toBe("plan");
    expect(applied.modes?.currentModeId).toBe("plan");
  });

  it("当模式不在 configOptions 中时计算 legacy setMode 覆盖", () => {
    const modes = {
      currentModeId: "default",
      availableModes: [
        { id: "default", name: "Default" },
        { id: "auto", name: "Auto" },
      ],
    };
    expect(pendingLegacyModeOverride(modes, [], { mode: "auto" })).toBe("auto");
    expect(pendingLegacyModeOverride(modes, [], { mode: "default" })).toBeUndefined();
    expect(pendingLegacyModeOverride(modes, sampleOptions, { mode: "auto" })).toBeUndefined();
  });

  it("按当前选中模型切换思考强度范围（不支持思考的模型隐藏该项）", () => {
    const template = {
      configOptions: sampleOptions,
      thoughtLevelByModel: {
        "gemini-4-neon": {
          id: "thought_level",
          name: "思考等级",
          category: "thought_level" as const,
          type: "select" as const,
          currentValue: "high",
          options: [
            { value: "low", name: "Low" },
            { value: "medium", name: "Medium" },
            { value: "high", name: "High" },
            { value: "xhigh", name: "Extra High" },
          ],
        },
        "claude-opus-5.5": {
          id: "thought_level",
          name: "思考等级",
          category: "thought_level" as const,
          type: "select" as const,
          currentValue: "high",
          options: [
            { value: "low", name: "Low" },
            { value: "medium", name: "Medium" },
            { value: "high", name: "High" },
          ],
        },
        "gemini-4-flash": null,
      },
    };

    // 切到只有 3 档的模型时，即使旧偏好是 xhigh，也回落到该模型合法默认值且只显示 3 档。
    const threeStop = applyConfigChoicesToTemplate(template, {
      model: "claude-opus-5.5",
      thought_level: "xhigh",
    });
    const threeParts = partitionConfigOptions(threeStop.configOptions);
    expect(threeParts.thoughtLevel?.options).toHaveLength(3);
    expect(threeParts.thoughtLevel?.currentValue).toBe("high");

    const noThought = applyConfigChoicesToTemplate(
      {
        ...template,
        thoughtLevelByModel: {
          ...template.thoughtLevelByModel,
          "claude-opus-5.5": null,
        },
      },
      {
        model: "claude-opus-5.5",
        thought_level: "high",
      },
    );
    expect(partitionConfigOptions(noThought.configOptions).thoughtLevel).toBeUndefined();
  });

  it("把多个 Orchestrator (X) 模型合并为一个二级菜单，保留原位置与变体顺序", () => {
    const entries = collapseModelMenuEntries([
      { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
      { value: "orch-neon", name: "Orchestrator (Neon)" },
      { value: "orch-carbon", name: "Orchestrator (Carbon)" },
      { value: "orch-argon", name: "Orchestrator (Argon)" },
      { value: "claude-opus-5.5", name: "Claude Opus 5.5" },
    ]);

    expect(entries).toHaveLength(3);
    expect(entries[0]).toEqual({
      kind: "option",
      option: { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
    });
    expect(entries[1]).toEqual({
      kind: "submenu",
      key: "orchestrator-group",
      label: "Orchestrator",
      options: [
        { option: { value: "orch-neon", name: "Orchestrator (Neon)" }, variantLabel: "Neon" },
        { option: { value: "orch-carbon", name: "Orchestrator (Carbon)" }, variantLabel: "Carbon" },
        { option: { value: "orch-argon", name: "Orchestrator (Argon)" }, variantLabel: "Argon" },
      ],
    });
    expect(entries[2]).toEqual({
      kind: "option",
      option: { value: "claude-opus-5.5", name: "Claude Opus 5.5" },
    });
  });

  it("按全局默认权限匹配不同 ACP Agent 的原生模式 ID", () => {
    const claudeModes = [
      { value: "default", name: "Default" },
      { value: "acceptEdits", name: "Accept Edits" },
      { value: "bypassPermissions", name: "Bypass Permissions" },
      { value: "plan", name: "Plan" },
    ];
    expect(matchDefaultPermissionMode(claudeModes, "agent")).toBeUndefined();
    expect(matchDefaultPermissionMode(claudeModes, "default")).toBe("default");
    expect(matchDefaultPermissionMode(claudeModes, "accept-edits")).toBe("acceptEdits");
    expect(matchDefaultPermissionMode(claudeModes, "auto")).toBe("bypassPermissions");
    expect(matchDefaultPermissionMode(claudeModes, "plan")).toBe("plan");

    const grokModes = [
      { value: "default", name: "default" },
      { value: "auto", name: "always-approve" },
      { value: "plan", name: "plan" },
      { value: "ask", name: "ask" },
    ];
    expect(matchDefaultPermissionMode(grokModes, "auto")).toBe("auto");
    // Grok 不支持 accept-edits 时不误升权为 auto
    expect(matchDefaultPermissionMode(grokModes, "accept-edits")).toBeUndefined();
  });

  it("合并默认权限时：全局默认优先于旧项目残留模式，草稿手动切换优先于全局默认", () => {
    const template = { configOptions: sampleOptions };
    // 全局设为 auto：覆盖旧项目里保存的 default，保留模型等其他偏好
    const mergedGlobal = mergeDefaultPermissionChoices(
      template,
      { model: "claude-opus-5.5", mode: "default" },
      "auto",
    );
    expect(mergedGlobal).toEqual({ model: "claude-opus-5.5", mode: "auto" });

    // 本次草稿手动切了 plan：以本次手动选择为准
    const mergedDraft = mergeDefaultPermissionChoices(
      template,
      { model: "claude-opus-5.5", mode: "default" },
      "auto",
      "plan",
    );
    expect(mergedDraft).toEqual({ model: "claude-opus-5.5", mode: "plan" });

    // 全局设为 agent：沿用项目级已保存模式
    const mergedAgent = mergeDefaultPermissionChoices(
      template,
      { model: "claude-opus-5.5", mode: "accept-edits" },
      "agent",
    );
    expect(mergedAgent).toEqual({ model: "claude-opus-5.5", mode: "accept-edits" });
  });
});
