import type { Meta, StoryObj } from "@storybook/react-vite";
import { NotesSidebar } from "./notes-sidebar.tsx";

const meta = {
  title: "笔记/左栏",
  component: NotesSidebar,
  args: {
    vaultName: "我的笔记",
    onSelect: () => {},
    onCreate: () => {},
    onRemove: () => {},
    onChangeVault: () => {},
    onRevealVault: () => {},
  },
  decorators: [
    (Story) => (
      <div className="flex h-96">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NotesSidebar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: { tree: [] } };

/** 文件夹在前，里面有笔记；右键笔记能删，右键文件夹能在里面新建。 */
export const WithNotes: Story = {
  args: {
    selectedPath: "00-Inbox/Jarvis UI-UX 快速上手方法",
    tree: [
      {
        kind: "folder",
        name: "00-Inbox",
        path: "00-Inbox",
        children: [
          {
            kind: "note",
            title: "Jarvis UI-UX 快速上手方法",
            path: "00-Inbox/Jarvis UI-UX 快速上手方法",
          },
          { kind: "note", title: "未命名", path: "00-Inbox/未命名" },
        ],
      },
      { kind: "folder", name: "01-Project", path: "01-Project", children: [] },
      {
        kind: "folder",
        name: "Agent 工程",
        path: "Agent 工程",
        children: [
          {
            kind: "note",
            title: "Harness 工程：往深处理一个很长很长很长的标题",
            path: "Agent 工程/Harness",
          },
        ],
      },
      { kind: "note", title: "随手记", path: "随手记" },
    ],
  },
};
