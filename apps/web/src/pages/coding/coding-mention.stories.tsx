import type { Meta, StoryObj } from "@storybook/react-vite";
import { filterMentionEntries } from "../../lib/coding/agent-mentions.ts";
import { CodingMentionCard } from "./coding-mention-card.tsx";
import { CodingMentionMenu } from "./coding-mention-menu.tsx";

const samplePages = [
  { id: "p-1", title: "v2.0 ACP 架构笔记", icon: "📐", trail: "SoloLab" },
  { id: "p-2", title: "周会纪要", icon: "📝", trail: "工作 / 2026" },
  { id: "p-3", title: "待整理想法", icon: null, trail: "" },
  {
    id: "p-4",
    title: "Personal Agent 实现机制、记忆系统与多工具调用方案详细对比",
    icon: "🔍",
    trail: "SoloLab",
  },
];

const sampleMcps = [
  { name: "sololab_notes", running: true, url: "http://127.0.0.1:47822/mcp" },
  { name: "sololab_memory", running: true, url: "http://127.0.0.1:47824/mcp" },
  { name: "sololab_canvas", running: true, url: "http://127.0.0.1:47826/mcp" },
  { name: "sololab_browser", running: true, url: "http://127.0.0.1:47828/mcp" },
];

const meta = {
  title: "Coding/@ 本地 MCP 菜单与标签",
  component: CodingMentionMenu,
  args: {
    ...filterMentionEntries({
      query: "",
      pages: samplePages,
      isDesktop: true,
      localMcps: sampleMcps,
    }),
    selected: "mcp:sololab_notes",
    onSelect: () => {},
    onPick: () => {},
  },
} satisfies Meta<typeof CodingMentionMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DefaultMenu: Story = {
  render: (args) => (
    <div className="max-w-lg">
      <CodingMentionMenu {...args} />
    </div>
  ),
};

export const UnavailableMcp: Story = {
  render: () => {
    const filtered = filterMentionEntries({
      query: "",
      pages: samplePages,
      isDesktop: true,
      localMcps: [
        { name: "sololab_notes", running: false, url: null },
        { name: "sololab_memory", running: true, url: "http://127.0.0.1:47824/mcp" },
        { name: "sololab_canvas", running: true, url: "http://127.0.0.1:47826/mcp" },
        { name: "sololab_browser", running: true, url: "http://127.0.0.1:47828/mcp" },
      ],
    });
    return (
      <div className="max-w-lg">
        <CodingMentionMenu
          mcps={filtered.mcps}
          notes={filtered.notes}
          selected="mcp:sololab_memory"
          onSelect={() => {}}
          onPick={() => {}}
        />
      </div>
    );
  },
};

export const EmptyResult: Story = {
  render: () => (
    <div className="max-w-lg">
      <CodingMentionMenu mcps={[]} notes={[]} onSelect={() => {}} onPick={() => {}} />
    </div>
  ),
};

export const UpperTagCards: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-2 rounded-xl bg-muted p-3">
      <CodingMentionCard
        mention={{ kind: "mcp", server: "sololab_notes", label: "笔记" }}
        onRemove={() => {}}
      />
      <CodingMentionCard
        mention={{ kind: "mcp", server: "sololab_memory", label: "个人记忆" }}
        onRemove={() => {}}
      />
      <CodingMentionCard
        mention={{ kind: "mcp", server: "sololab_canvas", label: "画布" }}
        onRemove={() => {}}
      />
      <CodingMentionCard
        mention={{ kind: "mcp", server: "sololab_browser", label: "浏览器" }}
        onRemove={() => {}}
      />
      <CodingMentionCard
        mention={{
          kind: "note",
          id: "p-1",
          title: "v2.0 ACP 架构笔记",
          icon: "📐",
          trail: "SoloLab",
        }}
        onRemove={() => {}}
      />
      <CodingMentionCard
        mention={{
          kind: "canvas",
          id: "c-1",
          title: "系统架构图",
        }}
        onRemove={() => {}}
      />
      <CodingMentionCard
        mention={{
          kind: "note",
          id: "p-long",
          title: "一篇标题非常非常长的笔记用于检查小标签截断效果",
          icon: null,
        }}
        onRemove={() => {}}
      />
    </div>
  ),
};
