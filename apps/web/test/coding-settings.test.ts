import { describe, expect, it } from "vitest";
import {
  ADAPTED_AGENT_PRESET_IDS,
  buildAgentConfigInput,
  formatArgsInput,
  isAdaptedAgentPreset,
  parseArgsInput,
} from "../src/pages/settings/coding-settings-page.tsx";

describe("Coding ACP Agent 设置辅助函数", () => {
  it("支持参数拆分与含空格参数格式化", () => {
    expect(parseArgsInput("acp --sandbox workspace")).toEqual(["acp", "--sandbox", "workspace"]);
    expect(parseArgsInput('acp --dir "/tmp/my dir"')).toEqual(["acp", "--dir", "/tmp/my dir"]);
    expect(parseArgsInput("   ")).toEqual([]);
    expect(formatArgsInput(["acp", "--dir", "/tmp/my dir"])).toBe('acp --dir "/tmp/my dir"');
  });

  it("构造保存载荷时清理空白并省略空的登录引导命令", () => {
    expect(
      buildAgentConfigInput({
        presetId: "agy",
        customCommand: "  my-agent  ",
        customArgs: " --acp ",
        customLoginCommand: "   ",
      }),
    ).toEqual({
      activePresetId: "agy",
      enabledPresetIds: ["agy"],
      custom: {
        command: "my-agent",
        args: ["--acp"],
      },
    });

    expect(
      buildAgentConfigInput({
        presetId: "custom",
        enabledPresetIds: ["agy", "grok"],
        customCommand: "agy",
        customArgs: "acp",
        customLoginCommand: "agy acp --login",
      }),
    ).toEqual({
      activePresetId: "custom",
      enabledPresetIds: ["custom", "agy", "grok"],
      custom: {
        command: "agy",
        args: ["acp"],
        loginCommand: "agy acp --login",
      },
    });
  });

  it("仅展示已适配的 ACP Agent 预设，过滤未适配的 claude/custom", () => {
    expect(ADAPTED_AGENT_PRESET_IDS).toEqual(["agy", "grok", "codex", "pi"]);
    expect(isAdaptedAgentPreset("agy")).toBe(true);
    expect(isAdaptedAgentPreset("grok")).toBe(true);
    expect(isAdaptedAgentPreset("codex")).toBe(true);
    expect(isAdaptedAgentPreset("pi")).toBe(true);
    expect(isAdaptedAgentPreset("claude")).toBe(false);
    expect(isAdaptedAgentPreset("custom")).toBe(false);
  });
});
