import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { NoteBreadcrumbs } from "./note-breadcrumbs.tsx";
import { PageIconPicker } from "./page-icon-picker.tsx";
import { PageTreeRow } from "./page-tree-row.tsx";

const meta = {
  title: "笔记/页面图标",
  component: PageIconPicker,
  args: { onChange: async () => {} },
} satisfies Meta<typeof PageIconPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => {
    const [icon, setIcon] = useState<string | null>(null);
    return (
      <div className="flex max-w-2xl flex-col gap-6 p-6">
        <NoteBreadcrumbs trail={[{ id: "page", title: "新页面", icon }]} onSelect={() => {}} />
        <div>
          <header className="group/note-title flex flex-col items-start gap-2.5 pt-14 pb-7">
            <PageIconPicker
              hideAddUntilHover
              icon={icon}
              onChange={async (next) => setIcon(next)}
            />
            <h1 className="text-[2rem] leading-[1.25] font-bold tracking-[-0.02em]">新页面</h1>
          </header>
          <p>第一行正文。悬停标题或上方留白时显示添加图标。</p>
        </div>
        <PageTreeRow title="新页面" icon={icon} depth={0} hasChildren={false} onOpen={() => {}} />
      </div>
    );
  },
};
export const WithIcon: Story = { args: { icon: "📚" } };
export const Saving: Story = {
  args: { icon: "📚", onChange: () => new Promise((resolve) => setTimeout(resolve, 3000)) },
};
export const Failed: Story = {
  args: {
    icon: "📚",
    onChange: async () => {
      throw new Error("保存失败，请重试。");
    },
  },
};
