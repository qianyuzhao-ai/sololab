import type {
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
    tools: [
      { name: "notes_list", description: "列出所有笔记页面" },
      { name: "notes_search", description: "按关键词检索笔记标题与正文" },
      { name: "notes_read", description: "读取单页笔记 Markdown 与块 ID" },
    ],
  },
  sololab_memory: {
    ok: true,
    latencyMs: 9,
    tools: [
      { name: "remember", description: "保存或更新个人记忆" },
      { name: "recall", description: "检索个人记忆" },
      { name: "forget", description: "删除指定记忆" },
    ],
  },
  "ext:ext-github": {
    ok: true,
    latencyMs: 182,
    tools: [
      { name: "get_issue", description: "读取 GitHub Issue 详情" },
      { name: "create_pull_request", description: "发起 Pull Request" },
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
