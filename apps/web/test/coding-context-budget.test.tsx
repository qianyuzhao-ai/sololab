// @vitest-environment jsdom
import type {
  ContextBudgetSnapshot,
  McpProbeResult,
  McpSnapshot,
  SkillsSnapshot,
} from "@sololab/desktop/api";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CodingPluginsView } from "../src/pages/coding/coding-plugins-page.tsx";
import { ContextBudgetSettingsView } from "../src/pages/settings/context-budget-settings-page.tsx";
import { McpSettingsView } from "../src/pages/settings/mcp-settings-page.tsx";

const MOCK_MCP_SNAPSHOT: McpSnapshot = {
  builtins: [
    {
      id: "sololab_notes",
      enabled: true,
      running: true,
      preferredPort: 47822,
      url: "http://127.0.0.1:47822/mcp",
    },
  ],
  externals: [
    {
      id: "ext-github",
      name: "github",
      description: "GitHub MCP",
      enabled: true,
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
      env: [],
      createdAt: "2026-12-06T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    },
  ],
};

const MOCK_PROBES: Record<string, McpProbeResult> = {
  sololab_notes: {
    ok: true,
    latencyMs: 12,
    estimatedTokens: 620,
    tools: [
      { name: "notes_list", description: "列出笔记页面", estimatedTokens: 220 },
      { name: "notes_read", description: "读取单页笔记", estimatedTokens: 400 },
    ],
  },
};

const MOCK_SKILLS_SNAPSHOT: SkillsSnapshot = {
  globalDir: "~/.agents/skills",
  globalDirExists: true,
  skills: [
    {
      id: "global:release-check",
      dirName: "release-check",
      name: "release-check",
      description: "发版前检查",
      dirPath: "~/.agents/skills/release-check",
      skillFilePath: "~/.agents/skills/release-check/SKILL.md",
      isSymlink: false,
      enabled: true,
      extraFileCount: 1,
      updatedAt: "2026-12-06T00:00:00.000Z",
      indexTokens: 48,
      fullTokens: 740,
    },
    {
      id: "global:huge-skill",
      dirName: "huge-skill",
      name: "huge-skill",
      description: "超限测试技能",
      dirPath: "~/.agents/skills/huge-skill",
      skillFilePath: "~/.agents/skills/huge-skill/SKILL.md",
      isSymlink: false,
      enabled: true,
      extraFileCount: 0,
      updatedAt: "2026-12-06T00:00:00.000Z",
      indexTokens: 92,
      fullTokens: 1200,
    },
    {
      id: "global:off-skill",
      dirName: "off-skill",
      name: "off-skill",
      description: "停用技能",
      dirPath: "~/.agents/skills/off-skill",
      skillFilePath: "~/.agents/skills/off-skill/SKILL.md",
      isSymlink: false,
      enabled: false,
      extraFileCount: 0,
      updatedAt: "2026-12-06T00:00:00.000Z",
      indexTokens: 35,
      fullTokens: 420,
    },
  ],
};

const MOCK_CONTEXT_BUDGET: ContextBudgetSnapshot = {
  generatedAt: "2026-12-06T00:00:00.000Z",
  projectPath: "/Users/hugo/Developer/sololab",
  referenceBudgetTokens: 20_000,
  rulesBudgetTokens: 10_000,
  extensionsBudgetTokens: 20_000,
  totalBudgetTokens: 30_000,
  totalEstimatedTokens: 2_620,
  rules: {
    totalTokens: 1_200,
    projectTokens: 1_000,
    globalTokens: 200,
    enabledCount: 2,
    items: [
      {
        id: "sololab:memory",
        name: "SoloLab 全局常驻记忆",
        kind: "sololab-memory",
        sourceLabel: "SoloLab 记忆",
        enabled: true,
        summary: "已启用 2/2 条常驻记忆",
        chars: 300,
        maxChars: 4_000,
        maxTokens: 10_000,
        truncated: false,
        itemCount: 2,
        tokens: 200,
      },
      {
        id: "file:agents",
        name: "AGENTS.md",
        kind: "project-rule",
        sourceLabel: "当前项目",
        enabled: true,
        path: "/Users/hugo/Developer/sololab/AGENTS.md",
        summary: "项目协作规范",
        chars: 2_000,
        tokens: 1_000,
      },
    ],
  },
  skills: {
    totalTokens: 800,
    budgetTokens: 19_380,
    overheadTokens: 140,
    untruncatedIndexTokens: 140,
    enabledFullTokens: 1_940,
    usedChars: 5_900,
    maxChars: 6_000,
    totalCount: 3,
    enabledCount: 2,
    includedCount: 1,
    truncatedCount: 1,
    items: [
      {
        id: "global:release-check",
        name: "release-check",
        dirName: "release-check",
        description: "发版前检查",
        skillFilePath: "~/.agents/skills/release-check/SKILL.md",
        enabled: true,
        included: true,
        truncated: false,
        deduplicated: false,
        isSymlink: false,
        extraFileCount: 1,
        indexTokens: 48,
        fullTokens: 740,
      },
      {
        id: "global:huge-skill",
        name: "huge-skill",
        dirName: "huge-skill",
        description: "超限测试技能",
        skillFilePath: "~/.agents/skills/huge-skill/SKILL.md",
        enabled: true,
        included: false,
        truncated: true,
        deduplicated: false,
        isSymlink: false,
        extraFileCount: 0,
        indexTokens: 92,
        fullTokens: 1_200,
      },
      {
        id: "global:off-skill",
        name: "off-skill",
        dirName: "off-skill",
        description: "停用技能",
        skillFilePath: "~/.agents/skills/off-skill/SKILL.md",
        enabled: false,
        included: false,
        truncated: false,
        deduplicated: false,
        isSymlink: false,
        extraFileCount: 0,
        indexTokens: 35,
        fullTokens: 420,
      },
    ],
  },
  mcp: {
    totalTokens: 620,
    enabledServerCount: 2,
    probedEnabledServerCount: 1,
    unprobedEnabledServerCount: 1,
    totalToolCount: 2,
    servers: [
      {
        key: "sololab_notes",
        id: "sololab_notes",
        name: "笔记",
        source: "builtin",
        builtinId: "sololab_notes",
        transport: "http",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 2,
        tokens: 620,
        instructionsTokens: 40,
        tools: MOCK_PROBES.sololab_notes?.tools ?? [],
      },
      {
        key: "ext:ext-github",
        id: "ext-github",
        name: "github",
        source: "external",
        transport: "stdio",
        enabled: true,
        running: true,
        probed: false,
        toolCount: 0,
        tokens: 0,
        instructionsTokens: 0,
        tools: [],
      },
    ],
  },
};

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((btn) =>
    btn.textContent?.includes(text),
  );
}

describe("CodingPluginsView 上下文占用与单条 Token 标注", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      const mounted = root;
      await act(async () => {
        mounted.unmount();
      });
      root = null;
    }
    container.remove();
  });

  it("在「上下文占用」Tab 展示 10K/20K 进度条、待检测提醒、三类明细展开、嵌套工具排行与操作回调", async () => {
    const onProbeAll = vi.fn();
    const onToggleBuiltin = vi.fn();
    const onToggleSkill = vi.fn();
    const onOpenMemorySettings = vi.fn();
    const onRevealPath = vi.fn();
    const onClearProject = vi.fn();

    root = createRoot(container);
    await act(async () => {
      root?.render(
        <CodingPluginsView
          initialTab="context"
          snapshot={MOCK_MCP_SNAPSHOT}
          initialProbes={MOCK_PROBES}
          skillsSnapshot={MOCK_SKILLS_SNAPSHOT}
          contextBudgetSnapshot={MOCK_CONTEXT_BUDGET}
          onProbeAllEnabledMcps={onProbeAll}
          onToggleBuiltin={onToggleBuiltin}
          onToggleSkill={onToggleSkill}
          onOpenMemorySettings={onOpenMemorySettings}
          onRevealSkillPath={onRevealPath}
          onClearProject={onClearProject}
        />,
      );
    });

    // 进度条与总估算显示（10K / 20K / 30K）
    const progressBars = container.querySelectorAll('[role="progressbar"]');
    expect(progressBars).toHaveLength(2);
    expect(container.textContent).toContain("~2,620 / 30,000 tokens");
    expect(container.textContent).toContain("~1,200 / 10,000 tokens (12.0%)");
    expect(container.textContent).toContain("~1,420 / 20,000 tokens (7.1%)");
    expect(container.textContent).toContain("项目：sololab");
    expect(container.textContent).toContain("本项目规则 ~1,000 tokens");
    expect(container.textContent).toContain("全局规则与记忆 ~200 tokens");

    // 因 MOCK_CONTEXT_BUDGET.skills.truncatedCount === 1，展示自动略过提示
    expect(container.textContent).toContain("上下文定制项占用偏高");
    expect(container.textContent).toContain("已自动略过靠后的 1 个 Skill");

    const clearProjectBtn = findButtonByText(container, "切回全局");
    expect(clearProjectBtn).toBeDefined();
    await act(async () => {
      clearProjectBtn?.click();
    });
    expect(onClearProject).toHaveBeenCalledTimes(1);

    // 待检测 MCP 提示与批量检测回调
    expect(container.textContent).toContain("还有 1 个已启用的 MCP 尚未检测工具定义");
    const probeAllBtn = findButtonByText(container, "检测全部已启用 MCP");
    expect(probeAllBtn).toBeDefined();
    await act(async () => {
      probeAllBtn?.click();
    });
    expect(onProbeAll).toHaveBeenCalledTimes(1);

    // MCP 明细默认展开，点击「笔记」服务行展开工具级 Token 明细
    expect(container.textContent).toContain("2 个工具");
    expect(container.textContent).toContain("待检测");
    const notesRowBtn = findButtonByText(container, "笔记");
    expect(notesRowBtn).toBeDefined();
    await act(async () => {
      notesRowBtn?.click();
    });
    expect(container.textContent).toContain("notes_list");
    expect(container.textContent).toContain("notes_read");
    expect(container.textContent).toContain("~400");

    // 内联切换 MCP 开关
    const mcpSwitch = container.querySelector(
      'button[aria-label="启用 MCP 笔记"]',
    ) as HTMLButtonElement | null;
    expect(mcpSwitch).not.toBeNull();
    await act(async () => {
      mcpSwitch?.click();
    });
    expect(onToggleBuiltin).toHaveBeenCalledWith("sololab_notes", false);

    // 展开「规则与常驻记忆」明细，校验跳转记忆设置和 Finder 打开规则文件
    const expandRulesBtn = findButtonByText(container, "展开 2 项明细");
    expect(expandRulesBtn).toBeDefined();
    await act(async () => {
      expandRulesBtn?.click();
    });
    expect(container.textContent).toContain("SoloLab 全局常驻记忆");
    expect(container.textContent).toContain("AGENTS.md");

    const manageMemBtn = findButtonByText(container, "管理记忆");
    await act(async () => {
      manageMemBtn?.click();
    });
    expect(onOpenMemorySettings).toHaveBeenCalledTimes(1);

    const revealRuleBtn = container.querySelector(
      'button[aria-label="在 Finder 中显示 AGENTS.md"]',
    ) as HTMLButtonElement | null;
    await act(async () => {
      revealRuleBtn?.click();
    });
    expect(onRevealPath).toHaveBeenCalledWith("/Users/hugo/Developer/sololab/AGENTS.md");

    // 展开「Skills 渐进式索引」明细，校验截断徽标、未计入提示及开关回调
    const expandSkillsBtn = findButtonByText(container, "展开 2 项明细");
    expect(expandSkillsBtn).toBeDefined();
    await act(async () => {
      expandSkillsBtn?.click();
    });
    expect(container.textContent).toContain("/release-check");
    expect(container.textContent).toContain("超限已略过");
    expect(container.textContent).toContain("另有 1 个已停用 Skill 未计入");

    const skillSwitch = container.querySelector(
      'button[aria-label="启用 Skill release-check"]',
    ) as HTMLButtonElement | null;
    await act(async () => {
      skillSwitch?.click();
    });
    expect(onToggleSkill).toHaveBeenCalledWith(MOCK_SKILLS_SNAPSHOT.skills[0], false);
  });

  it("在 MCP 卡片摘要与 Skills 列表行展示单条 ~tokens 估算", async () => {
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <CodingPluginsView
          initialTab="mcp"
          snapshot={MOCK_MCP_SNAPSHOT}
          initialProbes={MOCK_PROBES}
          skillsSnapshot={MOCK_SKILLS_SNAPSHOT}
          contextBudgetSnapshot={MOCK_CONTEXT_BUDGET}
        />,
      );
    });
    expect(container.textContent).toContain("共 2 个工具 · ~620 tokens · 12ms");

    await act(async () => {
      root?.render(
        <CodingPluginsView
          key="skills"
          initialTab="skills"
          snapshot={MOCK_MCP_SNAPSHOT}
          initialProbes={MOCK_PROBES}
          skillsSnapshot={MOCK_SKILLS_SNAPSHOT}
          contextBudgetSnapshot={MOCK_CONTEXT_BUDGET}
        />,
      );
    });
    expect(container.textContent).toContain("~48");
    expect(container.textContent).toContain("~92");
  });

  it("支持全局不带项目模式、满载超限提醒及 tabRequest 自动切换 Tab", async () => {
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <CodingPluginsView
          initialTab="mcp"
          snapshot={MOCK_MCP_SNAPSHOT}
          initialProbes={MOCK_PROBES}
          skillsSnapshot={MOCK_SKILLS_SNAPSHOT}
          contextBudgetSnapshot={{
            ...MOCK_CONTEXT_BUDGET,
            projectPath: null,
            totalEstimatedTokens: 31_200,
            rules: {
              ...MOCK_CONTEXT_BUDGET.rules,
              totalTokens: 10_600,
              projectTokens: 0,
              globalTokens: 10_600,
            },
            mcp: {
              ...MOCK_CONTEXT_BUDGET.mcp,
              totalTokens: 20_600,
            },
            skills: {
              ...MOCK_CONTEXT_BUDGET.skills,
              totalTokens: 0,
              budgetTokens: 0,
              truncatedCount: 2,
            },
          }}
        />,
      );
    });
    expect(container.textContent).toContain("SoloLab 内置 MCP");

    await act(async () => {
      root?.render(
        <CodingPluginsView
          initialTab="mcp"
          tabRequest={{ tab: "context", nonce: 1 }}
          snapshot={MOCK_MCP_SNAPSHOT}
          initialProbes={MOCK_PROBES}
          skillsSnapshot={MOCK_SKILLS_SNAPSHOT}
          contextBudgetSnapshot={{
            ...MOCK_CONTEXT_BUDGET,
            projectPath: null,
            totalEstimatedTokens: 31_200,
            rules: {
              ...MOCK_CONTEXT_BUDGET.rules,
              totalTokens: 10_600,
              projectTokens: 0,
              globalTokens: 10_600,
            },
            mcp: {
              ...MOCK_CONTEXT_BUDGET.mcp,
              totalTokens: 20_600,
            },
            skills: {
              ...MOCK_CONTEXT_BUDGET.skills,
              totalTokens: 0,
              budgetTokens: 0,
              truncatedCount: 2,
            },
          }}
        />,
      );
    });
    expect(container.textContent).toContain("全局配置（不含项目规则）");
    expect(container.textContent).toContain("上下文定制项占用已超限");
    expect(container.textContent).toContain("已超 10K 上限");
    expect(container.textContent).toContain("已超 20K 上限");
  });

  it("在独立设置页 McpSettingsView（方案 A）与 ContextBudgetSettingsView 中只读展示 CLI MCP 与定位入口", async () => {
    const onRevealPath = vi.fn();
    const onOpenAgentSettings = vi.fn();

    const snapshotWithCli: McpSnapshot = {
      ...MOCK_MCP_SNAPSHOT,
      externals: [
        ...MOCK_MCP_SNAPSHOT.externals,
        {
          id: "ext-figma-dup",
          name: "figma_figma",
          description: "同名外部 Figma",
          enabled: true,
          transport: "http",
          url: "https://mcp.figma.com/mcp",
          headers: [],
          createdAt: "2026-12-10T00:00:00.000Z",
          updatedAt: "2026-12-10T00:00:00.000Z",
        },
      ],
      cliServers: [
        {
          id: "cli-figma",
          name: "figma_figma",
          presetId: "agy",
          presetIds: ["agy"],
          sourceLabel: "Antigravity · Plugin",
          scope: "plugin",
          pluginName: "figma",
          enabled: true,
          transport: "http",
          endpoint: "https://mcp.figma.com/mcp",
          url: "https://mcp.figma.com/mcp",
          configPath: "/Users/hugo/.gemini/config/plugins/figma/mcp_config.json",
          hasCliSchemaCache: true,
        },
      ],
      scannedAgents: [{ id: "agy", name: "Antigravity" }],
    };

    const probesWithCli: Record<string, McpProbeResult> = {
      ...MOCK_PROBES,
      "cli:cli-figma": {
        ok: true,
        latencyMs: 0,
        estimatedTokens: 5_400,
        tools: [
          { name: "get_design_context", description: "读取设计稿", estimatedTokens: 3_000 },
          { name: "use_figma", description: "执行插件脚本", estimatedTokens: 2_400 },
        ],
      },
    };

    root = createRoot(container);
    await act(async () => {
      root?.render(
        <McpSettingsView
          snapshot={snapshotWithCli}
          initialProbes={probesWithCli}
          onRevealPath={onRevealPath}
          onOpenAgentSettings={onOpenAgentSettings}
        />,
      );
    });

    // 方案 A 默认「全部」视图：同时展示内置、外部与只读 CLI MCP，并提示同名外部 MCP 跳过重复注入
    expect(container.textContent).toContain("全部 (4)");
    expect(container.textContent).toContain("CLI 智能体 (1)");
    expect(container.textContent).toContain("CLI 智能体 MCP · 只读发现");
    expect(container.textContent).toContain("扫描范围：Antigravity");
    expect(container.textContent).toContain("Antigravity · Plugin");
    expect(container.textContent).toContain("共 2 个工具 · ~5.4K tokens");
    expect(container.textContent).toContain("自动跳过重复注入");

    // CLI 卡片没有 Switch，点击「定位」按钮触发配置文件定位
    expect(container.querySelector('button[aria-label="启用 MCP figma_figma"]')).toBeNull();
    const revealButtons = Array.from(container.querySelectorAll("button")).filter((btn) =>
      btn.textContent?.includes("定位"),
    );
    expect(revealButtons.length).toBeGreaterThan(0);
    await act(async () => {
      revealButtons[revealButtons.length - 1]?.click();
    });
    expect(onRevealPath).toHaveBeenCalledWith(
      "/Users/hugo/.gemini/config/plugins/figma/mcp_config.json",
    );

    // 独立「上下文占用」设置页：CLI MCP 行展示只读徽标与「定位」按钮而非 Switch
    await act(async () => {
      root?.render(
        <ContextBudgetSettingsView
          snapshot={{
            ...MOCK_CONTEXT_BUDGET,
            mcp: {
              ...MOCK_CONTEXT_BUDGET.mcp,
              totalTokens: 6_020,
              servers: [
                ...MOCK_CONTEXT_BUDGET.mcp.servers,
                {
                  key: "cli:cli-figma",
                  id: "cli-figma",
                  name: "figma_figma",
                  source: "cli",
                  sourceLabel: "Antigravity · Plugin",
                  configPath: "/Users/hugo/.gemini/config/plugins/figma/mcp_config.json",
                  readOnly: true,
                  transport: "http",
                  enabled: true,
                  running: true,
                  probed: true,
                  toolCount: 2,
                  tokens: 5_400,
                  instructionsTokens: 0,
                  tools: probesWithCli["cli:cli-figma"]?.tools ?? [],
                },
              ],
            },
          }}
          onRevealPath={onRevealPath}
        />,
      );
    });

    expect(container.textContent).toContain("CLI · Antigravity · Plugin");
    expect(container.textContent).toContain("~5,400");
    expect(container.querySelector('button[aria-label="启用 MCP figma_figma"]')).toBeNull();
  });
});
