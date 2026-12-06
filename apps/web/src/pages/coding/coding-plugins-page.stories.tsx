import type {
  ContextBudgetSnapshot,
  McpProbeResult,
  McpSnapshot,
  SkillDetail,
  SkillEntry,
  SkillsSnapshot,
} from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { CodingPluginsView } from "./coding-plugins-page.tsx";

const meta: Meta<typeof CodingPluginsView> = {
  title: "Coding/PluginsPage",
  component: CodingPluginsView,
  parameters: {
    layout: "fullscreen",
  },
};

export default meta;
type Story = StoryObj<typeof CodingPluginsView>;

const fullSnapshot: McpSnapshot = {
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
      description: "访问 GitHub Issues、Pull Requests 与代码搜索",
      enabled: true,
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
      env: [{ name: "GITHUB_PERSONAL_ACCESS_TOKEN", value: "ghp_secret" }],
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    },
    {
      id: "ext-linear",
      name: "linear",
      description: "同步 Linear 需求与任务状态",
      enabled: false,
      transport: "http",
      url: "https://mcp.linear.app/mcp",
      headers: [{ name: "Authorization", value: "Bearer secret" }],
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    },
  ],
};

const sampleProbes: Record<string, McpProbeResult> = {
  sololab_notes: {
    ok: true,
    latencyMs: 14,
    estimatedTokens: 640,
    tools: [
      { name: "notes_list", description: "列出所有笔记页面", estimatedTokens: 160 },
      { name: "notes_search", description: "按关键词检索笔记标题与正文", estimatedTokens: 210 },
      { name: "notes_read", description: "读取单页笔记 Markdown 与块 ID", estimatedTokens: 270 },
    ],
  },
  sololab_memory: {
    ok: true,
    latencyMs: 9,
    estimatedTokens: 320,
    tools: [
      { name: "remember", description: "保存或更新个人记忆", estimatedTokens: 130 },
      { name: "recall", description: "检索个人记忆", estimatedTokens: 95 },
      { name: "forget", description: "删除指定记忆", estimatedTokens: 95 },
    ],
  },
  "ext:ext-github": {
    ok: true,
    latencyMs: 182,
    estimatedTokens: 480,
    tools: [
      { name: "get_issue", description: "读取 GitHub Issue 详情", estimatedTokens: 190 },
      { name: "create_pull_request", description: "发起 Pull Request", estimatedTokens: 290 },
    ],
  },
};

export const WithBuiltinsAndExternals: Story = {
  render: () => (
    <div className="flex h-dvh">
      <CodingPluginsView
        snapshot={fullSnapshot}
        initialProbes={sampleProbes}
        onRefresh={() => {}}
        onToggleBuiltin={() => {}}
        onProbeBuiltin={() => {}}
        onToggleExternal={() => {}}
        onProbeExternal={() => {}}
        onSaveExternal={async () => {}}
        onImportExternals={async () => ({ addedCount: 0, skippedCount: 0 })}
        onRemoveExternal={() => {}}
      />
    </div>
  ),
};

export const EmptyExternals: Story = {
  render: () => (
    <div className="flex h-dvh">
      <CodingPluginsView
        snapshot={{ builtins: fullSnapshot.builtins, externals: [] }}
        initialProbes={sampleProbes}
        onRefresh={() => {}}
        onToggleBuiltin={() => {}}
        onProbeBuiltin={() => {}}
        onSaveExternal={async () => {}}
        onImportExternals={async () => ({ addedCount: 0, skippedCount: 0 })}
      />
    </div>
  ),
};

export const PartialStoppedAndError: Story = {
  render: () => (
    <div className="flex h-dvh">
      <CodingPluginsView
        snapshot={{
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
              enabled: false,
              running: false,
              preferredPort: 47824,
              url: null,
            },
            {
              id: "sololab_canvas",
              enabled: true,
              running: true,
              preferredPort: 47826,
              url: "http://127.0.0.1:59102/mcp",
            },
            {
              id: "sololab_browser",
              enabled: true,
              running: false,
              preferredPort: 47828,
              url: null,
              error: "listen EACCES: permission denied 127.0.0.1:47828",
            },
          ],
          externals: fullSnapshot.externals,
        }}
        initialProbes={{
          ...sampleProbes,
          "ext:ext-linear": {
            ok: false,
            latencyMs: 320,
            tools: [],
            error: "HTTP 401 Unauthorized",
          },
        }}
        onRefresh={() => {}}
        onToggleBuiltin={() => {}}
        onRestartBuiltin={() => {}}
        onProbeBuiltin={() => {}}
        onToggleExternal={() => {}}
        onProbeExternal={() => {}}
        onSaveExternal={async () => {}}
        onImportExternals={async () => ({ addedCount: 0, skippedCount: 0 })}
        onRemoveExternal={() => {}}
      />
    </div>
  ),
};

const samplePrimarySkillEntry: SkillEntry = {
  id: "global:release-check",
  dirName: "release-check",
  name: "release-check",
  description: "验证工作区类型检查、单元测试、打包和 Git 状态是否满足发版条件。",
  dirPath: "~/.agents/skills/release-check",
  skillFilePath: "~/.agents/skills/release-check/SKILL.md",
  isSymlink: false,
  enabled: true,
  extraFileCount: 2,
  updatedAt: "2026-12-05T06:00:00.000Z",
  indexTokens: 48,
  fullTokens: 740,
};

const sampleSkillsSnapshot: SkillsSnapshot = {
  globalDir: "~/.agents/skills",
  globalDirExists: true,
  skills: [
    samplePrimarySkillEntry,
    {
      id: "global:aigeek-documentary",
      dirName: "aigeek-documentary",
      name: "aigeek-documentary",
      description:
        "Guided end-to-end pipeline for creating professionally edited 1080p evidence-board documentary videos.",
      dirPath: "~/.agents/skills/aigeek-documentary",
      skillFilePath: "~/.agents/skills/aigeek-documentary/SKILL.md",
      isSymlink: true,
      enabled: true,
      extraFileCount: 4,
      updatedAt: "2026-12-04T06:00:00.000Z",
      indexTokens: 56,
      fullTokens: 1240,
    },
    {
      id: "global:gemini-frontend-design",
      dirName: "gemini-frontend-design",
      name: "gemini-frontend-design",
      description: "Design and build polished websites and web apps tailored to the brief.",
      dirPath: "~/.agents/skills/gemini-frontend-design",
      skillFilePath: "~/.agents/skills/gemini-frontend-design/SKILL.md",
      isSymlink: false,
      enabled: true,
      extraFileCount: 0,
      updatedAt: "2026-12-04T03:00:00.000Z",
      indexTokens: 44,
      fullTokens: 890,
    },
    {
      id: "global:gsap-core",
      dirName: "gsap-core",
      name: "gsap-core",
      description:
        "Official GSAP skill for the core API — gsap.to(), from(), easing and matchMedia().",
      dirPath: "~/.agents/skills/gsap-core",
      skillFilePath: "~/.agents/skills/gsap-core/SKILL.md",
      isSymlink: false,
      enabled: true,
      extraFileCount: 0,
      updatedAt: "2026-12-03T12:00:00.000Z",
      indexTokens: 42,
      fullTokens: 610,
    },
    {
      id: "global:gsap-scrolltrigger",
      dirName: "gsap-scrolltrigger",
      name: "gsap-scrolltrigger",
      description:
        "Official GSAP skill for ScrollTrigger — scroll-linked animations, pinning, scrub.",
      dirPath: "~/.agents/skills/gsap-scrolltrigger",
      skillFilePath: "~/.agents/skills/gsap-scrolltrigger/SKILL.md",
      isSymlink: true,
      enabled: true,
      extraFileCount: 1,
      updatedAt: "2026-12-03T08:00:00.000Z",
      indexTokens: 46,
      fullTokens: 780,
    },
    {
      id: "global:vercel-cli",
      dirName: "vercel-cli",
      name: "vercel-cli",
      description: "部署、查看日志与环境变量排障指南。",
      dirPath: "~/.agents/skills/vercel-cli",
      skillFilePath: "~/.agents/skills/vercel-cli/SKILL.md",
      isSymlink: false,
      enabled: false,
      extraFileCount: 3,
      updatedAt: "2026-12-03T06:00:00.000Z",
      indexTokens: 39,
      fullTokens: 520,
    },
  ],
};

const sampleSkillDetail: SkillDetail = {
  ...samplePrimarySkillEntry,
  rawContent: `---\nname: release-check\ndescription: 验证工作区类型检查、单元测试、打包和 Git 状态是否满足发版条件。\n---\n\n# 发版前检查\n\n1. 运行 \`pnpm typecheck\`。\n2. 运行测试与构建。\n`,
  body: `# 发版前检查\n\n1. 运行 \`pnpm typecheck\`。\n2. 运行测试与构建。\n`,
  frontmatter: {
    name: "release-check",
    description: "验证工作区类型检查、单元测试、打包和 Git 状态是否满足发版条件。",
  },
  extraFiles: [
    { relativePath: "scripts/check.sh", size: 642 },
    { relativePath: "references/checklist.md", size: 1280 },
  ],
  extraFilesTruncated: false,
};

export const SkillsTab: Story = {
  render: () => (
    <div className="flex h-dvh">
      <CodingPluginsView
        initialTab="skills"
        snapshot={fullSnapshot}
        skillsSnapshot={sampleSkillsSnapshot}
        onRefreshSkills={() => {}}
        onToggleSkill={() => {}}
        onReadSkillDetail={async () => sampleSkillDetail}
        onRevealSkillPath={() => {}}
        onCreateSkill={async () => {}}
        onPickSkillImportSource={async () => null}
        onInspectSkillImportSource={async () => ({ valid: false, error: "仅用于界面预览" })}
        onImportSkill={async () => {}}
        onRemoveSkill={() => {}}
      />
    </div>
  ),
};

const sampleContextBudget: ContextBudgetSnapshot = {
  generatedAt: "2026-12-06T00:00:00.000Z",
  projectPath: "/Users/hugo/Developer/sololab",
  referenceBudgetTokens: 20_000,
  rulesBudgetTokens: 10_000,
  extensionsBudgetTokens: 20_000,
  totalBudgetTokens: 30_000,
  totalEstimatedTokens: 5_240,
  rules: {
    totalTokens: 1_120,
    projectTokens: 580,
    globalTokens: 540,
    enabledCount: 3,
    items: [
      {
        id: "sololab:memory",
        name: "SoloLab 全局常驻记忆",
        kind: "sololab-memory",
        sourceLabel: "SoloLab 记忆",
        enabled: true,
        summary: "已启用 4/4 条常驻记忆，自动注入会话上下文",
        chars: 680,
        maxChars: 4_000,
        maxTokens: 10_000,
        truncated: false,
        itemCount: 4,
        tokens: 340,
      },
      {
        id: "file:agents",
        name: "AGENTS.md",
        kind: "project-rule",
        sourceLabel: "当前项目",
        enabled: true,
        path: "/Users/hugo/Developer/sololab/AGENTS.md",
        summary: "个人工作台项目约定、注释与文档风格、分支与发版红线。",
        chars: 1_520,
        tokens: 580,
      },
      {
        id: "file:remote-auth",
        name: "remote-env-auth.md",
        kind: "global-rule",
        sourceLabel: "Antigravity · firebase",
        enabled: true,
        path: "/Users/hugo/.gemini/config/plugins/firebase/rules/remote-env-auth.md",
        summary: "Enable FIREBASE_TOKEN and GOOGLE_APPLICATION_CREDENTIALS non-interactive auth.",
        chars: 480,
        tokens: 200,
      },
    ],
  },
  skills: {
    totalTokens: 1_420,
    budgetTokens: 17_300,
    overheadTokens: 140,
    untruncatedIndexTokens: 1_280,
    enabledFullTokens: 4_780,
    usedChars: 2_340,
    maxChars: 6_000,
    totalCount: 6,
    enabledCount: 5,
    includedCount: 5,
    truncatedCount: 0,
    items: sampleSkillsSnapshot.skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      dirName: skill.dirName,
      description: skill.description,
      skillFilePath: skill.skillFilePath,
      enabled: skill.enabled,
      included: skill.enabled,
      truncated: false,
      deduplicated: false,
      isSymlink: skill.isSymlink,
      extraFileCount: skill.extraFileCount,
      indexTokens: skill.indexTokens ?? 40,
      fullTokens: skill.fullTokens ?? 600,
    })),
  },
  mcp: {
    totalTokens: 2_700,
    enabledServerCount: 5,
    probedEnabledServerCount: 3,
    unprobedEnabledServerCount: 2,
    totalToolCount: 8,
    servers: [
      {
        key: "sololab_browser",
        id: "sololab_browser",
        name: "内置浏览器",
        source: "builtin",
        builtinId: "sololab_browser",
        transport: "http",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 3,
        tokens: 1_580,
        instructionsTokens: 90,
        tools: [
          { name: "browser_open", description: "新建浏览器标签页并打开网址", estimatedTokens: 410 },
          { name: "browser_snapshot", description: "提取页面文本与交互元素", estimatedTokens: 640 },
          { name: "browser_click", description: "按 ref 或坐标点击元素", estimatedTokens: 530 },
        ],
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
        toolCount: 3,
        tokens: 640,
        instructionsTokens: 70,
        tools: sampleProbes.sololab_notes?.tools ?? [],
      },
      {
        key: "ext:ext-github",
        id: "ext-github",
        name: "github",
        source: "external",
        transport: "stdio",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 2,
        tokens: 480,
        instructionsTokens: 0,
        tools: sampleProbes["ext:ext-github"]?.tools ?? [],
      },
      {
        key: "sololab_canvas",
        id: "sololab_canvas",
        name: "白板画布",
        source: "builtin",
        builtinId: "sololab_canvas",
        transport: "http",
        enabled: true,
        running: true,
        probed: false,
        toolCount: 0,
        tokens: 0,
        instructionsTokens: 0,
        tools: [],
      },
      {
        key: "ext:ext-figma",
        id: "ext-figma",
        name: "figma",
        source: "external",
        transport: "http",
        enabled: true,
        running: true,
        probed: false,
        toolCount: 0,
        tokens: 0,
        instructionsTokens: 0,
        tools: [],
      },
      {
        key: "ext:ext-linear",
        id: "ext-linear",
        name: "linear",
        source: "external",
        transport: "http",
        enabled: false,
        running: false,
        probed: false,
        toolCount: 0,
        tokens: 0,
        instructionsTokens: 0,
        tools: [],
      },
    ],
  },
};

export const ContextBudgetGlobalTab: Story = {
  render: () => (
    <div className="flex h-dvh">
      <CodingPluginsView
        initialTab="context"
        snapshot={fullSnapshot}
        skillsSnapshot={sampleSkillsSnapshot}
        contextBudgetSnapshot={{
          ...sampleContextBudget,
          projectPath: null,
          totalEstimatedTokens: 4_660,
          rules: {
            totalTokens: 540,
            projectTokens: 0,
            globalTokens: 540,
            enabledCount: 2,
            items: sampleContextBudget.rules.items.filter((item) => item.kind !== "project-rule"),
          },
        }}
        onRefreshContextBudget={() => {}}
        onProbeAllEnabledMcps={() => {}}
      />
    </div>
  ),
};

export const ContextBudgetTab: Story = {
  render: () => (
    <div className="flex h-dvh">
      <CodingPluginsView
        initialTab="context"
        snapshot={fullSnapshot}
        skillsSnapshot={sampleSkillsSnapshot}
        contextBudgetSnapshot={sampleContextBudget}
        onRefreshContextBudget={() => {}}
        onProbeAllEnabledMcps={() => {}}
        onProbeBuiltin={() => {}}
        onProbeExternal={() => {}}
        onToggleBuiltin={() => {}}
        onToggleExternal={() => {}}
        onToggleSkill={() => {}}
        onReadSkillDetail={async () => sampleSkillDetail}
        onRevealSkillPath={() => {}}
        onOpenMemorySettings={() => {}}
        onClearProject={() => {}}
      />
    </div>
  ),
};

export const ContextBudgetWithWarnings: Story = {
  render: () => (
    <div className="flex h-dvh">
      <CodingPluginsView
        initialTab="context"
        snapshot={fullSnapshot}
        skillsSnapshot={sampleSkillsSnapshot}
        contextBudgetSnapshot={{
          ...sampleContextBudget,
          totalEstimatedTokens: 29_450,
          rules: {
            ...sampleContextBudget.rules,
            totalTokens: 9_600,
            projectTokens: 9_060,
            globalTokens: 540,
          },
          skills: {
            ...sampleContextBudget.skills,
            totalTokens: 1_850,
            budgetTokens: 2_000,
            usedChars: 4_200,
            includedCount: 4,
            truncatedCount: 1,
            items: sampleContextBudget.skills.items.map((item, idx) =>
              idx === 4 ? { ...item, included: false, truncated: true } : item,
            ),
          },
          mcp: {
            ...sampleContextBudget.mcp,
            totalTokens: 18_000,
          },
        }}
        onRefreshContextBudget={() => {}}
        onProbeAllEnabledMcps={() => {}}
        onClearProject={() => {}}
      />
    </div>
  ),
};
