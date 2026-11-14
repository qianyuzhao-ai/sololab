import type { Meta, StoryObj } from "@storybook/react-vite";
import { NoteExportButton } from "./note-export-button.tsx";

const meta = {
  title: "笔记/导出",
  component: NoteExportButton,
  args: { onExport: async () => {} },
} satisfies Meta<typeof NoteExportButton>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Exporting: Story = {
  args: { onExport: () => new Promise((resolve) => setTimeout(resolve, 3000)) },
};
export const Failed: Story = {
  args: {
    onExport: async () => {
      throw new Error("附件不存在，请重新上传后导出。");
    },
  },
};
