import type { PageTreeNode } from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { NotesSidebar } from "./notes-sidebar.tsx";

const meta = {
  title: "笔记/左栏",
  component: NotesSidebar,
  args: {
    query: "",
    onQueryChange: () => {},
    onSelect: () => {},
    onCreate: () => {},
    onRemove: () => {},
    onRequestMove: () => {},
    onMove: () => {},
    onOpenLibrary: () => {},
    onOpenTrash: () => {},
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
    selectedId: "1",
    results: [
      { id: "1", title: "Electron 踩坑", snippet: "子 WebView 要开 unstable 特性…" },
      {
        id: "2",
        title: "周会",
        snippet: "…讨论了 Electron 打包的事，签名和公证放到下周，先把本机发布跑通，再看自动更新…",
      },
      { id: "3", title: "只有标题命中 Electron", snippet: "" },
    ],
  },
};

export const SearchNoResults: Story = { args: { tree: [], query: "没有这个词", results: [] } };

export const PageLayout: Story = {
  args: {
    tree: [
      { id: "inbox", title: "收件箱", icon: "📥", children: [] },
      { id: "wealth", title: "Wealth", icon: "💰", children: [] },
      { id: "intelligence", title: "Intelligence", icon: "🧠", children: [] },
      { id: "work", title: "Work", icon: "💼", children: [] },
      { id: "design", title: "UI/UX", icon: "🎨", children: [] },
      { id: "new", title: "新页面", children: [] },
    ],
  },
};

const page = (id: string, title: string, children: PageTreeNode[] = []): PageTreeNode => ({
  id,
  title,
  children,
});

/**
 * 页面里能再放页面。有子页面时，悬停该行把图标换成箭头；右边出现「+」建子页面。
 * 右键有新建子页面、移到…、移到废纸篓。拖到一行中间是放进去，拖到上下边缘是排顺序。
 * 展开了哪些记在本机，所以这里第一次看是全收起的，点「全部展开」看整棵树。
 */
export const WithPages: Story = {
  args: {
    selectedId: "ux",
    tree: [
      page("inbox", "收件箱", [page("ux", "Jarvis UI-UX 快速上手方法"), page("blank", "")]),
      page("project", "项目", [
        page("sololab", "SoloLab", [
          page("weekly", "周会记录"),
          page("harness", "Harness 工程：往深处理一个很长很长很长的标题"),
        ]),
      ]),
      page("scratch", "随手记"),
    ],
  },
};

export const LibraryOpen: Story = {
  args: {
    libraryOpen: true,
    tree: [
      page("inbox", "收件箱", [page("ux", "Jarvis UI-UX 快速上手方法")]),
      page("project", "项目", [page("sololab", "SoloLab")]),
    ],
  },
};
