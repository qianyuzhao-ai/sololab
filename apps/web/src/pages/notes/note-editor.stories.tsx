import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { NoteEditor } from "./note-editor.tsx";

const meta = {
  title: "笔记/编辑器",
  component: NoteEditor,
} satisfies Meta<typeof NoteEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

const clipboardSample = 'const title = "你好 <SoloLab>";\n\tconsole.log(title);  \n\n// end\n';

export const CopyVerification: Story = {
  render: () => {
    const [pasted, setPasted] = useState<string>();
    return (
      <div className="flex flex-col gap-4">
        <NoteEditor
          initialContent={[
            { type: "paragraph", content: "这段正文不应被复制。" },
            { type: "codeBlock", props: { language: "typescript" }, content: clipboardSample },
            { type: "codeBlock", props: { language: "python" }, content: 'print("另一个代码块")' },
          ]}
        />
        <textarea
          aria-label="粘贴复制结果"
          placeholder="点击第一个代码块的复制按钮，再在这里粘贴"
          className="min-h-32 rounded-lg border p-2 font-mono"
          value={pasted ?? ""}
          onChange={(event) => setPasted(event.target.value)}
        />
        <output aria-live="polite">
          {pasted === undefined
            ? "等待粘贴"
            : pasted === clipboardSample
              ? "逐字符一致：仅包含当前代码块，缩进、空行、尾随空格和末尾换行均保留。"
              : "内容不一致"}
        </output>
        <pre>{pasted === undefined ? "" : JSON.stringify(pasted)}</pre>
      </div>
    );
  },
};

export const CodeBlocks: Story = {
  args: {
    initialContent: [
      {
        type: "codeBlock",
        props: { language: "typescript" },
        content:
          'const greeting: string = "Hello SoloLab";\nconsole.log(greeting);\n// ' +
          "long line ".repeat(30),
      },
      {
        type: "codeBlock",
        props: { language: "python" },
        content: 'def greet(name):\n    return f"Hello {name}"',
      },
      { type: "codeBlock", props: { language: "text" }, content: "纯文本，不启用语法高亮。" },
    ],
  },
};

/** 各种自带的块，加一个自定义块（思维导图占位）。 */
export const AllBlocks: Story = {
  args: {
    initialContent: [
      { type: "heading", props: { level: 1 }, content: "Jarvis：UI/UX 快速上手方法" },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "7 条原则、一个每个功能都走一遍的 ", styles: {} },
          { type: "text", text: "8 步流程", styles: { bold: true } },
          { type: "text", text: "，示例都用 Jarvis。", styles: {} },
        ],
      },
      { type: "heading", props: { level: 2 }, content: "核心原则" },
      { type: "numberedListItem", content: "先定任务，再画界面。" },
      { type: "numberedListItem", content: "一屏一个主操作。" },
      { type: "checkListItem", props: { checked: true }, content: "任务卡" },
      { type: "checkListItem", content: "用户流程" },
      { type: "quote", content: "状态永远可见：系统在做什么、做到哪、卡在哪。" },
      {
        type: "toggleListItem",
        content: "点开看细节",
        children: [{ type: "paragraph", content: "折叠块里面的内容。" }],
      },
      {
        type: "codeBlock",
        props: { language: "typescript" },
        content: "const answer: number = 42;",
      },
      {
        type: "table",
        content: {
          type: "tableContent",
          rows: [
            { cells: ["步骤", "做什么", "时间"] },
            { cells: ["1 任务卡", "写：谁、在什么场景、要完成什么", "15 分钟"] },
            { cells: ["2 用户流程", "画正常路径，再补异常分支", "30 分钟"] },
          ],
        },
      },
      { type: "mindmap", props: { outline: "- UI/UX\n  - 原则\n  - 流程\n  - 检查清单" } },
      { type: "paragraph" },
    ],
  },
};

/** 把 onChange 拿到的文档原样打出来，确认自定义块的数据跟着文档走。 */
export const ShowsDocumentJson: Story = {
  render: () => {
    const [json, setJson] = useState("（改一下上面的内容）");
    return (
      <div className="flex flex-col gap-4">
        <NoteEditor
          initialContent={[{ type: "mindmap" }, { type: "paragraph", content: "打 / 试试菜单" }]}
          onChange={(document) => setJson(JSON.stringify(document, null, 2))}
        />
        <pre data-selectable className="max-h-80 overflow-auto rounded-lg bg-muted p-3 text-xs">
          {json}
        </pre>
      </div>
    );
  },
};

/**
 * 笔记之间的链接：打 @ 选一篇笔记；链接显示目标现在的标题，目标不在了显示成灰的。
 * 打 / 选「子页面」：这里假装新建的是「读书笔记」，会在那一行放一个指向它的链接。
 */
export const NoteLinks: Story = {
  render: () => {
    const [opened, setOpened] = useState("（点一下链接）");
    return (
      <div className="flex flex-col gap-4">
        <NoteEditor
          linkTargets={[
            { id: "1", title: "周会记录", trail: "收件箱" },
            { id: "2", title: "Inbox 整理办法", trail: "方法 / 整理" },
            { id: "3", title: "读书笔记", trail: "" },
          ]}
          onOpenNote={setOpened}
          onCreateSubpage={async () => "3"}
          initialContent={[
            {
              type: "paragraph",
              content: [
                "上周的结论见 ",
                { type: "noteLink", props: { id: "1" } },
                "，这一篇已经删了：",
                { type: "noteLink", props: { id: "不存在" } },
              ],
            },
            {
              type: "heading",
              props: { level: 2 },
              content: ["标题里的链接 ", { type: "noteLink", props: { id: "2" } }],
            },
            { type: "paragraph", content: "在这里打 @ 试试" },
          ]}
        />
        <p className="text-sm text-muted-foreground">打开的笔记：{opened}</p>
      </div>
    );
  },
};
