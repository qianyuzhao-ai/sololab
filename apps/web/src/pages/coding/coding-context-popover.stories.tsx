import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ContextWindowBreakdown } from "../../lib/coding/context-usage.ts";
import { CodingContextPopoverCard } from "./coding-context-popover.tsx";

const meta: Meta<typeof CodingContextPopoverCard> = {
  title: "Coding/ContextPopover",
  component: CodingContextPopoverCard,
  parameters: {
    layout: "centered",
  },
  decorators: [
    (Story) => (
      <div className="w-80 rounded-lg border border-border bg-popover p-3.5 shadow-md">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof CodingContextPopoverCard>;

const sampleBreakdown: ContextWindowBreakdown = {
  used: 193_900,
  size: 512_000,
  remaining: 318_100,
  percentExact: 37.9,
  remainingPercentExact: 62.1,
  compactionCount: 2,
  categories: [
    {
      id: "messages",
      label: "消息",
      tokens: 157_800,
      percent: 30.8,
      estimated: true,
      drillable: true,
    },
    {
      id: "system",
      label: "系统与内置工具",
      tokens: 12_700,
      percent: 2.5,
      estimated: true,
      drillable: false,
    },
    {
      id: "rules",
      label: "规则与记忆",
      tokens: 4_200,
      percent: 0.8,
      estimated: true,
      drillable: true,
    },
    { id: "skills", label: "技能", tokens: 16_800, percent: 3.3, estimated: true, drillable: true },
    { id: "mcp", label: "MCP 工具", tokens: 2_400, percent: 0.5, estimated: true, drillable: true },
    {
      id: "remaining",
      label: "剩余空间",
      tokens: 318_100,
      percent: 62.1,
      estimated: false,
      drillable: false,
    },
  ],
  messagesDetail: {
    userTokens: 12_400,
    assistantTokens: 28_900,
    toolTokens: 34_100,
    compactedSummaryTokens: 82_400,
    topTools: [
      {
        toolCallId: "t1",
        name: "read_file",
        title: "读取 coding-workspace.tsx",
        tokens: 14_200,
      },
      {
        toolCallId: "t2",
        name: "run_command",
        title: "执行 pnpm --filter @sololab/web test",
        tokens: 6_800,
      },
      {
        toolCallId: "t3",
        name: "read_file",
        title: "读取 coding-right-panel.tsx",
        tokens: 5_400,
      },
    ],
  },
  rulesDetail: [
    {
      id: "mem",
      name: "SoloLab 全局常驻记忆",
      kind: "sololab-memory",
      sourceLabel: "SoloLab 记忆",
      enabled: true,
      summary: "已启用 4/4 条常驻记忆",
      chars: 2_400,
      tokens: 1_200,
    },
    {
      id: "agents",
      name: "AGENTS.md",
      kind: "project-rule",
      sourceLabel: "当前项目",
      enabled: true,
      path: "/Users/hugo/Developer/sololab/AGENTS.md",
      summary: "项目约定与分支红线",
      chars: 6_000,
      tokens: 3_000,
    },
  ],
  skillsDetail: {
    totalCount: 4,
    enabledCount: 4,
    includedCount: 3,
    truncatedCount: 1,
    items: [
      {
        id: "react-best-practices",
        name: "react-best-practices",
        dirName: "react-best-practices",
        description: "React 最佳实践",
        skillFilePath: "~/.agents/skills/react-best-practices/SKILL.md",
        enabled: true,
        included: true,
        truncated: false,
        deduplicated: false,
        isSymlink: false,
        extraFileCount: 2,
        indexTokens: 5_600,
        fullTokens: 18_000,
      },
      {
        id: "taste-design",
        name: "taste-design",
        dirName: "taste-design",
        description: "设计细节",
        skillFilePath: "~/.agents/skills/taste-design/SKILL.md",
        enabled: true,
        included: false,
        truncated: true,
        deduplicated: false,
        isSymlink: false,
        extraFileCount: 0,
        indexTokens: 0,
        fullTokens: 9_200,
      },
    ],
  },
  mcpDetail: {
    enabledServerCount: 3,
    probedEnabledServerCount: 2,
    unprobedEnabledServerCount: 1,
    totalToolCount: 18,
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
        toolCount: 10,
        tokens: 1_400,
        instructionsTokens: 0,
        tools: [],
      },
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
        toolCount: 8,
        tokens: 1_000,
        instructionsTokens: 0,
        tools: [],
      },
      {
        key: "ext:figma",
        id: "figma",
        name: "Figma",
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
    ],
  },
};

export const Default: Story = {
  args: {
    breakdown: sampleBreakdown,
    onOpenContextBudget: () => {},
  },
};

export const HighUsage: Story = {
  args: {
    breakdown: {
      ...sampleBreakdown,
      used: 468_000,
      remaining: 44_000,
      percentExact: 91.4,
      remainingPercentExact: 8.6,
      compactionCount: 4,
      categories: [
        {
          id: "messages",
          label: "消息",
          tokens: 431_900,
          percent: 84.4,
          estimated: true,
          drillable: true,
        },
        ...sampleBreakdown.categories.slice(1, 5),
        {
          id: "remaining",
          label: "剩余空间",
          tokens: 44_000,
          percent: 8.6,
          estimated: false,
          drillable: false,
        },
      ],
    },
    onOpenContextBudget: () => {},
  },
};

export const Empty: Story = {
  args: {
    breakdown: null,
  },
};
