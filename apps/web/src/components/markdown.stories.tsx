import type { Meta, StoryObj } from "@storybook/react-vite";
import { Markdown } from "./markdown.tsx";
// 覆盖各种 Markdown 语法的样例
import sharedSamples from "./markdown-samples.md?raw";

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

const codingReplySample = `已经熟悉完仓库规范和 Coding 对话界面的代码结构了。目前与「模型回复样式与细节」直接相关的核心模块如下：

1. **会话容器与滚动布局**：[coding-main.tsx](file:///project/apps/web/src/pages/coding/coding-main.tsx)
   - 使用 [message-scroller.tsx](file:///project/apps/web/src/components/ui/message-scroller.tsx) 承载多轮 \`turns\`，处理自动贴底滚动、渐隐遮罩与轮次导航。
2. **单轮时间线与过程折叠**：[coding-timeline.tsx](file:///project/apps/web/src/pages/coding/coding-timeline.tsx)
   - 渲染用户气泡（\`Bubble\`）、模型正文回复（\`Message\`）与中间「进度更新」。
   - 包含回复进行中与结束后的「执行过程」自动分组折叠逻辑。
3. **Markdown 与代码块渲染**：[markdown.tsx](file:///project/apps/web/src/components/markdown.tsx)
   - 基于 \`react-markdown\` + \`remark-gfm\`，配合流式 Shiki 高亮展示代码块。

接下来你想重点优化哪些部分？你可以直接告诉我具体想改的点。`;

const meta = {
  title: "组件/Markdown 回复内容",
  component: Markdown,
  args: { text: sample },
  decorators: [
    (Story) => (
      <div className="w-[680px] rounded-2xl border border-border bg-background px-6 py-5 text-base text-foreground">
        {Story()}
      </div>
    ),
  ],
} satisfies Meta<typeof Markdown>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 标题、列表、表格、代码块、引用、行内代码、链接。 */
export const AllElements: Story = {};

/** 典型 Coding 长回复：多级列表、中英混排、行内代码与文件链接间距。 */
export const CodingReply: Story = {
  args: { text: codingReplySample },
};

/** 模型回复里夹的 HTML 不会被执行，当普通文字显示。 */
export const RawHtml: Story = {
  args: { text: "这里有一段 <b>HTML</b> 和 <script>alert(1)</script>" },
};

/** 跟 iOS 共用的验收样例（fixtures/markdown/samples.md）：两端对着同一份看支持哪些语法。 */
export const SharedSamples: Story = { args: { text: sharedSamples } };
