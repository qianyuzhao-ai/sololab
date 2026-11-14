import type { v2 } from "@sololab/codex-protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CodingPluginsView } from "./coding-plugins-page.tsx";

function skill(
  name: string,
  description: string,
  scope: v2.SkillScope,
  enabled = true,
): v2.SkillMetadata {
  return {
    name,
    description,
    path: `/Users/me/.codex/skills/${name}/SKILL.md`,
    scope,
    enabled,
    pluginId: null,
  };
}

function server(
  name: string,
  tools: string[],
  extra: Partial<v2.McpServerStatus> = {},
): v2.McpServerStatus {
  return {
    name,
    runtimeStatus: "connected",
    pluginId: null,
    httpOrigin: null,
    serverInfo: null,
    serverCapabilities: null,
    toolListMeta: null,
    tools: Object.fromEntries(tools.map((tool) => [tool, { name: tool, inputSchema: {} }])),
    toolsError: null,
    resources: [],
    resourceTemplates: [],
    authStatus: "unsupported",
    ...extra,
  };
}

const skills = {
  skills: [
    skill("coding-fix-bug", "定位并修复一个 bug，先写复现再改代码。", "user"),
    skill("write-docs", "按项目的文档规范写中文文档。", "user", false),
    skill("release", "照 docs/release.md 走一遍本机发布。", "repo"),
    skill("skill-creator", "创建和改进 Skill。", "system"),
    { ...skill("design-critique", "对设计稿给出结构化的反馈。", "user"), pluginId: "design" },
  ],
  errors: [],
};

const servers = [
  server("github", ["search_issues", "create_pull_request", "get_file_contents"], {
    httpOrigin: "https://api.githubcopilot.com",
  }),
  server("figma", ["get_design_context", "get_screenshot"], {
    runtimeStatus: null,
    pluginId: "design",
    httpOrigin: "https://mcp.figma.com",
  }),
  server("linear", [], {
    runtimeStatus: "authenticationRequired",
    authStatus: "notLoggedIn",
    httpOrigin: "https://mcp.linear.app",
  }),
  server("local-db", [], { runtimeStatus: "failed", toolsError: "连接被拒绝" }),
];

const meta = {
  title: "Coding/插件",
  component: CodingPluginsView,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="flex h-dvh">
        <Story />
      </div>
    ),
  ],
  args: {
    skills: { state: "ready", data: skills },
    servers: { state: "ready", data: servers },
    actions: {
      // github、linear、local-db 在用户自己的 config.toml 里，可以删；figma 是插件带来的，不能删。
      removableServers: ["github", "linear", "local-db"],
      createSkill: fn(async () => {}),
      importSkill: fn(async () => "my-skill"),
      addMcp: fn(async () => {}),
      removeMcp: fn(async () => {}),
      loginMcp: fn(async () => {}),
    },
  },
} satisfies Meta<typeof CodingPluginsView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};
/** 没传 actions 时只读：没有「添加」按钮，也没有行操作。 */
export const ReadOnly: Story = { args: { actions: undefined } };
export const Loading: Story = {
  args: { skills: { state: "loading" }, servers: { state: "loading" } },
};
export const LoadFailed: Story = {
  args: { skills: { state: "error" }, servers: { state: "error" } },
};
/** 没开会话时 Codex 不给连接状态，只能看出要不要登录。 */
export const NoSession: Story = {
  args: {
    servers: {
      state: "ready",
      data: servers.map((item) => ({ ...item, runtimeStatus: null })),
    },
  },
};
export const Empty: Story = {
  args: {
    skills: { state: "ready", data: { skills: [], errors: [] } },
    servers: { state: "ready", data: [] },
  },
};
export const SkillErrors: Story = {
  args: {
    skills: {
      state: "ready",
      data: {
        skills: skills.skills.slice(0, 1),
        errors: [
          { path: "/Users/me/.codex/skills/broken/SKILL.md", message: "SKILL.md 缺少 name 字段" },
        ],
      },
    },
  },
};
/** Skill 很多时往下滑，标题、切换和搜索要一直在顶上。 */
export const ManySkills: Story = {
  args: {
    skills: {
      state: "ready",
      data: {
        skills: Array.from({ length: 40 }, (_, index) =>
          skill(`skill-${index + 1}`, `第 ${index + 1} 个 Skill 的说明。`, "user"),
        ),
        errors: [],
      },
    },
  },
};
