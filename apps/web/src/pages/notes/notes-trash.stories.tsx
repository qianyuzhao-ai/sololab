import type { TrashedPage } from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCallback, useState } from "react";
import { NotesTrashPage } from "./notes-trash.tsx";

const meta = {
  title: "笔记/废纸篓",
  component: NotesTrashPage,
  args: {
    load: async (): Promise<TrashedPage[]> => [],
    onRestore: async () => {},
    onPurge: async () => {},
  },
  decorators: [
    (Story) => (
      <div className="flex h-[80dvh] bg-background text-foreground">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NotesTrashPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

/** 能放回去、能彻底删除（会先问一句）。这里的操作只改示例自己的列表。 */
export const WithPages: Story = {
  render: () => {
    const [pages, setPages] = useState<TrashedPage[]>([
      { id: "1", title: "周会记录", deletedAt: daysAgo(0) },
      {
        id: "2",
        title:
          "一个标题特别长的页面用来看看放不下的时候是什么样子，再长一点再长一点再长一点再长一点",
        deletedAt: daysAgo(12),
      },
      { id: "3", title: "", deletedAt: daysAgo(29.5) },
    ]);
    const load = useCallback(async () => pages, [pages]);
    const drop = async (id: string) => setPages((all) => all.filter((page) => page.id !== id));
    return <NotesTrashPage load={load} onRestore={drop} onPurge={drop} />;
  },
};

export const Many: Story = {
  args: {
    load: async () =>
      Array.from({ length: 40 }, (_, index) => ({
        id: String(index),
        title: `第 ${index + 1} 页`,
        deletedAt: daysAgo(index % 30),
      })),
  },
};

export const Empty: Story = {};

export const Failed: Story = {
  args: {
    load: async () => {
      throw new Error("读不到");
    },
  },
};

/** 放回去失败时，原因显示在列表上面。 */
export const RestoreFailed: Story = {
  args: {
    load: async () => [{ id: "1", title: "周会记录", deletedAt: daysAgo(3) }],
    onRestore: async () => {
      throw new Error("废纸篓里没有这个页面");
    },
  },
};
