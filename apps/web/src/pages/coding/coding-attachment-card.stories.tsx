import type { Meta, StoryObj } from "@storybook/react-vite";
import { CodingAttachmentCard } from "./coding-attachment-card.tsx";

const meta = {
  title: "Coding/附件卡片",
  component: CodingAttachmentCard,
  args: { name: "研究报告.pdf", path: "/example/研究报告.pdf", kind: "file", onRemove: () => {} },
} satisfies Meta<typeof CodingAttachmentCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const CommonFormats: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-3 rounded-xl bg-muted p-3">
      <CodingAttachmentCard
        name="test-demo"
        path="/example/test-demo"
        kind="folder"
        onRemove={() => {}}
      />
      {[
        "研究报告.pdf",
        "需求文档.docx",
        "统计数据.xlsx",
        "演示方案.pptx",
        "AGENTS.md",
        "server.ts",
        "config.json",
        "备份.zip",
        "访谈.mp3",
        "演示.mp4",
        "笔记.txt",
        "未知格式.custom",
      ].map((name) => (
        <CodingAttachmentCard
          key={name}
          name={name}
          path={`/example/${name}`}
          kind="file"
          onRemove={() => {}}
        />
      ))}
    </div>
  ),
};

export const LongName: Story = { args: { name: "一个很长很长的文件名用于验证省略和完整提示.pdf" } };

export const SentReadOnly: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-muted p-4">
      <CodingAttachmentCard name="面试讲故事.mp4" path="/example/面试讲故事.mp4" kind="file" />
      <CodingAttachmentCard name="sololab" path="/example/sololab" kind="folder" />
    </div>
  ),
};
