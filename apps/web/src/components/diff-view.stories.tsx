import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { type DiffFile, parseFilePatch } from "../lib/coding/diff.ts";
import { DiffFileList, DiffFileSection, DiffStat } from "./diff-view.tsx";

const updated: DiffFile = {
  path: "apps/web/src/lib/coding/diff.ts",
  patch: [
    "diff --git a/apps/web/src/lib/coding/diff.ts b/apps/web/src/lib/coding/diff.ts",
    "--- a/apps/web/src/lib/coding/diff.ts",
    "+++ b/apps/web/src/lib/coding/diff.ts",
    "@@ -32,4 +32,4 @@",
    ' import type { CodingTurn } from "./thread-reducer.ts";',
    " ",
    "-type DiffFile = { path: string; patch: string };",
    '+export type DiffFile = { path: string; patch: string; kind?: "add" | "delete" };',
    " ",
    "@@ -81,3 +81,4 @@ export function splitUnifiedDiff(diff: string) {",
    "   if (!diff.trim()) return [];",
    "   const files = new Map<string, string>();",
    "+  // 这一行很长很长，用来看自动换行的效果：在窄面板里，长代码会折到下一行，行号只出现在第一行，背景色和左侧色条跟着整段走。",
    "   return files;",
  ].join("\n"),
};

const added: DiffFile = {
  path: "docs/notes.md",
  kind: "add",
  patch: "# 新文件\n\n第一段内容。\n",
};

const removed: DiffFile = {
  path: "scripts/old.sh",
  kind: "delete",
  patch: "#!/bin/sh\necho old\n",
};

const binary: DiffFile = {
  path: "assets/logo.png",
  patch:
    "diff --git a/assets/logo.png b/assets/logo.png\nBinary files a/assets/logo.png and b/assets/logo.png differ\n",
};

function Section({ file, defaultOpen = true }: { file: DiffFile; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <DiffFileSection file={file} diff={parseFilePatch(file)} open={open} onOpenChange={setOpen} />
  );
}

const meta = {
  title: "组件/DiffView 代码改动",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** 修改过的文件：段与段之间显示跳过了几行，左边是新旧两栏行号。 */
export const Updated: Story = { render: () => <Section file={updated} /> };

/** 新建和删除的文件：整份都是绿色或红色。 */
export const AddedAndDeleted: Story = {
  render: () => (
    <>
      <Section file={added} />
      <Section file={removed} />
    </>
  ),
};

/** 收起时只剩文件头。 */
export const Collapsed: Story = { render: () => <Section file={updated} defaultOpen={false} /> };

/** 二进制文件不显示内容。 */
export const Binary: Story = { render: () => <Section file={binary} /> };

/** 文件清单：文件名、目录、增删数，点一下跳到对应文件。 */
export const FileList: Story = {
  render: () => (
    <div className="w-72 border border-border">
      <DiffFileList
        files={[updated, added, removed, binary].map((file) => {
          const { additions, deletions } = parseFilePatch(file);
          return { path: file.path, additions, deletions };
        })}
        onSelect={() => {}}
      />
    </div>
  ),
};

/** 增删数单独使用。 */
export const Stat: Story = {
  render: () => (
    <div className="flex flex-col gap-2 p-4">
      <DiffStat additions={4} deletions={2} />
      <DiffStat additions={257} deletions={0} />
      <DiffStat additions={0} deletions={12} />
    </div>
  ),
};
