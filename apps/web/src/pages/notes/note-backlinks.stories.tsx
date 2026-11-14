import type { Meta, StoryObj } from "@storybook/react-vite";
import { NoteBacklinksButton } from "./note-backlinks.tsx";

const meta = {
  title: "笔记/反向链接",
  component: NoteBacklinksButton,
  args: { onSelect: () => {} },
  decorators: [
    (Story) => (
      <div className="flex min-h-80 justify-end">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteBacklinksButton>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithBacklinks: Story = {
  args: {
    load: async () => [
      { id: "1", title: "周会记录" },
      { id: "2", title: "笔记体验优化" },
      { id: "3", title: "一个标题特别长的笔记用来看看折行以后是什么样子的" },
      { id: "4", title: "" },
    ],
  },
};

export const Many: Story = {
  args: {
    load: async () =>
      Array.from({ length: 40 }, (_, index) => ({
        id: String(index),
        title: `第 ${index + 1} 篇`,
      })),
  },
};

export const Empty: Story = { args: { load: async () => [] } };

export const Failed: Story = {
  args: {
    load: async () => {
      throw new Error("读不到");
    },
  },
};
