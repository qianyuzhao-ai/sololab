import type { ToolPart } from "@sololab/protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ToolCallCard } from "./tool-call-card.tsx";

const base: ToolPart = {
  type: "tool",
  toolCallId: "c1",
  toolName: "current_time",
  input: { timeZone: "Asia/Shanghai" },
  state: "done",
  output: {
    iso: "2026-11-05T04:00:00.000Z",
    timeZone: "Asia/Shanghai",
    local: "2026年11月5日星期四 GMT+8 12:00:00",
  },
  durationMs: 12,
};

const meta = {
  title: "组件/ToolCallCard 工具调用",
  component: ToolCallCard,
  args: { part: base },
  decorators: [
    (Story) => (
      <div className="w-[480px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ToolCallCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 跟 Figma 一样：调用中、完成、出错，每种折叠 / 展开各一个。 */
export const AllStates: Story = {
  render: () => {
    const running: ToolPart = {
      ...base,
      state: "running",
      output: undefined,
      durationMs: undefined,
    };
    const error: ToolPart = {
      ...base,
      input: { timeZone: "火星/基地" },
      state: "error",
      output: undefined,
      error: "不认识的时区：火星/基地",
      durationMs: 3,
    };
    return (
      <div className="flex flex-col gap-4">
        <ToolCallCard part={running} />
        <ToolCallCard part={running} defaultOpen />
        <ToolCallCard part={base} />
        <ToolCallCard part={base} defaultOpen />
        <ToolCallCard part={error} />
        <ToolCallCard part={error} defaultOpen />
      </div>
    );
  },
};

/** 没有参数的工具：只显示工具名。 */
export const NoInput: Story = {
  args: {
    part: {
      ...base,
      toolName: "list_agents",
      input: {},
      output: { count: 1, agents: [{ id: "a1", name: "研究员", busy: false }] },
      durationMs: 1840,
    },
  },
};

/** 不认识的工具（以后的远程 MCP）：显示原名。结果很长时，展开后在框里滚动。 */
export const UnknownToolLongOutput: Story = {
  args: {
    defaultOpen: true,
    part: {
      ...base,
      toolName: "github_search_issues",
      input: { repo: "sololab/sololab", query: "is:open label:bug" },
      output: Array.from({ length: 30 }, (_, i) => ({
        number: i + 1,
        title: `第 ${i + 1} 个 issue`,
      })),
      durationMs: 15_400,
    },
  },
};

export const RemoteMcp: Story = {
  args: {
    part: {
      ...base,
      toolName: "mcp_connection_hash",
      displayName: "资料库 / search_documents",
      input: { query: "项目计划" },
      output: { content: [{ type: "text", text: "找到 3 篇文档" }] },
    },
  },
};
