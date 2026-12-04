import type { Meta, StoryObj } from "@storybook/react-vite";
import { CodingTurnNav, type TurnNavItem } from "./coding-turn-nav.tsx";

const sampleItems: TurnNavItem[] = [
  {
    id: "turn-1",
    prompt: "帮我看一下画布模块怎么接入 MCP",
    reply:
      "已检查现有 notes-mcp.ts 和 memory-mcp.ts，画布模块可以复用同一套 Streamable HTTP MCP 架构。",
    time: "19:52",
  },
  {
    id: "turn-2",
    prompt: "先把 SQLite 存储层写好",
    reply: "已新增 canvas-store.ts，支持画布的增删改查和元素列表持久化。",
    time: "20:01",
  },
  {
    id: "turn-3",
    prompt: "跑一下测试看看有没有问题",
    reply: "全部 12 个画布存储与 MCP 单元测试通过，类型检查无报错。",
    time: "20:12",
  },
  {
    id: "turn-4",
    prompt: "commit",
    reply:
      "已提交本次内置 Excalidraw 画布模块改动：Commit: 7596862 — 新增内置 Excalidraw 画布模块与 sololab_canvas MCP 服务（23 个文件变更）。",
    time: "20:19",
  },
  {
    id: "turn-5",
    prompt: "再把语音输入功能接上",
    reply: "已接入 DashScope qwen3-asr-flash 语音识别与去口水词整理。",
    time: "21:48",
  },
  {
    id: "turn-6",
    prompt: "现在给聊天框左侧加入消息导航",
    reply: "已完成左侧轮次圆点导航和悬停预览卡片。",
    time: "21:55",
  },
];

const meta = {
  title: "Coding/消息轮次导航",
  component: CodingTurnNav,
  args: {
    items: sampleItems,
    activeId: "turn-6",
    defaultHoveredId: "turn-4",
    onSelect: () => {},
  },
  decorators: [
    (Story) => (
      <div className="relative h-80 w-[560px] rounded-xl border border-border bg-background">
        {Story()}
      </div>
    ),
  ],
} satisfies Meta<typeof CodingTurnNav>;

export default meta;
type Story = StoryObj<typeof meta>;

export const HoveredPreview: Story = {};
