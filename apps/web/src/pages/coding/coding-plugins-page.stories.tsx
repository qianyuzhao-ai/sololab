import type { McpProbeResult, McpSnapshot } from "@sololab/desktop/api";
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
