import type {
  ContextBudgetSnapshot,
  McpProbeResult,
  McpSnapshot,
  SkillsSnapshot,
} from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ContextBudgetSettingsView } from "./context-budget-settings-page.tsx";
import { McpSettingsView } from "./mcp-settings-page.tsx";
import { SkillsSettingsView } from "./skills-settings-page.tsx";

const meta: Meta<typeof McpSettingsView> = {
  title: "Settings/ExtensionsMcpPage",
  component: McpSettingsView,
  parameters: {
    layout: "padded",
  },
};

export default meta;
type Story = StoryObj<typeof McpSettingsView>;

const MOCK_SNAPSHOT: McpSnapshot = {
  builtins: [
    {
      id: "sololab_notes",
      enabled: true,
      running: true,
      preferredPort: 47822,
      url: "http://127.0.0.1:47822/mcp",
    },
    {
      id: "sololab_memory",
      enabled: true,
      running: true,
      preferredPort: 47824,
      url: "http://127.0.0.1:47824/mcp",
    },
    {
      id: "sololab_canvas",
      enabled: true,
      running: true,
      preferredPort: 47826,
      url: "http://127.0.0.1:47826/mcp",
    },
    {
      id: "sololab_browser",
      enabled: true,
      running: true,
      preferredPort: 47828,
      url: "http://127.0.0.1:47828/mcp",
    },
  ],
  externals: [
    {
      id: "ext-github",
      name: "github",
      description: "读写 GitHub Issues 与 Pull Requests",
      enabled: true,
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
      env: [{ name: "GITHUB_PERSONAL_ACCESS_TOKEN", value: "ghp_secret" }],
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-10T00:00:00.000Z",
    },
    {
      id: "ext-figma-dup",
      name: "figma_figma",
      description: "测试与 CLI 同名 MCP 的去重提示",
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
      configPath: "~/.gemini/config/plugins/figma/mcp_config.json",
      hasCliSchemaCache: true,
    },
    {
      id: "cli-stitch",
      name: "stitch",
      presetId: "agy",
      presetIds: ["agy"],
      sourceLabel: "Antigravity",
      scope: "global",
      enabled: true,
      transport: "http",
      endpoint: "https://stitch.googleapis.com/mcp",
      url: "https://stitch.googleapis.com/mcp",
      configPath: "~/.gemini/antigravity/mcp_config.json",
      hasCliSchemaCache: true,
    },
    {
      id: "cli-linear",
      name: "linear-remote",
      presetId: "claude",
      presetIds: ["claude"],
      sourceLabel: "Claude Code",
      scope: "global",
      enabled: true,
      transport: "http",
      endpoint: "https://mcp.linear.app/mcp",
      url: "https://mcp.linear.app/mcp",
      configPath: "~/.claude.json",
    },
    {
      id: "cli-devtools",
      name: "chrome-devtools",
      presetId: "agy",
      presetIds: ["agy"],
      sourceLabel: "Antigravity · Plugin",
      scope: "plugin",
      pluginName: "chrome-devtools-plugin",
      enabled: false,
      transport: "stdio",
      endpoint: "npx -y chrome-devtools-mcp",
      command: "npx",
      args: ["-y", "chrome-devtools-mcp"],
      configPath: "~/.gemini/config/plugins/chrome-devtools-plugin/mcp_config.json",
    },
  ],
  scannedAgents: [
    { id: "agy", name: "Antigravity" },
    { id: "claude", name: "Claude Code" },
  ],
};

const MOCK_PROBES: Record<string, McpProbeResult> = {
  sololab_notes: {
    ok: true,
    latencyMs: 12,
    estimatedTokens: 640,
    tools: [
      { name: "notes_list", description: "列出笔记", estimatedTokens: 200 },
      { name: "notes_read", description: "读取笔记", estimatedTokens: 440 },
    ],
  },
  "ext:ext-github": {
    ok: true,
    latencyMs: 145,
    estimatedTokens: 520,
    tools: [{ name: "get_issue", description: "获取 Issue", estimatedTokens: 520 }],
  },
  "ext:ext-figma-dup": {
    ok: false,
    latencyMs: 68,
    authRequired: true,
    tools: [],
  },
  "cli:cli-figma": {
    ok: true,
    latencyMs: 0,
    estimatedTokens: 9_840,
    tools: [
      { name: "get_design_context", description: "读取设计稿上下文", estimatedTokens: 3_400 },
      { name: "get_screenshot", description: "获取节点截图", estimatedTokens: 2_100 },
      { name: "use_figma", description: "在 Figma 中执行插件脚本", estimatedTokens: 4_340 },
    ],
  },
  "cli:cli-stitch": {
    ok: true,
    latencyMs: 0,
    estimatedTokens: 2_380,
    tools: [
      { name: "list_projects", description: "列出 Stitch 项目", estimatedTokens: 980 },
      { name: "get_screen", description: "读取界面详情", estimatedTokens: 1_400 },
    ],
  },
};

const MOCK_SKILLS: SkillsSnapshot = {
  globalDir: "~/.agents/skills",
  globalDirExists: true,
  skills: [
    {
      id: "global:figma-use",
      dirName: "figma-use",
      name: "figma-use",
      description: "使用 Figma Plugin API 读写设计节点与变量",
      dirPath: "~/.agents/skills/figma-use",
      skillFilePath: "~/.agents/skills/figma-use/SKILL.md",
      isSymlink: true,
      enabled: true,
      extraFileCount: 4,
      updatedAt: "2026-12-10T00:00:00.000Z",
      indexTokens: 86,
      fullTokens: 2_400,
    },
  ],
};

const MOCK_BUDGET: ContextBudgetSnapshot = {
  generatedAt: "2026-12-10T00:00:00.000Z",
  projectPath: "/Users/hugo/Developer/sololab",
  referenceBudgetTokens: 20_000,
  rulesBudgetTokens: 10_000,
  extensionsBudgetTokens: 20_000,
  totalBudgetTokens: 30_000,
  totalEstimatedTokens: 14_346,
  rules: {
    totalTokens: 1_380,
    projectTokens: 1_140,
    globalTokens: 240,
    enabledCount: 2,
    items: [
      {
        id: "file:agents",
        name: "AGENTS.md",
        kind: "project-rule",
        sourceLabel: "当前项目",
        enabled: true,
        path: "/Users/hugo/Developer/sololab/AGENTS.md",
        summary: "项目协作规范",
        chars: 2_200,
        tokens: 1_140,
      },
    ],
  },
  skills: {
    totalTokens: 226,
    budgetTokens: 7_260,
    overheadTokens: 140,
    untruncatedIndexTokens: 86,
    enabledFullTokens: 2_400,
    usedChars: 420,
    maxChars: 6_000,
    totalCount: 1,
    enabledCount: 1,
    includedCount: 1,
    truncatedCount: 0,
    items: [
      {
        id: "global:figma-use",
        name: "figma-use",
        dirName: "figma-use",
        description: "使用 Figma Plugin API 读写设计节点与变量",
        skillFilePath: "~/.agents/skills/figma-use/SKILL.md",
        enabled: true,
        included: true,
        truncated: false,
        deduplicated: false,
        isSymlink: true,
        extraFileCount: 4,
        indexTokens: 86,
        fullTokens: 2_400,
      },
    ],
  },
  mcp: {
    totalTokens: 12_740,
    enabledServerCount: 4,
    probedEnabledServerCount: 3,
    unprobedEnabledServerCount: 1,
    totalToolCount: 6,
    servers: [
      {
        key: "cli:cli-figma",
        id: "cli-figma",
        name: "figma_figma",
        source: "cli",
        sourceLabel: "Antigravity · Plugin",
        configPath: "~/.gemini/config/plugins/figma/mcp_config.json",
        readOnly: true,
        transport: "http",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 3,
        tokens: 9_840,
        instructionsTokens: 0,
        tools: MOCK_PROBES["cli:cli-figma"]?.tools ?? [],
      },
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
        tokens: 640,
        instructionsTokens: 40,
        tools: MOCK_PROBES.sololab_notes?.tools ?? [],
      },
      {
        key: "cli:cli-linear",
        id: "cli-linear",
        name: "linear-remote",
        source: "cli",
        sourceLabel: "Claude Code",
        configPath: "~/.claude.json",
        readOnly: true,
        transport: "http",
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

export const AllUnifiedView: Story = {
  render: () => (
    <div className="mx-auto max-w-[920px] bg-background p-6">
      <McpSettingsView
        snapshot={MOCK_SNAPSHOT}
        initialProbes={MOCK_PROBES}
        onRefresh={() => {}}
        onToggleBuiltin={() => {}}
        onProbeBuiltin={() => {}}
        onToggleExternal={() => {}}
        onProbeExternal={() => {}}
        onProbeCli={() => {}}
        onAuthorizeExternal={() => {}}
        onSaveExternal={async () => {}}
        onImportExternals={async () => ({ addedCount: 0, skippedCount: 0 })}
        onRemoveExternal={() => {}}
        onRevealPath={() => {}}
        onOpenAgentSettings={() => {}}
      />
    </div>
  ),
};

export const CliAgentsOnlyFilter: Story = {
  render: () => (
    <div className="mx-auto max-w-[920px] bg-background p-6">
      <McpSettingsView
        initialFilter="cli"
        snapshot={MOCK_SNAPSHOT}
        initialProbes={MOCK_PROBES}
        onProbeCli={() => {}}
        onRevealPath={() => {}}
        onOpenAgentSettings={() => {}}
      />
    </div>
  ),
};

export const SkillsPagePreview: Story = {
  render: () => (
    <div className="mx-auto max-w-[920px] bg-background p-6">
      <SkillsSettingsView
        skillsSnapshot={MOCK_SKILLS}
        onRefreshSkills={() => {}}
        onToggleSkill={() => {}}
        onRevealSkillPath={() => {}}
        onCreateSkill={async () => {}}
        onImportSkill={async () => {}}
      />
    </div>
  ),
};

export const ContextBudgetPagePreview: Story = {
  render: () => (
    <div className="mx-auto max-w-[920px] bg-background p-6">
      <ContextBudgetSettingsView
        snapshot={MOCK_BUDGET}
        onRefresh={() => {}}
        onProbeAllEnabledMcps={() => {}}
        onToggleBuiltin={() => {}}
        onToggleSkill={() => {}}
        onRevealPath={() => {}}
        onOpenMemorySettings={() => {}}
        onClearProject={() => {}}
      />
    </div>
  ),
};
