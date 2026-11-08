import type { Meta, StoryObj } from "@storybook/react-vite";
import { FileTreeRow } from "./file-tree.tsx";

const meta = {
  title: "组件/FileTreeRow 文件树行",
  component: FileTreeRow,
  args: {
    name: "coding-diff-panel.tsx",
    path: "apps/web/src/coding-diff-panel.tsx",
    depth: 0,
    isDirectory: false,
  },
} satisfies Meta<typeof FileTreeRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 单独一行，可以在控制面板里改各种状态。 */
export const Playground: Story = {};

/** 一棵小树：文件夹展开/收起、改动标记、被忽略的灰色、选中。 */
export const Tree: Story = {
  render: () => (
    <div className="w-72 py-1">
      <FileTreeRow name=".github" path=".github" depth={0} isDirectory />
      <FileTreeRow name="apps" path="apps" depth={0} isDirectory expanded changed />
      <FileTreeRow name="web" path="apps/web" depth={1} isDirectory expanded changed />
      <FileTreeRow
        name="main.tsx"
        path="apps/web/main.tsx"
        depth={2}
        isDirectory={false}
        mark="M"
      />
      <FileTreeRow
        name="notes.md"
        path="apps/web/notes.md"
        depth={2}
        isDirectory={false}
        mark="U"
        selected
      />
      <FileTreeRow name="old.ts" path="apps/web/old.ts" depth={2} isDirectory={false} mark="D" />
      <FileTreeRow name="node_modules" path="node_modules" depth={0} isDirectory ignored />
      <FileTreeRow name="CLAUDE.md" path="CLAUDE.md" depth={0} isDirectory={false} mark="M" />
      <FileTreeRow name="package.json" path="package.json" depth={0} isDirectory={false} />
    </div>
  ),
};
