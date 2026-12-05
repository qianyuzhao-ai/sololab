import type { PageTreeNode } from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { NotesLibraryPage } from "./notes-library.tsx";

const meta = {
  title: "笔记/库",
  component: NotesLibraryPage,
  args: {
    onSelect: () => {},
    onCreate: () => {},
    onRequestMove: () => {},
    onRemove: () => {},
  },
  decorators: [
    (Story) => (
      <div className="flex h-[80dvh] bg-background text-foreground">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NotesLibraryPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

const page = (
  id: string,
  title: string,
  children: PageTreeNode[] = [],
  options: { icon?: string; updatedAt?: string } = {},
): PageTreeNode => ({
  id,
  title,
  icon: options.icon,
  updatedAt: options.updatedAt,
  children,
});

export const WithPages: Story = {
  args: {
    tree: [
      page("ai", "AI 说明", [], { icon: "🤿", updatedAt: hoursAgo(2) }),
      page("agent", "Agent", [], { icon: "🤖", updatedAt: hoursAgo(5) }),
      page(
        "features",
        "功能开发方案",
        [
          page("voice", "语音输入", [], { updatedAt: hoursAgo(12) }),
          page("memory", "记忆系统", [], { updatedAt: hoursAgo(28) }),
          page("design", "Design 功能", [], { updatedAt: hoursAgo(3) }),
        ],
        { updatedAt: hoursAgo(1) },
      ),
      page("career", "职场", [], { updatedAt: "2025-11-20T10:00:00.000Z" }),
    ],
  },
};

export const DeepHierarchy: Story = {
  args: {
    tree: [
      page(
        "product",
        "SoloLab v2",
        [
          page(
            "notes",
            "笔记模块",
            [
              page("library", "库视图与层级连接线", [page("spec", "交互细节清单")]),
              page("trash", "废纸篓"),
            ],
            { icon: "📝", updatedAt: hoursAgo(1) },
          ),
          page("coding", "Coding 工作台", [page("acp", "ACP 协议接入")], {
            icon: "💻",
            updatedAt: hoursAgo(4),
          }),
        ],
        { icon: "🚀", updatedAt: hoursAgo(1) },
      ),
      page("inbox", "收件箱", [page("blank", "")], { icon: "📥", updatedAt: hoursAgo(9) }),
    ],
  },
};

export const Empty: Story = {
  args: {
    tree: [],
  },
};

export const Narrow: Story = {
  args: WithPages.args,
  decorators: [
    (Story) => (
      <div className="flex h-[80dvh] w-96 border border-border bg-background text-foreground">
        <Story />
      </div>
    ),
  ],
};
