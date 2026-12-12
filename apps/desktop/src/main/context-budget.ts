/**
 * 主进程上下文占用聚合服务：
 * - 汇总 SoloLab 常驻记忆（`<sololab_memory>`）、当前项目规则文件与本机常见全局规则文件的估算 Token；
 * - 按 `inspectSkillsPrompt` 完全一致的预算逻辑汇总 `~/.agents/skills/` 渐进式索引及完整文件 Token；
 * - 结合 `McpManager` 持久化探测缓存，汇总已启用内置/外部 MCP 工具定义占用的 Token。
 */
import type { Stats } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, isAbsolute, join, resolve } from "node:path";
import {
  type ContextBudgetSnapshot,
  type ContextMcpServerItem,
  type ContextRuleItem,
  type ContextSkillItem,
  EXTENSIONS_CONTEXT_BUDGET_TOKENS,
  RULES_CONTEXT_BUDGET_TOKENS,
  type RuleSourceKind,
  TOTAL_CONTEXT_BUDGET_TOKENS,
} from "../shared/context-budget.ts";
import type { BuiltinMcpId } from "../shared/mcp.ts";
import { inspectPinnedMemoryPrompt } from "../shared/memory.ts";
import { inspectSkillsPrompt } from "../shared/skills.ts";
import { estimateTokens } from "../shared/token-estimate.ts";
import { type MainMessageKey, mainIntlLocale, mt } from "./i18n/index.ts";
import type { McpManager } from "./mcp-manager.ts";
import type { MemoryStore } from "./memory-store.ts";
import type { SkillManager } from "./skill-manager.ts";

export type ContextBudgetServiceOptions = {
  mcpManager: McpManager;
  skillManager: SkillManager;
  memoryStore: MemoryStore;
  /** 可选：覆盖用户主目录，便于测试本机全局规则扫描。 */
  homeDir?: string;
};

const MAX_RULE_FILE_BYTES = 512 * 1024;
const MAX_RULES_PER_DIR = 50;
const MAX_RULE_WALK_DEPTH = 3;
const IGNORED_DIR_NAMES = new Set([".git", "node_modules", ".DS_Store"]);

const BUILTIN_LABEL_KEYS: Record<BuiltinMcpId, MainMessageKey> = {
  sololab_notes: "context.mcp.notes",
  sololab_memory: "context.mcp.memory",
  sololab_canvas: "context.mcp.canvas",
  sololab_browser: "context.mcp.browser",
};

type RuleFileTarget = {
  path: string;
  kind: RuleSourceKind;
  sourceLabel: string;
  displayName?: string;
};

async function safeStat(targetPath: string): Promise<Stats | null> {
  try {
    return await stat(targetPath);
  } catch {
    return null;
  }
}

function normalizeRealPathKey(realPath: string): string {
  // macOS 与 Windows 默认大小写不敏感，用小写作为去重键防止同一文件因大小写差异算两遍。
  if (process.platform === "darwin" || process.platform === "win32") {
    return realPath.toLowerCase();
  }
  return realPath;
}

/** 从规则文件（支持 YAML frontmatter）里提炼一行可读摘要，方便列表预览。 */
function extractRuleSummary(rawContent: string): string {
  const normalized = rawContent.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  let bodyStart = 0;

  if (lines[0]?.trimEnd() === "---") {
    for (let i = 1; i < lines.length; i += 1) {
      const trimmed = lines[i]?.trim();
      if (trimmed === "---" || trimmed === "...") {
        for (let j = 1; j < i; j += 1) {
          const fmLine = lines[j] ?? "";
          const match = /^description:\s*(.+)$/.exec(fmLine);
          const value = match?.[1]?.trim().replace(/^["']|["']$/g, "");
          if (value && value !== "|" && value !== ">") {
            return value.length > 140 ? `${value.slice(0, 139).trimEnd()}…` : value;
          }
        }
        bodyStart = i + 1;
        break;
      }
    }
  }

  for (let i = bodyStart; i < lines.length; i += 1) {
    const trimmed = lines[i]?.trim() ?? "";
    if (!trimmed) continue;
    if (trimmed.startsWith("#") || trimmed.startsWith("```") || trimmed === "---") continue;
    const cleaned = trimmed.replace(/^[-*+]\s+/, "").trim();
    if (!cleaned) continue;
    return cleaned.length > 140 ? `${cleaned.slice(0, 139).trimEnd()}…` : cleaned;
  }
  return "";
}

async function collectRuleFilesInDir(dirPath: string): Promise<string[]> {
  const dirStat = await safeStat(dirPath);
  if (!dirStat?.isDirectory()) return [];

  const collected: string[] = [];
  const visitedRealDirs = new Set<string>();
  const realRoot = await realpath(dirPath).catch(() => resolve(dirPath));
  visitedRealDirs.add(normalizeRealPathKey(realRoot));

  async function walk(currentDir: string, depth: number): Promise<void> {
    if (collected.length >= MAX_RULES_PER_DIR || depth > MAX_RULE_WALK_DEPTH) return;
    const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (collected.length >= MAX_RULES_PER_DIR) return;
      if (!entry.name || entry.name.startsWith(".") || IGNORED_DIR_NAMES.has(entry.name)) continue;

      const fullPath = join(currentDir, entry.name);
      const entryStat = await safeStat(fullPath);
      if (!entryStat) continue;

      if (entryStat.isDirectory()) {
        const realSubdir = await realpath(fullPath).catch(() => resolve(fullPath));
        const key = normalizeRealPathKey(realSubdir);
        if (visitedRealDirs.has(key)) continue;
        visitedRealDirs.add(key);
        await walk(fullPath, depth + 1);
      } else if (entryStat.isFile()) {
        const ext = extname(entry.name).toLowerCase();
        if (ext === ".md" || ext === ".mdc") {
          collected.push(fullPath);
        }
      }
    }
  }

  await walk(dirPath, 0);
  return collected;
}

async function collectPluginRuleTargets(homeDir: string): Promise<RuleFileTarget[]> {
  const pluginsRoot = join(homeDir, ".gemini", "config", "plugins");
  const rootStat = await safeStat(pluginsRoot);
  if (!rootStat?.isDirectory()) return [];

  const entries = await readdir(pluginsRoot, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const targets: RuleFileTarget[] = [];
  for (const entry of entries) {
    if (!entry.name || entry.name.startsWith(".")) continue;
    const rulesDir = join(pluginsRoot, entry.name, "rules");
    const files = await collectRuleFilesInDir(rulesDir);
    for (const filePath of files) {
      targets.push({
        path: filePath,
        kind: "global-rule",
        sourceLabel: `Antigravity · ${entry.name}`,
      });
    }
  }
  return targets;
}

export class ContextBudgetService {
  readonly #mcpManager: McpManager;
  readonly #skillManager: SkillManager;
  readonly #memoryStore: MemoryStore;
  readonly #homeDir: string;

  constructor(options: ContextBudgetServiceOptions) {
    this.#mcpManager = options.mcpManager;
    this.#skillManager = options.skillManager;
    this.#memoryStore = options.memoryStore;
    this.#homeDir = resolve(options.homeDir ?? homedir());
  }

  async snapshot(projectPath?: string): Promise<ContextBudgetSnapshot> {
    const normalizedProject = await this.#resolveValidProjectDir(projectPath);

    const [rulesSection, skillsSnapshot, mcpSnapshot] = await Promise.all([
      this.#collectRules(normalizedProject),
      this.#skillManager.snapshot(),
      this.#mcpManager.snapshot(normalizedProject ?? undefined),
    ]);

    const cachedProbes = mcpSnapshot.cachedProbes ?? {};
    const mcpServers: ContextMcpServerItem[] = [
      ...mcpSnapshot.builtins.map((builtin): ContextMcpServerItem => {
        const probe = cachedProbes[builtin.id];
        const tools = [...(probe?.tools ?? [])].sort(
          (a, b) => (b.estimatedTokens ?? 0) - (a.estimatedTokens ?? 0),
        );
        const tokens =
          probe?.estimatedTokens ??
          tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
        return {
          key: builtin.id,
          id: builtin.id,
          name: mt(BUILTIN_LABEL_KEYS[builtin.id]),
          source: "builtin",
          builtinId: builtin.id,
          transport: "http",
          enabled: builtin.enabled,
          running: builtin.running,
          probed: Boolean(probe?.ok),
          ...(probe?.probedAt ? { probedAt: probe.probedAt } : {}),
          toolCount: tools.length,
          tokens,
          instructionsTokens: probe?.instructionsTokens ?? 0,
          tools,
          ...(builtin.error ? { error: builtin.error } : {}),
        };
      }),
      ...mcpSnapshot.externals.map((external): ContextMcpServerItem => {
        const key = `ext:${external.id}`;
        const probe = cachedProbes[key];
        const tools = [...(probe?.tools ?? [])].sort(
          (a, b) => (b.estimatedTokens ?? 0) - (a.estimatedTokens ?? 0),
        );
        const tokens =
          probe?.estimatedTokens ??
          tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
        return {
          key,
          id: external.id,
          name: external.name,
          source: "external",
          transport: external.transport,
          enabled: external.enabled,
          running: external.enabled,
          probed: Boolean(probe?.ok),
          ...(probe?.probedAt ? { probedAt: probe.probedAt } : {}),
          toolCount: tools.length,
          tokens,
          instructionsTokens: probe?.instructionsTokens ?? 0,
          tools,
        };
      }),
      ...(mcpSnapshot.cliServers ?? []).map((cli): ContextMcpServerItem => {
        const key = `cli:${cli.id}`;
        const probe = cachedProbes[key];
        const tools = [...(probe?.tools ?? [])].sort(
          (a, b) => (b.estimatedTokens ?? 0) - (a.estimatedTokens ?? 0),
        );
        const tokens =
          probe?.estimatedTokens ??
          tools.reduce((sum, tool) => sum + (tool.estimatedTokens ?? 0), 0);
        return {
          key,
          id: cli.id,
          name: cli.name,
          source: "cli",
          sourceLabel: cli.sourceLabel,
          configPath: cli.configPath,
          readOnly: true,
          transport: cli.transport,
          enabled: cli.enabled,
          running: cli.enabled,
          probed: Boolean(probe?.ok),
          ...(probe?.probedAt ? { probedAt: probe.probedAt } : {}),
          toolCount: tools.length,
          tokens,
          instructionsTokens: probe?.instructionsTokens ?? 0,
          tools,
        };
      }),
    ];

    mcpServers.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      if (a.probed !== b.probed) return a.probed ? -1 : 1;
      if (b.tokens !== a.tokens) return b.tokens - a.tokens;
      return a.name.localeCompare(b.name, mainIntlLocale());
    });

    const enabledServers = mcpServers.filter((item) => item.enabled);
    const probedEnabledServers = enabledServers.filter((item) => item.probed);
    // 同名 MCP（例如同时配在 SoloLab External 与 CLI 原生配置中）建会话时只会注入一份，汇总预算时按名称去重避免重复扣减。
    const seenBudgetServerNames = new Set<string>();
    let mcpTotalTokens = 0;
    let mcpTotalTools = 0;
    for (const item of probedEnabledServers) {
      const dedupeKey = (item.builtinId ?? item.name).trim().toLowerCase();
      if (seenBudgetServerNames.has(dedupeKey)) continue;
      seenBudgetServerNames.add(dedupeKey);
      mcpTotalTokens += item.tokens;
      mcpTotalTools += item.toolCount;
    }

    // Skills 与 MCP 工具共享 20K tokens 上限；MCP 占满后超出的 Skill 自动略过。
    const availableSkillBudgetTokens = Math.max(
      0,
      EXTENSIONS_CONTEXT_BUDGET_TOKENS - mcpTotalTokens,
    );
    const skillsInspection = inspectSkillsPrompt(skillsSnapshot.skills, {
      maxTokens: availableSkillBudgetTokens,
    });
    const skillItems: ContextSkillItem[] = skillsInspection.items.map((item) => ({
      id: item.skill.id,
      name: item.skill.name,
      dirName: item.skill.dirName,
      description: item.skill.description,
      skillFilePath: item.skill.skillFilePath,
      enabled: item.skill.enabled,
      included: item.included,
      truncated: item.truncated,
      deduplicated: item.deduplicated,
      isSymlink: item.skill.isSymlink,
      extraFileCount: item.skill.extraFileCount,
      indexTokens: item.indexTokens,
      fullTokens: item.fullTokens,
    }));
    skillItems.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      if (a.included !== b.included) return a.included ? -1 : 1;
      if (b.indexTokens !== a.indexTokens) return b.indexTokens - a.indexTokens;
      return b.fullTokens - a.fullTokens;
    });

    const totalEstimatedTokens =
      rulesSection.totalTokens + skillsInspection.totalTokens + mcpTotalTokens;

    return {
      generatedAt: new Date().toISOString(),
      projectPath: normalizedProject,
      referenceBudgetTokens: EXTENSIONS_CONTEXT_BUDGET_TOKENS,
      rulesBudgetTokens: RULES_CONTEXT_BUDGET_TOKENS,
      extensionsBudgetTokens: EXTENSIONS_CONTEXT_BUDGET_TOKENS,
      totalBudgetTokens: TOTAL_CONTEXT_BUDGET_TOKENS,
      totalEstimatedTokens,
      rules: rulesSection,
      skills: {
        totalTokens: skillsInspection.totalTokens,
        budgetTokens: skillsInspection.budgetTokens,
        overheadTokens: skillsInspection.overheadTokens,
        untruncatedIndexTokens: skillsInspection.untruncatedIndexTokens,
        enabledFullTokens: skillsInspection.enabledFullTokens,
        usedChars: skillsInspection.usedChars,
        maxChars: skillsInspection.maxChars,
        totalCount: skillsInspection.totalCount,
        enabledCount: skillsInspection.enabledCount,
        includedCount: skillsInspection.includedCount,
        truncatedCount: skillsInspection.truncatedCount,
        items: skillItems,
      },
      mcp: {
        totalTokens: mcpTotalTokens,
        enabledServerCount: enabledServers.length,
        probedEnabledServerCount: probedEnabledServers.length,
        unprobedEnabledServerCount: enabledServers.length - probedEnabledServers.length,
        totalToolCount: mcpTotalTools,
        servers: mcpServers,
      },
    };
  }

  async #resolveValidProjectDir(projectPath?: string): Promise<string | null> {
    const trimmed = projectPath?.trim();
    if (!trimmed || !isAbsolute(trimmed)) return null;
    const resolved = resolve(trimmed);
    const info = await safeStat(resolved);
    return info?.isDirectory() ? resolved : null;
  }

  async #collectRules(projectPath: string | null): Promise<ContextBudgetSnapshot["rules"]> {
    const items: ContextRuleItem[] = [];

    const memorySettings = this.#memoryStore.getSettings();
    const pinnedMemories = this.#memoryStore.pinned();
    const memoryInspection = inspectPinnedMemoryPrompt(pinnedMemories, memorySettings.enabled);
    if (memoryInspection.pinnedCount > 0) {
      items.push({
        id: "sololab:memory",
        name: mt("context.memory.name"),
        kind: "sololab-memory",
        sourceLabel: mt("context.memory.source"),
        enabled: memorySettings.enabled,
        summary: memorySettings.enabled
          ? mt("context.memory.enabledSummary", {
              included: memoryInspection.includedCount,
              pinned: memoryInspection.pinnedCount,
            })
          : mt("context.memory.pausedSummary", { pinned: memoryInspection.pinnedCount }),
        chars: memoryInspection.chars,
        maxChars: memoryInspection.maxChars,
        maxTokens: memoryInspection.maxTokens,
        truncated: memoryInspection.truncated,
        itemCount: memoryInspection.pinnedCount,
        tokens: memoryInspection.tokens,
      });
    }

    const targets: RuleFileTarget[] = [];
    if (projectPath) {
      const currentProjectLabel = mt("context.rule.currentProject");
      const projectFiles: Array<[string, string]> = [
        ["AGENTS.md", currentProjectLabel],
        ["AGENTS.override.md", currentProjectLabel],
        ["CLAUDE.md", currentProjectLabel],
        ["CLAUDE.local.md", currentProjectLabel],
        ["GEMINI.md", currentProjectLabel],
        [".cursorrules", currentProjectLabel],
      ];
      for (const [relPath, sourceLabel] of projectFiles) {
        targets.push({
          path: join(projectPath, relPath),
          kind: "project-rule",
          sourceLabel,
        });
      }
      const projectRuleDirs: Array<[string, string]> = [
        [
          join(projectPath, ".claude", "rules"),
          mt("context.rule.currentProjectTool", { tool: "Claude" }),
        ],
        [
          join(projectPath, ".gemini", "rules"),
          mt("context.rule.currentProjectTool", { tool: "Gemini" }),
        ],
        [
          join(projectPath, ".agents", "rules"),
          mt("context.rule.currentProjectTool", { tool: "Agents" }),
        ],
        [
          join(projectPath, ".agent", "rules"),
          mt("context.rule.currentProjectTool", { tool: "Agent" }),
        ],
        [
          join(projectPath, ".cursor", "rules"),
          mt("context.rule.currentProjectTool", { tool: "Cursor" }),
        ],
      ];
      for (const [dirPath, sourceLabel] of projectRuleDirs) {
        const files = await collectRuleFilesInDir(dirPath);
        for (const filePath of files) {
          targets.push({ path: filePath, kind: "project-rule", sourceLabel });
        }
      }
    }

    const globalFiles: Array<[string, string]> = [
      [
        join(this.#homeDir, ".agents", "AGENTS.md"),
        mt("context.rule.globalTool", { tool: "Agents" }),
      ],
      [
        join(this.#homeDir, ".claude", "CLAUDE.md"),
        mt("context.rule.globalTool", { tool: "Claude" }),
      ],
      [
        join(this.#homeDir, ".codex", "AGENTS.md"),
        mt("context.rule.globalTool", { tool: "Codex" }),
      ],
      [
        join(this.#homeDir, ".codex", "AGENTS.override.md"),
        mt("context.rule.globalTool", { tool: "Codex" }),
      ],
      [
        join(this.#homeDir, ".gemini", "GEMINI.md"),
        mt("context.rule.globalTool", { tool: "Gemini" }),
      ],
      [
        join(this.#homeDir, ".pi", "agent", "AGENTS.md"),
        mt("context.rule.globalTool", { tool: "Pi" }),
      ],
    ];
    for (const [filePath, sourceLabel] of globalFiles) {
      targets.push({ path: filePath, kind: "global-rule", sourceLabel });
    }

    const globalRuleDirs: Array<[string, string]> = [
      [join(this.#homeDir, ".claude", "rules"), mt("context.rule.globalTool", { tool: "Claude" })],
      [join(this.#homeDir, ".gemini", "rules"), mt("context.rule.globalTool", { tool: "Gemini" })],
      [
        join(this.#homeDir, ".gemini", "antigravity", "rules"),
        mt("context.rule.globalTool", { tool: "Antigravity" }),
      ],
      [join(this.#homeDir, ".agents", "rules"), mt("context.rule.globalTool", { tool: "Agents" })],
    ];
    for (const [dirPath, sourceLabel] of globalRuleDirs) {
      const files = await collectRuleFilesInDir(dirPath);
      for (const filePath of files) {
        targets.push({ path: filePath, kind: "global-rule", sourceLabel });
      }
    }

    const pluginRuleTargets = await collectPluginRuleTargets(this.#homeDir);
    targets.push(...pluginRuleTargets);

    const seenRealFiles = new Set<string>();
    for (const target of targets) {
      const fileStat = await safeStat(target.path);
      if (!fileStat?.isFile() || fileStat.size > MAX_RULE_FILE_BYTES) continue;

      const realFile = await realpath(target.path).catch(() => resolve(target.path));
      const dedupeKey = normalizeRealPathKey(realFile);
      if (seenRealFiles.has(dedupeKey)) continue;
      seenRealFiles.add(dedupeKey);

      let rawContent: string;
      try {
        rawContent = await readFile(target.path, "utf8");
      } catch {
        continue;
      }

      const trimmed = rawContent.trim();
      const tokens = trimmed ? estimateTokens(rawContent) : 0;
      const summary = extractRuleSummary(rawContent);

      items.push({
        id: `file:${dedupeKey}`,
        name: target.displayName ?? basename(target.path),
        kind: target.kind,
        sourceLabel: target.sourceLabel,
        enabled: true,
        path: target.path,
        summary,
        chars: rawContent.length,
        tokens,
      });
    }

    items.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      if (projectPath) {
        const aIsProj = a.kind === "project-rule";
        const bIsProj = b.kind === "project-rule";
        if (aIsProj !== bIsProj) return aIsProj ? -1 : 1;
      }
      if (b.tokens !== a.tokens) return b.tokens - a.tokens;
      return a.name.localeCompare(b.name, mainIntlLocale());
    });

    const enabledItems = items.filter((item) => item.enabled);
    const totalTokens = enabledItems.reduce((sum, item) => sum + item.tokens, 0);
    const projectTokens = enabledItems
      .filter((item) => item.kind === "project-rule")
      .reduce((sum, item) => sum + item.tokens, 0);
    const globalTokens = Math.max(0, totalTokens - projectTokens);

    return {
      totalTokens,
      projectTokens,
      globalTokens,
      enabledCount: enabledItems.length,
      items,
    };
  }
}
