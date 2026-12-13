import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AgentConfigStore,
  buildAugmentedPath,
  resolveBinaryPath,
} from "../src/main/agent-config.ts";

function makeFakeCli(dir: string, name: string, versionText: string): string {
  const binPath = join(dir, name);
  writeFileSync(binPath, `#!/bin/sh\necho "${versionText}"\n`);
  chmodSync(binPath, 0o755);
  return binPath;
}

describe("AgentConfigStore & PATH 解析", () => {
  it("默认预设为 agy acp，并包含 grok/codex/claude/pi/custom", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-cfg-"));
    const store = new AgentConfigStore(join(dir, "agent-config.json"));
    const snapshot = await store.load();
    expect(snapshot.config.activePresetId).toBe("agy");
    expect(snapshot.config.enabledPresetIds).toEqual(["agy"]);
    expect(snapshot.activePreset.command).toBe("agy");
    expect(snapshot.activePreset.args).toEqual(["acp"]);
    expect(snapshot.activePreset.loginCommand).toBe("agy acp --login");
    expect(snapshot.presets.map((p) => p.id)).toEqual([
      "agy",
      "grok",
      "codex",
      "claude",
      "pi",
      "custom",
    ]);
    const grok = snapshot.presets.find((p) => p.id === "grok");
    expect(grok?.command).toBe("grok");
    expect(grok?.args).toEqual(["agent", "stdio"]);
    expect(grok?.loginCommand).toBe("grok login");
    const codex = snapshot.presets.find((p) => p.id === "codex");
    expect(codex?.command).toBe("codex");
    expect(codex?.args).toEqual([]);
    expect(codex?.loginCommand).toBe("codex login");
    const piPreset = snapshot.presets.find((p) => p.id === "pi");
    expect(piPreset?.command).toBe("pi");
    expect(piPreset?.args).toEqual([]);
    expect(piPreset?.loginCommand).toBe("pi auth login");
  });

  it("支持同时启用多个预设并自动包含默认预设", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-multi-cfg-"));
    const store = new AgentConfigStore(join(dir, "agent-config.json"));
    const saved = await store.save({
      activePresetId: "agy",
      enabledPresetIds: ["grok", "agy", "grok"],
    });
    expect(saved.config.enabledPresetIds).toEqual(["grok", "agy"]);
    expect(saved.enabledPresets.map((p) => p.id)).toEqual(["grok", "agy"]);

    const autoIncluded = await store.save({
      activePresetId: "grok",
      enabledPresetIds: ["agy"],
    });
    expect(autoIncluded.config.enabledPresetIds).toEqual(["grok", "agy"]);
  });

  it("在非登录 shell 缺 PATH 时，也能在 ~/.local/bin 下找到可执行文件并探测版本", async () => {
    const home = mkdtempSync(join(tmpdir(), "sololab-fake-home-"));
    const localBin = join(home, ".local", "bin");
    const cfgDir = mkdtempSync(join(tmpdir(), "sololab-agent-cfg-"));
    // 创建假的 ~/.local/bin/agy
    const { mkdirSync } = await import("node:fs");
    mkdirSync(localBin, { recursive: true });
    const agyBin = makeFakeCli(localBin, "agy", "1.5.23");

    const found = await resolveBinaryPath("agy", { envPath: "/usr/bin:/bin", home });
    expect(found).toBe(agyBin);

    const piBinDir = join(home, ".pi", "agent", "bin");
    mkdirSync(piBinDir, { recursive: true });
    const piBin = makeFakeCli(piBinDir, "pi", "1.8.0");
    const foundPi = await resolveBinaryPath("pi", { envPath: "/usr/bin:/bin", home });
    expect(foundPi).toBe(piBin);

    const store = new AgentConfigStore(join(cfgDir, "agent-config.json"), {
      home,
      env: () => ({ PATH: "/usr/bin:/bin" }),
    });
    const probe = await store.probe("agy");
    expect(probe.installed).toBe(true);
    expect(probe.resolvedPath).toBe(agyBin);
    expect(probe.version).toBe("1.5.23");

    const piProbe = await store.probe("pi");
    expect(piProbe.installed).toBe(true);
    expect(piProbe.resolvedPath).toBe(piBin);
    expect(piProbe.version).toBe("1.8.0");

    const launch = await store.resolveLaunch();
    expect(launch.bin).toBe(agyBin);
    expect(launch.args).toEqual(["acp"]);
    expect(launch.env.PATH).toContain(localBin);
  });

  it("支持保存并切换预设、覆盖参数和自定义命令", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-cfg-"));
    const fakeBinDir = join(dir, "bin");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(fakeBinDir, { recursive: true });
    const customBin = makeFakeCli(fakeBinDir, "my-acp", "my-acp 0.9.0");

    const store = new AgentConfigStore(join(dir, "agent-config.json"), {
      env: () => ({ PATH: fakeBinDir }),
      extraDirs: [],
    });

    // 自定义命令为空时拒绝切到 custom
    await expect(store.save({ activePresetId: "custom" })).rejects.toThrow("必须填写命令");

    const updated = await store.save({
      activePresetId: "custom",
      custom: {
        command: customBin,
        args: ["--stdio"],
        env: { FOO: "bar" },
        loginCommand: "my-acp login",
      },
    });
    expect(updated.activePreset.id).toBe("custom");
    expect(updated.activePreset.command).toBe(customBin);
    expect(updated.activePreset.loginCommand).toBe("my-acp login");

    const launch = await store.resolveLaunch();
    expect(launch.bin).toBe(customBin);
    expect(launch.args).toEqual(["--stdio"]);
    expect(launch.env.FOO).toBe("bar");

    // 持久化重读一致
    const reloaded = new AgentConfigStore(join(dir, "agent-config.json"), {
      env: () => ({ PATH: fakeBinDir }),
      extraDirs: [],
    });
    expect((await reloaded.load()).activePreset.command).toBe(customBin);
  });

  it("buildAugmentedPath 保留顺序并去重", () => {
    expect(buildAugmentedPath("/a:/b", ["/b", "/c"])).toBe("/a:/b:/c");
  });
});
