/**
 * 多 ACP Agent 预设管理、配置持久化与本机 CLI 可用性探测。
 *
 * 合规红线：
 * - 只拉起用户本机已安装、未修改的官方 CLI（默认 `agy acp`）；
 * - 绝不读取、提取或转发任何 OAuth token；
 * - Finder/Dock 启动的 Electron 进程 PATH 可能缺 `~/.local/bin` 和 `/opt/homebrew/bin`，
 *   查找可执行文件时把这些常见路径一并纳入兜底搜索。
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";
import type {
  AgentConfig,
  AgentConfigInput,
  AgentConfigSnapshot,
  AgentPreset,
  AgentPresetId,
  AgentProbeResult,
} from "../shared/agent.ts";
import { mt } from "./i18n/index.ts";

export const DEFAULT_AGY_PRESET: AgentPreset = {
  id: "agy",
  name: "Antigravity CLI",
  get description() {
    return mt("agent.preset.agy.desc");
  },
  command: "agy",
  args: ["acp"],
  loginCommand: "agy acp --login",
  versionArgs: ["--version"],
};

export const BUILTIN_AGENT_PRESETS: readonly AgentPreset[] = [
  DEFAULT_AGY_PRESET,
  {
    id: "grok",
    name: "Grok Build",
    get description() {
      return mt("agent.preset.grok.desc");
    },
    command: "grok",
    args: ["agent", "stdio"],
    loginCommand: "grok login",
    versionArgs: ["--version"],
  },
  {
    id: "codex",
    name: "Codex",
    get description() {
      return mt("agent.preset.codex.desc");
    },
    command: "codex",
    args: [],
    loginCommand: "codex login",
    versionArgs: ["--version"],
  },
  {
    id: "claude",
    name: "Claude Code ACP",
    get description() {
      return mt("agent.preset.claude.desc");
    },
    command: "claude-code-acp",
    args: [],
    loginCommand: "claude login",
    versionArgs: ["--version"],
  },
  {
    id: "pi",
    name: "Pi Coding Agent",
    get description() {
      return mt("agent.preset.pi.desc");
    },
    command: "pi",
    args: [],
    loginCommand: "pi auth login",
    versionArgs: ["--version"],
  },
  {
    id: "custom",
    get name() {
      return mt("agent.preset.custom.name");
    },
    get description() {
      return mt("agent.preset.custom.desc");
    },
    command: "",
    args: [],
    loginCommand: "",
    versionArgs: ["--version"],
  },
] as const;

const presetIdSchema = z.enum(["agy", "grok", "codex", "claude", "pi", "custom"]);

const overrideSchema = z.object({
  command: z.string().trim().max(512).optional(),
  args: z.array(z.string().max(1024)).max(64).optional(),
});

const customSchema = z.object({
  command: z.string().trim().max(512).default(""),
  args: z.array(z.string().max(1024)).max(64).default([]),
  env: z.record(z.string().min(1).max(128), z.string().max(4096)).optional(),
  loginCommand: z.string().trim().max(512).optional(),
});

const configSchema = z.object({
  activePresetId: presetIdSchema.default("agy"),
  enabledPresetIds: z.array(presetIdSchema).max(16).optional(),
  overrides: z
    .object({
      agy: overrideSchema.optional(),
      grok: overrideSchema.optional(),
      codex: overrideSchema.optional(),
      claude: overrideSchema.optional(),
      pi: overrideSchema.optional(),
    })
    .optional(),
  custom: customSchema.default({ command: "", args: [] }),
});

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  activePresetId: "agy",
  enabledPresetIds: ["agy"],
  custom: { command: "", args: [] },
};

/** 归一化已启用列表：去重，且保证默认 Agent（activePresetId）一定处于启用状态。 */
export function normalizeEnabledPresetIds(
  activePresetId: AgentPresetId,
  enabledPresetIds?: readonly AgentPresetId[],
): AgentPresetId[] {
  const seen = new Set<AgentPresetId>();
  const result: AgentPresetId[] = [];
  for (const id of enabledPresetIds ?? []) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  if (!seen.has(activePresetId)) {
    result.unshift(activePresetId);
  }
  return result;
}

const PROBE_TIMEOUT_MS = 4000;

/** 常见本机 CLI 安装目录，用于兜底补足非登录 shell 的 PATH。 */
export function defaultExtraBinDirs(home = homedir()): string[] {
  return [
    join(home, ".local", "bin"),
    join(home, ".grok", "bin"),
    join(home, ".pi", "agent", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    join(home, ".npm-global", "bin"),
    join(home, ".volta", "bin"),
    join(home, ".bun", "bin"),
    join(home, "Library", "pnpm"),
    join(home, "Library", "pnpm", "bin"),
    join(home, ".cargo", "bin"),
  ];
}

/** 构造合并后的 PATH 字符串，保留现有顺序并把缺失的兜底目录补到后面。 */
export function buildAugmentedPath(
  currentPath: string | undefined = process.env.PATH,
  extraDirs: readonly string[] = defaultExtraBinDirs(),
): string {
  const seen = new Set<string>();
  const parts = [...(currentPath ?? "").split(":"), ...extraDirs].filter(
    (entry) => entry && !seen.has(entry) && seen.add(entry),
  );
  return parts.join(":");
}

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析命令在本机的绝对路径：
 * - 支持 `~/` 前缀和绝对路径；
 * - 否则按当前 PATH + 常见兜底目录（含 `~/.local/bin`）依次查找可执行文件。
 */
export async function resolveBinaryPath(
  command: string,
  options: { envPath?: string; home?: string; extraDirs?: readonly string[] } = {},
): Promise<string | null> {
  const trimmed = command.trim();
  if (!trimmed) return null;

  const home = options.home ?? homedir();
  const expanded = trimmed.startsWith("~/") ? join(home, trimmed.slice(2)) : trimmed;
  if (isAbsolute(expanded) || expanded.includes("/")) {
    return (await isExecutable(expanded)) ? expanded : null;
  }

  const extraDirs = options.extraDirs ?? defaultExtraBinDirs(home);
  const dirs = buildAugmentedPath(options.envPath ?? process.env.PATH, extraDirs).split(":");
  for (const dir of dirs) {
    if (!dir) continue;
    const candidate = join(dir, expanded);
    if (await isExecutable(candidate)) return candidate;
  }
  return null;
}

/** 合并配置与预设，得到实际生效的预设列表。 */
export function resolvePresets(config: AgentConfig): AgentPreset[] {
  return BUILTIN_AGENT_PRESETS.map((preset) => {
    if (preset.id === "custom") {
      return {
        ...preset,
        command: config.custom.command,
        args: [...config.custom.args],
        loginCommand: config.custom.loginCommand ?? "",
      };
    }
    const override = config.overrides?.[preset.id];
    return {
      ...preset,
      command: override?.command?.trim() || preset.command,
      args: override?.args ? [...override.args] : [...preset.args],
    };
  });
}

export type ResolvedAgentLaunch = {
  preset: AgentPreset;
  bin: string;
  args: string[];
  env: NodeJS.ProcessEnv;
};

export type AgentConfigStoreOptions = {
  /** 测试用：替换环境变量读取。 */
  env?: () => NodeJS.ProcessEnv;
  /** 测试用：替换 home 目录。 */
  home?: string;
  /** 测试用：替换额外搜索目录。 */
  extraDirs?: readonly string[];
};

export class AgentConfigStore {
  readonly #file: string;
  readonly #options: AgentConfigStoreOptions;
  #writes: Promise<void> = Promise.resolve();

  constructor(file: string, options: AgentConfigStoreOptions = {}) {
    this.#file = file;
    this.#options = options;
  }

  async load(): Promise<AgentConfigSnapshot> {
    const config = await this.#readConfig();
    return this.#snapshot(config);
  }

  async save(input: AgentConfigInput | unknown): Promise<AgentConfigSnapshot> {
    let saved!: AgentConfig;
    const run = this.#writes.then(async () => {
      const current = await this.#readConfig();
      const raw = typeof input === "object" && input !== null ? (input as AgentConfigInput) : {};
      const activePresetId = raw.activePresetId ?? current.activePresetId;
      const merged = {
        activePresetId,
        enabledPresetIds:
          raw.enabledPresetIds !== undefined
            ? raw.enabledPresetIds
            : raw.activePresetId !== undefined && raw.activePresetId !== current.activePresetId
              ? current.enabledPresetIds.includes(raw.activePresetId)
                ? current.enabledPresetIds
                : [...current.enabledPresetIds, raw.activePresetId]
              : current.enabledPresetIds,
        overrides:
          raw.overrides !== undefined
            ? { ...current.overrides, ...raw.overrides }
            : current.overrides,
        custom: raw.custom !== undefined ? { ...current.custom, ...raw.custom } : current.custom,
      };
      const parsed = configSchema.safeParse(merged);
      if (!parsed.success) {
        throw new Error(mt("agent.config.invalidFormat"));
      }
      const normalizedEnabled = normalizeEnabledPresetIds(
        parsed.data.activePresetId,
        parsed.data.enabledPresetIds,
      );
      if (normalizedEnabled.includes("custom") && !parsed.data.custom.command.trim()) {
        throw new Error(mt("agent.config.customCommandRequired"));
      }
      saved = {
        ...parsed.data,
        enabledPresetIds: normalizedEnabled,
      };
      await mkdir(dirname(this.#file), { recursive: true });
      const temp = `${this.#file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(saved, null, 2), { mode: 0o600 });
      await rename(temp, this.#file);
    });
    this.#writes = run.catch(() => {});
    await run;
    return this.#snapshot(saved);
  }

  /** 探测指定（或当前选中）预设的 CLI 是否存在并读取版本信息。 */
  async probe(presetId?: AgentPresetId): Promise<AgentProbeResult> {
    const snapshot = await this.load();
    const targetId = presetId ?? snapshot.config.activePresetId;
    const preset = snapshot.presets.find((item) => item.id === targetId) ?? DEFAULT_AGY_PRESET;
    const env = this.#env();
    const resolvedPath = await resolveBinaryPath(preset.command, {
      envPath: env.PATH,
      home: this.#options.home,
      extraDirs: this.#options.extraDirs,
    });
    if (!resolvedPath) {
      return {
        presetId: preset.id,
        command: preset.command,
        args: preset.args,
        installed: false,
        resolvedPath: null,
        version: null,
        loginCommand: preset.loginCommand,
        error: preset.command
          ? mt("agent.probe.notFound", { command: preset.command })
          : mt("agent.probe.customNotConfigured"),
      };
    }

    const versionArgs = preset.versionArgs ?? ["--version"];
    const version = await this.#readVersion(resolvedPath, versionArgs, env);
    return {
      presetId: preset.id,
      command: preset.command,
      args: preset.args,
      installed: true,
      resolvedPath,
      version,
      loginCommand: preset.loginCommand,
    };
  }

  /** 解析指定（或默认）预设的 ACP 启动参数（带补全后的 PATH 和自定义 env）。 */
  async resolveLaunch(presetId?: AgentPresetId): Promise<ResolvedAgentLaunch> {
    const snapshot = await this.load();
    const preset = presetId
      ? (snapshot.presets.find((item) => item.id === presetId) ?? snapshot.activePreset)
      : snapshot.activePreset;
    if (!preset.command.trim()) {
      throw new Error(mt("agent.launch.commandMissing"));
    }
    const baseEnv = this.#env();
    const augmentedPath = buildAugmentedPath(
      baseEnv.PATH,
      this.#options.extraDirs ?? defaultExtraBinDirs(this.#options.home),
    );
    const resolvedPath = await resolveBinaryPath(preset.command, {
      envPath: augmentedPath,
      home: this.#options.home,
      extraDirs: this.#options.extraDirs,
    });
    if (!resolvedPath) {
      throw new Error(
        mt("agent.launch.binaryNotFound", { name: preset.name, command: preset.command }),
      );
    }
    const extraEnv = preset.id === "custom" ? snapshot.config.custom.env : undefined;
    return {
      preset,
      bin: resolvedPath,
      args: [...preset.args],
      env: {
        ...baseEnv,
        ...extraEnv,
        PATH: augmentedPath,
      },
    };
  }

  #env(): NodeJS.ProcessEnv {
    return this.#options.env ? this.#options.env() : process.env;
  }

  #snapshot(config: AgentConfig): AgentConfigSnapshot {
    const presets = resolvePresets(config);
    const activePreset =
      presets.find((item) => item.id === config.activePresetId) ?? DEFAULT_AGY_PRESET;
    const enabledPresets = config.enabledPresetIds
      .map((id) => presets.find((item) => item.id === id))
      .filter((item): item is AgentPreset => item !== undefined);
    return {
      config,
      presets,
      activePreset,
      enabledPresets: enabledPresets.length > 0 ? enabledPresets : [activePreset],
    };
  }

  async #readConfig(): Promise<AgentConfig> {
    try {
      const rawJson: unknown = JSON.parse(await readFile(this.#file, "utf8"));
      if (rawJson && typeof rawJson === "object" && !Array.isArray(rawJson)) {
        const record = rawJson as Record<string, unknown>;
        if (record.activePresetId === "gemini") record.activePresetId = "agy";
        if (Array.isArray(record.enabledPresetIds)) {
          record.enabledPresetIds = record.enabledPresetIds.filter((id) => id !== "gemini");
        }
        if (
          record.overrides &&
          typeof record.overrides === "object" &&
          !Array.isArray(record.overrides)
        ) {
          const overrides = record.overrides as Record<string, unknown>;
          delete overrides.gemini;
          // 清理旧版曾指向第三方 codex-acp 的残留覆写，统一改走内置 Codex 桥接。
          const codexOverride = overrides.codex;
          if (
            codexOverride &&
            typeof codexOverride === "object" &&
            !Array.isArray(codexOverride) &&
            typeof (codexOverride as Record<string, unknown>).command === "string" &&
            (codexOverride as Record<string, unknown>).command === "codex-acp"
          ) {
            delete overrides.codex;
          }
        }
      }
      const parsed = configSchema.safeParse(rawJson);
      if (!parsed.success) return DEFAULT_AGENT_CONFIG;
      return {
        ...parsed.data,
        enabledPresetIds: normalizeEnabledPresetIds(
          parsed.data.activePresetId,
          parsed.data.enabledPresetIds,
        ),
      };
    } catch {
      return DEFAULT_AGENT_CONFIG;
    }
  }

  async #readVersion(bin: string, args: string[], env: NodeJS.ProcessEnv): Promise<string | null> {
    if (args.length === 0) return null;
    const output = await new Promise<string | null>((resolve) => {
      execFile(
        bin,
        args,
        {
          timeout: PROBE_TIMEOUT_MS,
          env: {
            ...env,
            PATH: buildAugmentedPath(
              env.PATH,
              this.#options.extraDirs ?? defaultExtraBinDirs(this.#options.home),
            ),
          },
        },
        (error, stdout, stderr) => {
          if (error) {
            resolve(null);
            return;
          }
          const line = (stdout || stderr)
            .split(/\r?\n/)
            .map((item) => item.trim())
            .find(Boolean);
          resolve(line ?? null);
        },
      );
    });
    return output;
  }
}
