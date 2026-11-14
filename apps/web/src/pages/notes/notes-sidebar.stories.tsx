import type { Meta, StoryObj } from "@storybook/react-vite";
import { NotesSidebar } from "./notes-sidebar.tsx";

const meta = {
  title: "笔记/左栏",
  component: NotesSidebar,
  args: {
    vaultName: "我的笔记",
    query: "",
    onQueryChange: () => {},
    onSelect: () => {},
    onCreate: () => {},
    onRemove: () => {},
    onCreateFolder: () => {},
    onRenameFolder: () => {},
    onRemoveFolder: () => {},
    onRequestMove: () => {},
    onMove: () => {},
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

/** 搜索框里有字时，树换成搜索结果：标题一行，命中处的一小段在下面，命中的词标出来。 */
export const SearchResults: Story = {
  args: {
    tree: [],
    query: "electron",
    selectedPath: "Electron 踩坑",
    results: [
      { path: "Electron 踩坑", title: "Electron 踩坑", snippet: "子 WebView 要开 unstable 特性…" },
      {
        path: "00-Inbox/周会",
        title: "周会",
        snippet: "…讨论了 Electron 打包的事，签名和公证放到下周，先把本机发布跑通，再看自动更新…",
      },
      { path: "只有标题命中 Electron", title: "只有标题命中 Electron", snippet: "" },
    ],
  },
};

export const SearchNoResults: Story = { args: { tree: [], query: "没有这个词", results: [] } };

/** 文件夹在前，里面有笔记。右键有新建、重命名、移到…、移到废纸篓；也能直接拖到文件夹上。 */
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
