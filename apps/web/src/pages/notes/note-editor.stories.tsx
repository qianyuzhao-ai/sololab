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

/** 完整排版核对：页面标题与正文对齐、H1-H6 与可折叠标题、行内样式、列表、待办、引用、代码块、表格、高亮底色。 */
export const TypographyShowcase: Story = {
  render: () => (
    <div className="@container min-h-screen bg-background text-foreground">
      <article className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col pb-16">
        <header className="flex flex-col gap-2.5 pt-14 pb-7 @max-[560px]:pt-8 @max-[560px]:pb-5">
          <div className="px-15.5 text-4xl leading-none @max-[560px]:pr-7 @max-[560px]:pl-14">
            📝
          </div>
          <h1 className="px-15.5 text-[2rem] leading-[1.25] font-bold tracking-[-0.02em] @max-[560px]:pr-7 @max-[560px]:pl-14 @max-[560px]:text-[1.75rem]">
            SoloLab 笔记排版视觉核对
          </h1>
        </header>
        <NoteEditor
          linkTargets={[{ id: "ref-1", title: "设计规范", icon: "🎨", trail: "项目" }]}
          initialContent={[
            {
              type: "paragraph",
              content: [
                { type: "text", text: "这是一段中英文混排正文，用来核对 ", styles: {} },
                { type: "text", text: "16px 字号与 1.7 行高", styles: { bold: true } },
                { type: "text", text: " 的阅读舒适度。这里包含 ", styles: {} },
                { type: "text", text: "inline code", styles: { code: true } },
                { type: "text", text: "、", styles: {} },
                {
                  type: "link",
                  href: "https://example.com",
                  content: [{ type: "text", text: "外部链接", styles: {} }],
                },
                { type: "text", text: "，以及指向 ", styles: {} },
                { type: "noteLink", props: { id: "ref-1" } },
                { type: "text", text: " 的双向链接。", styles: {} },
              ],
            },
            {
              type: "paragraph",
              content:
                "第二段正文用来观察段与段之间的呼吸感：长文阅读时，段落之间比列表项略宽一点，既不会显得松散，也不会粘连成一整堵文字墙。",
            },
            { type: "heading", props: { level: 1 }, content: "一级标题 H1（26px）" },
            { type: "paragraph", content: "一级标题明显小于 32px 页面主标题，层级清晰不倒挂。" },
            { type: "heading", props: { level: 2 }, content: "二级标题 H2（21px）" },
            { type: "paragraph", content: "二级标题负责章节划分，字重 600，与 H1 拉开层次。" },
            { type: "heading", props: { level: 3 }, content: "三级标题 H3（18px）" },
            { type: "heading", props: { level: 4 }, content: "四级标题 H4（16px）" },
            { type: "heading", props: { level: 5 }, content: "五级标题 H5（15px）" },
            { type: "heading", props: { level: 6 }, content: "六级标题 H6（14px 弱化）" },
            {
              type: "heading",
              props: { level: 2, isToggleable: true },
              content: "可折叠二级标题（箭头居中对齐）",
              children: [{ type: "paragraph", content: "展开后显示的段落内容。" }],
            },
            { type: "divider" },
            { type: "bulletListItem", content: "无序列表第一项" },
            {
              type: "bulletListItem",
              content: "无序列表第二项（带嵌套）",
              children: [
                { type: "bulletListItem", content: "二级嵌套列表项，左侧有浅色缩进线" },
                { type: "bulletListItem", content: "另一条二级嵌套列表项" },
              ],
            },
            { type: "numberedListItem", content: "有序列表：先确认信息架构" },
            { type: "numberedListItem", content: "有序列表：再微调间距与对比度" },
            {
              type: "checkListItem",
              props: { checked: true },
              content: "已完成的待办（文字变淡）",
            },
            { type: "checkListItem", props: { checked: false }, content: "待处理的检查项" },
            {
              type: "toggleListItem",
              content: "可折叠列表项",
              children: [{ type: "paragraph", content: "折叠列表里的补充说明。" }],
            },
            {
              type: "quote",
              content: "好的排版应当隐身：读者感受到的是清晰的结构与节奏，而不是样式本身。",
            },
            {
              type: "codeBlock",
              props: { language: "typescript" },
              content:
                'export function formatCount(count: number): string {\n  return count.toLocaleString("zh-CN") + " 字";\n}',
            },
            {
              type: "table",
              content: {
                type: "tableContent",
                headerRows: 1,
                rows: [
                  { cells: ["元素", "字号", "说明"] },
                  { cells: ["页面主标题", "32px", "与正文左边界对齐"] },
                  { cells: ["正文段落", "16px", "行高 1.7，段距舒展"] },
                  { cells: ["代码块", "14px", "带边框、顶栏分隔与语言切换"] },
                ],
              },
            },
            {
              type: "paragraph",
              props: { backgroundColor: "blue" },
              content: "带蓝色高亮底色的提示块（验证深浅色模式可读性）。",
            },
            {
              type: "paragraph",
              props: { backgroundColor: "yellow" },
              content: "带黄色高亮底色的提醒块。",
            },
            {
              type: "mindmap",
              props: { outline: "- 笔记视觉\n  - 标题层级\n  - 间距节奏\n  - 块级细节" },
            },
          ]}
        />
      </article>
    </div>
  ),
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
