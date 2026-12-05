import type { SessionConfigOption } from "@sololab/desktop/api";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyConfigChoicesToTemplate,
  collapseModelMenuEntries,
  extractConfigChoicesFromState,
  findCurrentSelectOption,
  flattenSelectOptions,
  formatModeOption,
  formatThoughtLevelLabel,
  MAX_SESSION_CONFIG_ENTRIES,
  matchDefaultPermissionMode,
  mergeDefaultPermissionChoices,
  partitionConfigOptions,
  pendingConfigOverrides,
  pendingLegacyModeOverride,
  readSessionConfigChoices,
  removeSessionConfigChoices,
  resolveSessionRestoreChoices,
  SESSION_CONFIG_STORAGE_KEY,
  saveSessionConfigChoices,
  sortThoughtLevelOptions,
  syncSessionConfigChoices,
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

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key) {
      return store.get(key) ?? null;
    },
    key(index) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key) {
      store.delete(key);
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
  };
}

describe("session config persistence and sync", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("extractConfigChoicesFromState 提取 configOptions 与 legacy modes", () => {
    const withConfigMode = extractConfigChoicesFromState({
      configOptions: sampleOptions,
      modes: {
        currentModeId: "default",
        availableModes: [
          { id: "default", name: "Default" },
          { id: "auto", name: "Auto" },
        ],
      },
    });
    expect(withConfigMode).toEqual({
      model: "gemini-4-neon",
      thought_level: "high",
      mode: "default",
      fast_mode: false,
    });

    const withLegacyModeOnly = extractConfigChoicesFromState({
      configOptions: sampleOptions.filter((option) => option.id !== "mode"),
      modes: {
        currentModeId: "auto",
        availableModes: [
          { id: "default", name: "Default" },
          { id: "auto", name: "Auto" },
        ],
      },
    });
    expect(withLegacyModeOnly).toEqual({
      model: "gemini-4-neon",
      thought_level: "high",
      fast_mode: false,
      mode: "auto",
    });
  });

  it("按会话保存、删除并按上限淘汰最旧会话配置", () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);

    saveSessionConfigChoices("agy", "s-1", { model: "orchestrator-neon", mode: "auto" });
    saveSessionConfigChoices("agy", "s-2", { model: "gemini-4-carbon", mode: "default" });
    expect(readSessionConfigChoices("agy", "s-1")).toEqual({
      model: "orchestrator-neon",
      mode: "auto",
    });
    expect(readSessionConfigChoices("agy", "s-2")).toEqual({
      model: "gemini-4-carbon",
      mode: "default",
    });

    removeSessionConfigChoices("agy", "s-1");
    expect(readSessionConfigChoices("agy", "s-1")).toEqual({});

    for (let i = 0; i < MAX_SESSION_CONFIG_ENTRIES + 5; i += 1) {
      saveSessionConfigChoices("agy", `batch-${i}`, { model: `model-${i}` });
    }
    const raw = JSON.parse(storage.getItem(SESSION_CONFIG_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    expect(Object.keys(raw).length).toBe(MAX_SESSION_CONFIG_ENTRIES);
    expect(readSessionConfigChoices("agy", `batch-${MAX_SESSION_CONFIG_ENTRIES + 4}`)).toEqual({
      model: `model-${MAX_SESSION_CONFIG_ENTRIES + 4}`,
    });
  });

  it("resolveSessionRestoreChoices 优先使用会话记录并用旧快照兜底", () => {
    vi.stubGlobal("localStorage", createMemoryStorage());

    // 升级后旧会话暂无独立记录时，直接沿用旧快照里的模型与权限模式
    expect(
      resolveSessionRestoreChoices("agy", "legacy-session", {
        configOptions: sampleOptions,
      }),
    ).toEqual({
      model: "gemini-4-neon",
      thought_level: "high",
      mode: "default",
      fast_mode: false,
    });

    // 一旦写入会话配置记录，覆盖快照中的旧值
    saveSessionConfigChoices("agy", "legacy-session", {
      model: "orchestrator-neon",
      mode: "auto",
    });
    expect(
      resolveSessionRestoreChoices("agy", "legacy-session", {
        configOptions: sampleOptions,
      }),
    ).toEqual({
      model: "orchestrator-neon",
      thought_level: "high",
      mode: "auto",
      fast_mode: false,
    });
  });

  it("syncSessionConfigChoices 先切模型再按更新后的选项同步思考等级与权限模式", async () => {
    const modeOption: SessionConfigOption = {
      id: "mode",
      name: "权限模式",
      category: "mode",
      type: "select",
      currentValue: "default",
      options: [
        { value: "default", name: "Default" },
        { value: "auto", name: "Auto" },
      ],
    };
    let serverOptions: SessionConfigOption[] = [
      {
        id: "model",
        name: "模型",
        category: "model",
        type: "select",
        currentValue: "gemini-4-carbon",
        options: [
          { value: "gemini-4-carbon", name: "Gemini 4 Carbon" },
          { value: "orchestrator-neon", name: "Orchestrator (Neon)" },
        ],
      },
      modeOption,
    ];

    const calls: Array<[string, string | boolean]> = [];
    const result = await syncSessionConfigChoices({
      configOptions: serverOptions,
      desired: {
        model: "orchestrator-neon",
        thought_level: "high",
        mode: "auto",
      },
      setConfigOption: async (configId, value) => {
        calls.push([configId, value]);
        if (configId === "model" && value === "orchestrator-neon") {
          // 模拟切模型后服务端新增返回该模型支持的 thought_level 选项
          serverOptions = [
            {
              id: "model",
              name: "模型",
              category: "model",
              type: "select",
              currentValue: "orchestrator-neon",
              options: [
                { value: "gemini-4-carbon", name: "Gemini 4 Carbon" },
                { value: "orchestrator-neon", name: "Orchestrator (Neon)" },
              ],
            },
            {
              id: "thought_level",
              name: "思考等级",
              category: "thought_level",
              type: "select",
              currentValue: "medium",
              options: [
                { value: "medium", name: "Medium" },
                { value: "high", name: "High" },
              ],
            },
            modeOption,
          ];
        } else {
          serverOptions = serverOptions.map((option) =>
            option.id === configId
              ? ({ ...option, currentValue: value } as SessionConfigOption)
              : option,
          );
        }
        return { configOptions: serverOptions };
      },
    });

    expect(calls).toEqual([
      ["model", "orchestrator-neon"],
      ["thought_level", "high"],
      ["mode", "auto"],
    ]);
    expect(extractConfigChoicesFromState({ configOptions: result.configOptions })).toEqual({
      model: "orchestrator-neon",
      thought_level: "high",
      mode: "auto",
    });
  });

  it("syncSessionConfigChoices 单项失败不阻断后续选项及 legacy setMode", async () => {
    let serverOptions: SessionConfigOption[] = sampleOptions.filter(
      (option) => option.id !== "mode",
    );
    const modeCalls: string[] = [];

    const result = await syncSessionConfigChoices({
      configOptions: serverOptions,
      modes: {
        currentModeId: "default",
        availableModes: [
          { id: "default", name: "Default" },
          { id: "auto", name: "Auto" },
        ],
      },
      desired: {
        model: "claude-opus-5.5",
        thought_level: "low",
        mode: "auto",
      },
      setConfigOption: async (configId, value) => {
        if (configId === "thought_level") {
          throw new Error("rejected");
        }
        serverOptions = serverOptions.map((option) =>
          option.id === configId
            ? ({ ...option, currentValue: value } as SessionConfigOption)
            : option,
        );
        return { configOptions: serverOptions };
      },
      setMode: async (modeId) => {
        modeCalls.push(modeId);
      },
    });

    expect(modeCalls).toEqual(["auto"]);
    expect(result.modes?.currentModeId).toBe("auto");
    expect(extractConfigChoicesFromState(result).model).toBe("claude-opus-5.5");
  });
});
