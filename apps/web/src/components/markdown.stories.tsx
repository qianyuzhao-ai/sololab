import type { Meta, StoryObj } from "@storybook/react-vite";
// 两端共用的 Markdown 样例，iOS 那边用同一份验收（fixtures/README.md）
import sharedSamples from "../../../../fixtures/markdown/samples.md?raw";
import { Markdown } from "./markdown.tsx";

const sample = `## 本周进展

P0 骨架已经能在本地跑通，下周开始做登录。几个要点：

- 服务端和网页前端能一起启动
- 设计 token 换成 Figma 导出的版本
- CI 在每个 PR 上跑检查

| 步骤 | 内容 | 状态 |
|---|---|---|
| 5 | 设计 token | 已完成 |
| 8 | 部署 | 未开始 |

\`\`\`bash
pnpm install
pnpm dev
\`\`\`

> 做登录前别部署到线上，现在所有接口都没有登录校验。

行内代码 \`pnpm smoke\`，链接 [Cloudflare](https://developers.cloudflare.com)。`;

const meta = {
  title: "组件/Markdown 回复内容",
  component: Markdown,
  args: { text: sample },
  decorators: [
    (Story) => <div className="w-[600px] rounded-bubble bg-muted px-5 py-3">{Story()}</div>,
  ],
} satisfies Meta<typeof Markdown>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 标题、列表、表格、代码块、引用、行内代码、链接。 */
export const AllElements: Story = {};

/** 模型回复里夹的 HTML 不会被执行，当普通文字显示。 */
export const RawHtml: Story = {
  args: { text: "这里有一段 <b>HTML</b> 和 <script>alert(1)</script>" },
};

/** 跟 iOS 共用的验收样例（fixtures/markdown/samples.md）：两端对着同一份看支持哪些语法。 */
export const SharedSamples: Story = { args: { text: sharedSamples } };
