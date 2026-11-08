import type { Meta, StoryObj } from "@storybook/react-vite";
import { CodeEditor, DEFAULT_EDITOR_OPTIONS } from "./code-editor.tsx";

const sample = `import { useState } from "react";

/** 一个计数器。 */
export function Counter({ start = 0 }: { start?: number }) {
  const [count, setCount] = useState(start);
  if (count > 10) {
\t\treturn <p className="text-sm">太多了，这一行特别长，用来看自动换行：在窄的编辑区里，长代码会折到下一行，行号只在第一行。</p>;
  }
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}
`;

const meta = {
  title: "组件/CodeEditor 代码编辑器",
  component: CodeEditor,
  parameters: { layout: "fullscreen" },
  args: { path: "counter.tsx", value: sample, options: DEFAULT_EDITOR_OPTIONS },
  decorators: [
    (Story) => (
      <div className="h-96 border border-border">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CodeEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 默认：自动换行、缩进参考线、Tab 缩进。⌘S 触发保存，⌘F 搜索。 */
export const Default: Story = {};

/** 显示空白字符、不换行、制表符宽度 2。 */
export const Whitespace: Story = {
  args: {
    options: { ...DEFAULT_EDITOR_OPTIONS, wrap: false, showWhitespace: true, tabSize: 2 },
  },
};

/** 只读。 */
export const ReadOnly: Story = { args: { readOnly: true } };

/** Markdown 文件。 */
export const Markdown: Story = {
  args: {
    path: "notes.md",
    value: "# 标题\n\n一段**加粗**和[链接](https://example.com)。\n\n- 列表\n",
  },
};
