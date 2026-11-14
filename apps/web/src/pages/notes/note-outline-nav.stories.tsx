import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { NoteEditor, type NoteEditorHandle } from "./note-editor.tsx";
import type { NoteHeading } from "./note-outline.ts";
import { NoteOutlineNav } from "./note-outline-nav.tsx";
import { NotePaneLayout } from "./note-pane-layout.tsx";

const meta = {
  title: "笔记/标题目录",
  component: NoteOutlineNav,
  args: { headings: [], onNavigate: () => {} },
} satisfies Meta<typeof NoteOutlineNav>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  decorators: [
    (Story) => (
      <div className="@container min-h-80">
        <Story />
      </div>
    ),
  ],
};

export const Editable: Story = {
  render: () => {
    const editor = useRef<NoteEditorHandle>(null);
    const [headings, setHeadings] = useState<NoteHeading[]>([]);
    const [wordCount, setWordCount] = useState(0);
    return (
      <div className="flex h-[80dvh] bg-background text-foreground">
        <NotePaneLayout
          trail={[
            { id: "1", title: "项目" },
            { id: "2", title: "笔记体验优化" },
          ]}
          onSelect={() => {}}
          headings={headings}
          wordCount={wordCount}
          onNavigate={(id) => editor.current?.scrollToHeading(id)}
          loadBacklinks={async () => [{ id: "3", title: "周会记录" }]}
        >
          <div className="mx-auto min-w-0 max-w-3xl flex-1 pt-16 pb-10">
            <NoteEditor
              ref={editor}
              onHeadingsChange={setHeadings}
              onWordCountChange={setWordCount}
              initialContent={[
                { type: "heading", props: { level: 1 }, content: "笔记体验优化" },
                { type: "paragraph", content: "修改标题、输入 / 新建标题，目录会实时更新。" },
                ...Array.from({ length: 5 }, (_, index) => [
                  { type: "heading", props: { level: 2 }, content: `第 ${index + 1} 节` },
                  {
                    type: "paragraph",
                    content: "用于验证目录定位和独立滚动的合成正文。".repeat(20),
                  },
                  { type: "heading", props: { level: 3 }, content: "同名子标题" },
                ]).flat(),
                {
                  type: "toggleListItem",
                  content: "折叠内容",
                  children: [{ type: "heading", props: { level: 2 }, content: "折叠块里的标题" }],
                },
                { type: "heading", props: { level: 1 }, content: "" },
              ]}
            />
          </div>
        </NotePaneLayout>
      </div>
    );
  },
};

export const Narrow: Story = {
  ...Editable,
  decorators: [
    (Story) => (
      <div className="w-[420px]">
        <Story />
      </div>
    ),
  ],
};
