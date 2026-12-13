import type { PendingPermission } from "@sololab/desktop/api";
import type { AgentTimelineItem } from "@/lib/coding/session-reducer.ts";

export type AgentOutputScenario = {
  id: string;
  title: string;
  description: string;
  items: AgentTimelineItem[];
  isRunning?: boolean;
  approvals?: PendingPermission[];
  answerable?: boolean;
  startedAtMs?: number;
  completedAtMs?: number;
};

const BASE_TIME = 1_760_000_000_000;

const DEMO_PREVIEW_SVG_BASE64 = btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="#18181b"/>
    <rect x="28" y="28" width="584" height="304" rx="14" fill="#27272a" stroke="#3f3f46" stroke-width="2"/>
    <rect x="52" y="56" width="160" height="16" rx="8" fill="#52525b"/>
    <rect x="52" y="92" width="536" height="96" rx="10" fill="#18181b" stroke="#3f3f46"/>
    <rect x="52" y="208" width="256" height="92" rx="10" fill="#18181b" stroke="#3f3f46"/>
    <rect x="332" y="208" width="256" height="92" rx="10" fill="#18181b" stroke="#3f3f46"/>
    <text x="320" y="146" fill="#e4e4e7" font-family="system-ui, sans-serif" font-size="18" text-anchor="middle">UI Prototype Screenshot Preview</text>
  </svg>`,
);

export const DEFAULT_MARKDOWN_SANDBOX_TEXT = `## 方案总结

我已经把 **Agent 输出排版** 的核心结构拆成了三层，这样后续改任何一层的间距、字号或视觉层级都互不干扰：

1. **过程层（Trace）**：把思考过程、读文件、命令输出折叠成紧凑摘要，默认不抢正文注意力。
2. **正文层（Markdown）**：控制中英混排行高、列表缩进、引用块边框与代码块内边距。
3. **动作层（Card）**：权限审批、执行计划和提问问卷用独立卡片承载，跟普通文字拉开层次。

### 关键对比

| 模块 | 当前状态 | 建议调整方向 | 优先级 |
| :--- | :--- | :--- | :---: |
| 思考过程 | 折叠细线样式 | 展开后增加轻微左边框层次 | P0 |
| 代码块 | 固定圆角 + 复制按钮 | 补齐语言标签与长代码折叠 | P1 |
| 表格 | 默认宽度撑开 | 超宽时增加横向平滑滚动阴影 | P1 |

> 提示：你可以在左侧编辑器里随意改写这段 Markdown，右侧会直接调用 \`apps/web\` 里的真实 \`CodingTimeline\` 和 \`Markdown\` 组件渲染。

### 代码示例

\`\`\`tsx
export function formatDuration(ms: number): string {
  if (ms < 1000) return \`\${ms}ms\`;
  return \`\${(ms / 1000).toFixed(1)}s\`;
}
\`\`\`

- [x] 验证深浅色 Token 与主应用一致
- [x] 支持切换字号（紧凑 / 标准 / 偏大）与内容宽度
- [ ] 根据评审意见微调标题间距与引用块样式
`;

const FULL_WORKFLOW_MARKDOWN = `已经定位并修复了 \`apps/web/src/components/markdown.tsx\` 里的代码块溢出问题，顺手补了单测。

### 改动说明

1. **代码块容器**：把外层 \`pre\` 改为独立横向滚动容器，避免超长命令行把整条消息撑出视野。
2. **表格换行策略**：普通文本列允许正常换行，数字和状态列保持 \`whitespace-nowrap\`，窄屏下不再挤成一团。

| 检查项 | 命令 | 结果 |
| :--- | :--- | :--- |
| 代码与格式 | \`pnpm lint\` | 通过（0 错误） |
| 类型检查 | \`pnpm typecheck\` | 通过 |
| 单元测试 | \`pnpm test\` | 18 passed (18) |

\`\`\`ts
// apps/web/src/components/markdown.tsx
const tableCellClass = "px-3 py-2 text-left align-top border-b border-border/60";
\`\`\`

> 如果你还想把工具调用折叠条做得更轻一点，可以在实验台里直接对比调整。`;

export const AGENT_OUTPUT_SCENARIOS: AgentOutputScenario[] = [
  {
    id: "full-workflow",
    title: "综合实战（完整一轮）",
    description: "包含用户提问、思考、执行计划、代码 Diff、命令输出和结构化 Markdown 回复",
    startedAtMs: BASE_TIME,
    completedAtMs: BASE_TIME + 14_800,
    items: [
      {
        type: "userMessage",
        id: "fw-u1",
        blocks: [
          {
            type: "text",
            text: "帮我排查 Agent 回复里超长代码块和宽表格把页面撑开的问题，修完跑一遍检查。",
          },
        ],
      },
      {
        type: "thought",
        id: "fw-th1",
        text: "先读取 markdown.tsx 和 styles.css 里跟 pre、table 相关的样式定义，确认是否缺少 overflow-x-auto 或 min-w-0 约束，再修改并跑检查。",
        startedAtMs: BASE_TIME + 200,
        completedAtMs: BASE_TIME + 1_900,
      },
      {
        type: "plan",
        id: "fw-plan",
        entries: [
          { content: "读取 markdown.tsx 与全局样式规则", priority: "high", status: "completed" },
          { content: "修复代码块与表格的横向溢出", priority: "high", status: "completed" },
          { content: "执行 lint、typecheck 与单测验证", priority: "medium", status: "completed" },
        ],
      },
      {
        type: "toolCall",
        id: "fw-tc1",
        toolCallId: "fw-read-md",
        title: "读取 apps/web/src/components/markdown.tsx",
        kind: "read",
        status: "completed",
        locations: [{ path: "/project/apps/web/src/components/markdown.tsx", line: 42 }],
        startedAtMs: BASE_TIME + 2_100,
        completedAtMs: BASE_TIME + 2_800,
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: "Showing lines 40-78 of 196 in apps/web/src/components/markdown.tsx",
            },
          },
        ],
      },
      {
        type: "toolCall",
        id: "fw-tc2",
        toolCallId: "fw-edit-md",
        title: "编辑 apps/web/src/components/markdown.tsx",
        kind: "edit",
        status: "completed",
        locations: [{ path: "/project/apps/web/src/components/markdown.tsx", line: 64 }],
        startedAtMs: BASE_TIME + 3_200,
        completedAtMs: BASE_TIME + 4_900,
        content: [
          {
            type: "diff",
            path: "/project/apps/web/src/components/markdown.tsx",
            oldText: `return <div className="my-3">{children}</div>;`,
            newText: `return <div className="my-3 max-w-full overflow-x-auto">{children}</div>;`,
          },
        ],
      },
      {
        type: "toolCall",
        id: "fw-tc3",
        toolCallId: "fw-run-test",
        title: "运行 pnpm test",
        kind: "execute",
        status: "completed",
        rawInput: { command: "pnpm --filter @sololab/web test" },
        locations: [],
        startedAtMs: BASE_TIME + 5_200,
        completedAtMs: BASE_TIME + 10_400,
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: "✓ test/markdown.test.tsx (6 tests) 42ms\n✓ src/pages/coding/coding-timeline.test.ts (12 tests) 18ms\nTest Files  2 passed (2)\nTests      18 passed (18)",
            },
          },
        ],
      },
      {
        type: "agentMessage",
        id: "fw-m1",
        text: FULL_WORKFLOW_MARKDOWN,
        blocks: [{ type: "text", text: FULL_WORKFLOW_MARKDOWN }],
        startedAtMs: BASE_TIME + 10_800,
        completedAtMs: BASE_TIME + 14_800,
      },
    ],
  },
  {
    id: "markdown-showcase",
    title: "Markdown 排版全集",
    description: "集中检验标题层级、列表、任务清单、表格、引用、行内代码、多语言高亮代码块与分隔线",
    startedAtMs: BASE_TIME,
    completedAtMs: BASE_TIME + 3_600,
    items: [
      {
        type: "userMessage",
        id: "md-u1",
        blocks: [
          { type: "text", text: "给我一份包含常见排版元素的结构化技术说明，方便核对样式。" },
        ],
      },
      {
        type: "agentMessage",
        id: "md-m1",
        text: `# 一级标题：消息排版规范检验

这是一段普通中文段落，包含 **加粗强调**、*斜体*、~~删除线~~、行内代码 \`CodingTimeline\` 以及一个外部链接 [SoloLab 文档](https://github.com/sololab)。

## 二级标题：有序与无序列表

1. 第一步：确认语义色变量在浅色与深色模式下都有足够对比度。
2. 第二步：检查嵌套列表的缩进和行距是否自然：
   - 子项 A：中英文混排（如 React 19 + Tailwind CSS v4）不要显得拥挤。
   - 子项 B：长句子折行后，左侧对齐线要稳定清晰。
3. 第三步：核对任务清单的勾选态样式：
   - [x] 完成基础字体与行高配置
   - [ ] 优化引用块与表格边框视觉权重

### 三级标题：引用与提示

> 设计原则：Agent 输出的内容密度通常很高，排版的核心不是“花哨”，而是让用户一眼分清「结论」「步骤」「代码」和「过程日志」。

---

### 四级标题：多语言代码块与表格

\`\`\`bash
pnpm dev:ui
pnpm --filter @sololab/ui-lab typecheck
\`\`\`

\`\`\`json
{
  "name": "@sololab/ui-lab",
  "port": 5174,
  "isolated": true
}
\`\`\`

| 元素 | 默认字号 | 建议关注点 | 示例 |
| :--- | :--- | :--- | :--- |
| 正文段落 | \`--coding-font-size\` | 行高与段间距 | 14px / 1.65 |
| 行内代码 | \`--coding-code-font-size\` | 背景对比度与左右 padding | \`pnpm dev:ui\` |
| 代码块 | 等宽字体 | 横向滚动与复制按钮位置 | \`\`\`ts ... \`\`\` |`,
        blocks: [],
      },
    ],
  },
  {
    id: "folded-progress",
    title: "多步骤折叠过程（进行中）",
    description: "模拟长任务期间多轮阶段汇报、连续思考与工具调用折叠组的展示效果",
    isRunning: true,
    startedAtMs: BASE_TIME,
    items: [
      {
        type: "userMessage",
        id: "fp-u1",
        blocks: [{ type: "text", text: "重构会话侧栏的筛选逻辑，并跑完所有测试和构建" }],
      },
      {
        type: "agentMessage",
        id: "fp-m1",
        text: "已经改完筛选逻辑并补好 4 条边界单测，接下来运行格式检查、类型检查和全量测试。",
        blocks: [
          {
            type: "text",
            text: "已经改完筛选逻辑并补好 4 条边界单测，接下来运行格式检查、类型检查和全量测试。",
          },
        ],
      },
      {
        type: "thought",
        id: "fp-th1",
        text: "先跑 web 侧单测确认筛选器没回归，再跑桌面端和根级检查。",
      },
      {
        type: "toolCall",
        id: "fp-tc1",
        toolCallId: "fp-web-test",
        title: "pnpm --filter @sololab/web test",
        kind: "execute",
        status: "completed",
        locations: [],
        content: [
          {
            type: "content",
            content: { type: "text", text: "✓ 46 passed (46)" },
          },
        ],
      },
      {
        type: "toolCall",
        id: "fp-tc2",
        toolCallId: "fp-read-err",
        title: "读取 apps/web/src/pages/coding/coding-sidebar.tsx",
        kind: "read",
        status: "completed",
        locations: [{ path: "/project/apps/web/src/pages/coding/coding-sidebar.tsx", line: 108 }],
        content: [],
      },
      {
        type: "agentMessage",
        id: "fp-m2",
        text: "发现一个未使用的导入触发了 Biome 警告，已清理，正在重新跑全量预检。",
        blocks: [
          {
            type: "text",
            text: "发现一个未使用的导入触发了 Biome 警告，已清理，正在重新跑全量预检。",
          },
        ],
      },
      {
        type: "thought",
        id: "fp-th2",
        text: "等待 pnpm check:pr 返回最终结果。",
      },
      {
        type: "toolCall",
        id: "fp-tc3",
        toolCallId: "fp-check-pr",
        title: "pnpm check:pr",
        kind: "execute",
        status: "in_progress",
        locations: [],
        content: [],
      },
    ],
  },
  {
    id: "approval-and-question",
    title: "权限审批 & 提问问卷",
    description: "可真实点击交互的 ApprovalCard 与 CodingQuestionnaire（底部会打印回调日志）",
    isRunning: true,
    answerable: true,
    startedAtMs: BASE_TIME,
    approvals: [
      {
        requestId: "lab-perm-1",
        sessionId: "lab-session",
        toolCall: {
          toolCallId: "lab-tc-run",
          title: "执行命令 pnpm release:local",
          kind: "execute",
          rawInput: { command: "pnpm release:local" },
        },
        options: [
          { optionId: "allow-once", name: "本次允许", kind: "allow_once" },
          { optionId: "allow-always", name: "总是允许", kind: "allow_always" },
          { optionId: "reject-once", name: "拒绝", kind: "reject_once" },
        ],
      },
    ],
    items: [
      {
        type: "userMessage",
        id: "aq-u1",
        blocks: [{ type: "text", text: "帮我设计一下新版本的消息工具栏，并打包验证" }],
      },
      {
        type: "agentMessage",
        id: "aq-m1",
        text: "动手改正式代码前，先跟你确认两个设计细节：",
        blocks: [{ type: "text", text: "动手改正式代码前，先跟你确认两个设计细节：" }],
      },
      {
        type: "toolCall",
        id: "aq-ask",
        toolCallId: "lab-ask-1",
        name: "ask_question",
        title: "Run ask_question",
        kind: "other",
        status: "completed",
        locations: [],
        content: [],
        rawInput: {
          questions: [
            {
              question: "工具调用折叠组默认想要哪种视觉重量？",
              is_multi_select: false,
              options: [
                "(Recommended) 极简文字行 + 左侧细引导线（更轻量）",
                "带浅灰边框的圆角卡片（层次更明显）",
              ],
            },
            {
              question: "消息底部的操作按钮（复制 / 重新生成）什么时候出现？",
              is_multi_select: false,
              options: ["(Recommended) 悬停显示，最后一条常驻", "每条消息都常驻显示"],
            },
          ],
        },
      },
      {
        type: "toolCall",
        id: "aq-run",
        toolCallId: "lab-tc-run",
        title: "执行命令 pnpm release:local",
        kind: "execute",
        status: "pending",
        locations: [],
        content: [],
      },
    ],
  },
  {
    id: "subagents-and-media",
    title: "子 Agent、图片与状态提示",
    description: "包含子 Agent 卡片、工具返回图片预览、上下文压缩分隔线与提示条",
    startedAtMs: BASE_TIME,
    completedAtMs: BASE_TIME + 18_400,
    items: [
      {
        type: "userMessage",
        id: "sm-u1",
        blocks: [{ type: "text", text: "派子 Agent 排查样式问题并给我看截图预览" }],
      },
      {
        type: "compaction",
        id: "sm-compact",
        summary: "已压缩前 12 轮历史对话，保留关键上下文",
      },
      {
        type: "toolCall",
        id: "sm-sub",
        toolCallId: "sm-tc-sub",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        kind: "other",
        status: "completed",
        startedAtMs: BASE_TIME + 500,
        completedAtMs: BASE_TIME + 9_200,
        rawInput: {
          Model: "flash",
          Role: "UI Style Inspector",
          TypeName: "research",
          Prompt: "盘点 Agent 输出区所有圆角、间距和深浅色变量使用情况。",
        },
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: "共检查 14 个组件，全部使用语义 Token；建议统一 Trace 与 Card 的圆角为 `rounded-lg`。",
            },
          },
        ],
        locations: [],
      },
      {
        type: "toolCall",
        id: "sm-img",
        toolCallId: "sm-tc-img",
        title: "读取 prototype-preview.svg",
        kind: "read",
        status: "completed",
        locations: [{ path: "/tmp/prototype-preview.svg" }],
        content: [
          {
            type: "content",
            content: {
              type: "image",
              data: DEMO_PREVIEW_SVG_BASE64,
              mimeType: "image/svg+xml",
              uri: "/tmp/prototype-preview.svg",
            },
          },
        ],
      },
      {
        type: "notice",
        id: "sm-notice",
        severity: "info",
        message: "当前展示的是 UI Lab 假数据，点击图片可以测试放大预览弹窗。",
      },
      {
        type: "agentMessage",
        id: "sm-m1",
        text: `子 Agent 调研已完成，界面预览如下：\n\n![prototype-preview](data:image/svg+xml;base64,${DEMO_PREVIEW_SVG_BASE64})\n\n你可以直接点击上面的缩略图测试全屏放大预览交互。`,
        blocks: [],
      },
    ],
  },
];

/** 流式模拟场景的逐步帧，用来观察 Agent 从思考 → 工具调用 → 逐段输出 Markdown 的动态过渡。 */
export const STREAMING_FRAMES: { label: string; isRunning: boolean; items: AgentTimelineItem[] }[] =
  [
    {
      label: "1/5 思考中",
      isRunning: true,
      items: [
        {
          type: "userMessage",
          id: "st-u1",
          blocks: [{ type: "text", text: "帮我优化 Agent 回复区的标题和代码块间距" }],
        },
        {
          type: "thought",
          id: "st-th1",
          text: "先查一下 markdown.tsx 里标题和代码块的 margin 配置...",
        },
      ],
    },
    {
      label: "2/5 读取文件",
      isRunning: true,
      items: [
        {
          type: "userMessage",
          id: "st-u1",
          blocks: [{ type: "text", text: "帮我优化 Agent 回复区的标题和代码块间距" }],
        },
        {
          type: "thought",
          id: "st-th1",
          text: "先查一下 markdown.tsx 里标题和代码块的 margin 配置，再结合 styles.css 确认行高。",
        },
        {
          type: "toolCall",
          id: "st-tc1",
          toolCallId: "st-read",
          title: "读取 apps/web/src/components/markdown.tsx",
          kind: "read",
          status: "in_progress",
          locations: [{ path: "/project/apps/web/src/components/markdown.tsx" }],
          content: [],
        },
      ],
    },
    {
      label: "3/5 开始流式回复",
      isRunning: true,
      items: [
        {
          type: "userMessage",
          id: "st-u1",
          blocks: [{ type: "text", text: "帮我优化 Agent 回复区的标题和代码块间距" }],
        },
        {
          type: "thought",
          id: "st-th1",
          text: "先查一下 markdown.tsx 里标题和代码块的 margin 配置，再结合 styles.css 确认行高。",
        },
        {
          type: "toolCall",
          id: "st-tc1",
          toolCallId: "st-read",
          title: "读取 apps/web/src/components/markdown.tsx",
          kind: "read",
          status: "completed",
          locations: [{ path: "/project/apps/web/src/components/markdown.tsx" }],
          content: [],
        },
        {
          type: "agentMessage",
          id: "st-m1",
          text: "已经看完当前的排版配置，建议按下面 3 点来调：\n\n1. **二级标题** 上边距加大一点，让段落分组更明确",
          blocks: [],
        },
      ],
    },
    {
      label: "4/5 流式输出代码块",
      isRunning: true,
      items: [
        {
          type: "userMessage",
          id: "st-u1",
          blocks: [{ type: "text", text: "帮我优化 Agent 回复区的标题和代码块间距" }],
        },
        {
          type: "thought",
          id: "st-th1",
          text: "先查一下 markdown.tsx 里标题和代码块的 margin 配置，再结合 styles.css 确认行高。",
        },
        {
          type: "toolCall",
          id: "st-tc1",
          toolCallId: "st-read",
          title: "读取 apps/web/src/components/markdown.tsx",
          kind: "read",
          status: "completed",
          locations: [{ path: "/project/apps/web/src/components/markdown.tsx" }],
          content: [],
        },
        {
          type: "agentMessage",
          id: "st-m1",
          text: `已经看完当前的排版配置，建议按下面 3 点来调：

1. **二级标题** 上边距加大一点，让段落分组更明确
2. **代码块** 保持上下 12px 呼吸感，避免紧贴上下文
3. **列表项** 适当收紧子项间距

\`\`\`css
.agent-prose h2 {
  margin-top: 1.4em;
  margin-bottom: 0.6em;
}
\`\`\``,
          blocks: [],
        },
      ],
    },
    {
      label: "5/5 输出完成",
      isRunning: false,
      items: [
        {
          type: "userMessage",
          id: "st-u1",
          blocks: [{ type: "text", text: "帮我优化 Agent 回复区的标题和代码块间距" }],
        },
        {
          type: "thought",
          id: "st-th1",
          text: "先查一下 markdown.tsx 里标题和代码块的 margin 配置，再结合 styles.css 确认行高。",
        },
        {
          type: "toolCall",
          id: "st-tc1",
          toolCallId: "st-read",
          title: "读取 apps/web/src/components/markdown.tsx",
          kind: "read",
          status: "completed",
          locations: [{ path: "/project/apps/web/src/components/markdown.tsx" }],
          content: [],
        },
        {
          type: "agentMessage",
          id: "st-m1",
          text: `已经看完当前的排版配置，建议按下面 3 点来调：

1. **二级标题** 上边距加大一点，让段落分组更明确
2. **代码块** 保持上下 12px 呼吸感，避免紧贴上下文
3. **列表项** 适当收紧子项间距

\`\`\`css
.agent-prose h2 {
  margin-top: 1.4em;
  margin-bottom: 0.6em;
}
\`\`\`

> 调整完如果满意，就可以直接把这组样式改动还原回 \`apps/web\`。`,
          blocks: [],
        },
      ],
    },
  ];
