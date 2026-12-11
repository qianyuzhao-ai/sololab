import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatLocalAttachmentsPromptBlock } from "../../lib/coding/local-attachments.ts";
import {
  applySessionUpdate,
  createSessionState,
  finishSessionReplay,
} from "../../lib/coding/session-reducer.ts";
import { CodingTimeline } from "./coding-timeline.tsx";

const sampleState = finishSessionReplay(
  [
    {
      sessionUpdate: "user_message_chunk" as const,
      content: { type: "text" as const, text: "帮我检查 src/app.ts 里的类型错误并跑测试。" },
    },
    {
      sessionUpdate: "agent_thought_chunk" as const,
      content: {
        type: "text" as const,
        text: "先读取 src/app.ts，定位类型不匹配的地方，再运行单测验证。",
      },
    },
    {
      sessionUpdate: "plan" as const,
      entries: [
        {
          content: "读取并修复 src/app.ts",
          priority: "high" as const,
          status: "completed" as const,
        },
        {
          content: "运行 pnpm test 验证",
          priority: "medium" as const,
          status: "completed" as const,
        },
      ],
    },
    {
      sessionUpdate: "tool_call" as const,
      toolCallId: "tc-edit",
      title: "编辑 src/app.ts",
      kind: "edit" as const,
      status: "completed" as const,
      locations: [{ path: "/project/src/app.ts", line: 12 }],
      content: [
        {
          type: "diff" as const,
          path: "/project/src/app.ts",
          oldText: "const count: string = 1;",
          newText: "const count: number = 1;",
        },
      ],
    },
    {
      sessionUpdate: "tool_call" as const,
      toolCallId: "tc-cmd",
      title: "运行 pnpm test",
      kind: "execute" as const,
      status: "completed" as const,
      rawInput: { command: "pnpm test" },
      content: [
        {
          type: "content" as const,
          content: { type: "text" as const, text: "✓ 12 passed (12)" },
        },
      ],
    },
    {
      sessionUpdate: "agent_message_chunk" as const,
      content: {
        type: "text" as const,
        text: "已经把 `src/app.ts` 第 12 行的 `count` 类型改为 `number`，`pnpm test` 全部通过。",
      },
    },
  ].reduce(
    (state, update) => applySessionUpdate(state, update, 1_700_000_000_000),
    createSessionState(),
  ),
);

const meta = {
  title: "Coding/对话记录",
  component: CodingTimeline,
  args: {
    items: sampleState.turns.flatMap((turn) => turn.items),
    startedAtMs: 1_700_000_000_000,
    completedAtMs: 1_700_000_004_200,
  },
} satisfies Meta<typeof CodingTimeline>;

export default meta;
export const FileAndCommand: StoryObj<typeof meta> = {};

export const SentAttachments: StoryObj<typeof meta> = {
  args: {
    items: [
      {
        type: "userMessage",
        id: "attachments",
        blocks: [
          { type: "text", text: "看看这张截图和演示视频里的问题。" },
          {
            type: "text",
            text: formatLocalAttachmentsPromptBlock([
              { path: "/Users/demo/Videos/演示录屏.mp4", name: "演示录屏.mp4", kind: "file" },
              { path: "/Users/demo/Developer/sololab", name: "sololab", kind: "folder" },
            ]),
          },
          {
            type: "image",
            mimeType: "image/png",
            data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1cAAAAASUVORK5CYII=",
          },
          { type: "localImage", path: "/Users/demo/Downloads/界面截图.png" },
          { type: "resource_link", name: "项目文档", uri: "file:///project/CLAUDE.md" },
        ],
      },
    ],
  },
};

export const UpdateSteps: StoryObj<typeof meta> = {
  args: {
    items: [
      {
        type: "userMessage",
        id: "steps-u1",
        blocks: [{ type: "text", text: "帮我配置本地预检并完善 CI 与发布工作流" }],
      },
      {
        type: "toolCall",
        id: "tool-steps-1",
        toolCallId: "steps-1",
        name: "update_steps",
        title: "Run update_steps",
        kind: "other",
        status: "completed",
        content: [],
        locations: [],
        rawInput: {
          steps: [
            { title: "新增本地预检与钩子脚本", status: "in_progress" },
            { title: "配置根与桌面端打包脚本", status: "pending" },
            { title: "精简 PR CI 并新增发布工作流", status: "pending" },
            { title: "补充单元测试并更新工程文档", status: "pending" },
          ],
        },
      },
      {
        type: "toolCall",
        id: "tool-steps-2",
        toolCallId: "steps-2",
        name: "update_steps",
        title: "Run update_steps",
        kind: "other",
        status: "completed",
        content: [],
        locations: [],
        rawInput: {
          steps: [
            { title: "新增本地预检与钩子脚本", status: "completed" },
            { title: "配置根与桌面端打包脚本", status: "completed" },
            { title: "精简 PR CI 并新增发布工作流", status: "completed" },
            { title: "补充单元测试并更新工程文档", status: "completed" },
          ],
        },
      },
      {
        type: "agentMessage",
        id: "steps-m1",
        text: "已完成所有预检脚本、CI 精简和发布工作流配置。",
        blocks: [{ type: "text", text: "已完成所有预检脚本、CI 精简和发布工作流配置。" }],
      },
    ],
  },
};

export const PendingPermission: StoryObj<typeof meta> = {
  args: {
    isRunning: true,
    onRespondPermission: async () => {},
    approvals: [
      {
        requestId: "perm-1",
        sessionId: "sess-1",
        toolCall: {
          toolCallId: "tc-run",
          title: "执行命令 pnpm test",
          kind: "execute",
          rawInput: { command: "pnpm test" },
        },
        options: [
          { optionId: "allow-once", name: "Allow once", kind: "allow_once" },
          { optionId: "reject-once", name: "Reject once", kind: "reject_once" },
        ],
      },
    ],
    items: [
      {
        type: "userMessage",
        id: "u1",
        blocks: [{ type: "text", text: "帮我跑一下测试" }],
      },
      {
        type: "toolCall",
        id: "tool-tc-run",
        toolCallId: "tc-run",
        title: "运行 pnpm test",
        kind: "execute",
        status: "pending",
        content: [],
        locations: [],
      },
    ],
  },
};

export const AskQuestion: StoryObj<typeof meta> = {
  args: {
    answerable: true,
    onResend: async () => true,
    items: [
      {
        type: "userMessage",
        id: "q-u1",
        blocks: [{ type: "text", text: "开始设计会话归档与删除方案" }],
      },
      {
        type: "agentMessage",
        id: "q-m1",
        text: "先跟你确认几个交互细节，确认后我再开始改代码。",
        blocks: [{ type: "text", text: "先跟你确认几个交互细节，确认后我再开始改代码。" }],
      },
      {
        type: "toolCall",
        id: "tool-ask-demo",
        toolCallId: "ask-demo",
        name: "ask_question",
        title: "Run ask_question",
        kind: "other",
        status: "completed",
        content: [],
        locations: [],
        rawInput: {
          questions: [
            {
              question: "「已归档」会话想放在哪里查看？",
              is_multi_select: false,
              options: ["(Recommended) 左栏最底部折叠分区「已归档」", "左栏底部固定入口「已归档」"],
            },
            {
              question: "点开已归档会话并发送新消息时，怎么处理归档状态？",
              is_multi_select: false,
              options: ["(Recommended) 自动取消归档", "保持归档状态"],
            },
          ],
        },
      },
    ],
  },
};

export const RunningProgressFolded: StoryObj<typeof meta> = {
  args: {
    isRunning: true,
    items: [
      {
        type: "userMessage",
        id: "r-u1",
        blocks: [{ type: "text", text: "运行检查并修复问题" }],
      },
      {
        type: "agentMessage",
        id: "r-m1",
        text: "已完成代码实现和单元测试，正在运行格式化、代码检查、类型检查、单元测试与构建，等待结果中。",
        blocks: [
          {
            type: "text",
            text: "已完成代码实现和单元测试，正在运行格式化、代码检查、类型检查、单元测试与构建，等待结果中。",
          },
        ],
      },
      {
        type: "thought",
        id: "r-th1",
        text: "先运行 web 测试和全量构建看有没有报错。",
      },
      {
        type: "toolCall",
        id: "r-tc1",
        toolCallId: "tc-web-test",
        title: "pnpm --filter @sololab/web test && pnpm build",
        kind: "execute",
        status: "completed",
        content: [],
        locations: [],
      },
      {
        type: "toolCall",
        id: "r-tc2",
        toolCallId: "tc-desktop-test",
        title: "pnpm --filter @sololab/desktop test",
        kind: "execute",
        status: "completed",
        content: [],
        locations: [],
      },
      {
        type: "agentMessage",
        id: "r-m2",
        text: "已修正收起状态下折叠内容测试断言，正在重新执行全量代码检查、类型检查、单元测试与构建，等待命令完成。",
        blocks: [
          {
            type: "text",
            text: "已修正收起状态下折叠内容测试断言，正在重新执行全量代码检查、类型检查、单元测试与构建，等待命令完成。",
          },
        ],
      },
      {
        type: "thought",
        id: "r-th2",
        text: "等待后台检查命令完成。",
      },
      {
        type: "toolCall",
        id: "r-tc3",
        toolCallId: "tc-final-check",
        title: "pnpm format && pnpm lint && pnpm typecheck",
        kind: "execute",
        status: "in_progress",
        content: [],
        locations: [],
      },
    ],
  },
};

export const PreReplyStepsFolded: StoryObj<typeof meta> = {
  args: {
    isRunning: true,
    items: [
      {
        type: "userMessage",
        id: "pre-u1",
        blocks: [{ type: "text", text: "检查回复排版样式并定位相关文件" }],
      },
      {
        type: "thought",
        id: "pre-th1",
        text: "先搜索 Markdown 组件被哪些页面引用，再逐个读取样式配置。",
      },
      {
        type: "toolCall",
        id: "pre-tc1",
        toolCallId: "tc-grep-md",
        title: 'grep -rn "Markdown" apps/web/src',
        kind: "search",
        status: "completed",
        content: [],
        locations: [],
      },
      {
        type: "toolCall",
        id: "pre-tc2",
        toolCallId: "tc-read-style",
        title: "读取 apps/web/src/styles.css",
        kind: "read",
        status: "in_progress",
        content: [],
        locations: [{ path: "/project/apps/web/src/styles.css" }],
      },
    ],
  },
};

export const SubagentsRunning: StoryObj<typeof meta> = {
  args: {
    isRunning: true,
    items: [
      {
        type: "userMessage",
        id: "sub-u1",
        blocks: [{ type: "text", text: "帮我调研全仓英文国际化需要改动的模块和文件" }],
      },
      {
        type: "thought",
        id: "sub-th1",
        text: "先派一个调研子智能体盘点前端与桌面端的中文文案和偏好存储。",
      },
      {
        type: "toolCall",
        id: "sub-tc1",
        toolCallId: "tc-sub-i18n",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        kind: "other",
        status: "completed",
        startedAtMs: Date.now() - 12_000,
        completedAtMs: Date.now() - 11_500,
        rawInput: {
          Model: "flash",
          Role: "i18n Codebase Surveyor",
          TypeName: "research",
          Prompt:
            "Survey the SoloLab codebase to inventory everything needed for English UI localization and language switching in Settings.",
        },
        rawOutput: {
          conversationId: "conv-sub-1",
          status: "launched in background",
        },
        content: [],
        locations: [],
      },
    ],
  },
};

export const SubagentsCompleted: StoryObj<typeof meta> = {
  args: {
    isRunning: false,
    items: [
      {
        type: "userMessage",
        id: "sub-done-u1",
        blocks: [{ type: "text", text: "盘点并总结多语言改动范围" }],
      },
      {
        type: "toolCall",
        id: "sub-done-tc1",
        toolCallId: "tc-sub-done",
        name: "invoke_subagent",
        title: "Run invoke_subagent",
        kind: "other",
        status: "completed",
        startedAtMs: 1_700_000_000_000,
        completedAtMs: 1_700_000_018_400,
        rawInput: {
          Model: "flash",
          Role: "i18n Codebase Surveyor",
          TypeName: "research",
          Prompt: "盘点前端和桌面端需要国际化的模块与第三方组件。",
        },
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: "调研完成：前端共 48 个文件含中文文案，桌面端主要集中在 `app-menu.ts` 与 `usage-tray.ts`。",
            },
          },
        ],
        locations: [],
      },
      {
        type: "agentMessage",
        id: "sub-done-m1",
        text: "调研已完成，接下来按前端语言包、设置页切换与桌面端原生菜单三个阶段推进。",
        blocks: [
          {
            type: "text",
            text: "调研已完成，接下来按前端语言包、设置页切换与桌面端原生菜单三个阶段推进。",
          },
        ],
      },
    ],
  },
};

const DEMO_FRAME_SVG_BASE64 = btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270">
    <rect width="480" height="270" fill="#18181b"/>
    <rect x="28" y="28" width="424" height="214" rx="12" fill="#27272a" stroke="#3f3f46" stroke-width="2"/>
    <text x="240" y="142" fill="#e4e4e7" font-family="system-ui, sans-serif" font-size="20" text-anchor="middle">p_01_1.5s.jpg</text>
  </svg>`,
);

export const ToolCallWithImages: StoryObj<typeof meta> = {
  args: {
    items: [
      {
        type: "userMessage",
        id: "img-u1",
        blocks: [{ type: "text", text: "帮我检查抽帧截图并总结界面状态" }],
      },
      {
        type: "toolCall",
        id: "img-tc1",
        toolCallId: "tc-img-1",
        title: "File tmp/vim_frames_rec3/probe/p_01_1.5s.jpg",
        kind: "read",
        status: "completed",
        locations: [{ path: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg" }],
        rawInput: { Path: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg" },
        content: [
          {
            type: "content",
            content: {
              type: "image",
              data: DEMO_FRAME_SVG_BASE64,
              mimeType: "image/svg+xml",
              uri: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg",
            },
          },
          {
            type: "content",
            content: {
              type: "text",
              text: "Showing binary file of type image/jpeg",
            },
          },
        ],
      },
      {
        type: "agentMessage",
        id: "img-m1",
        text:
          "已查看关键帧截图：\n\n![p_01_1.5s.jpg](data:image/svg+xml;base64," +
          DEMO_FRAME_SVG_BASE64 +
          ")",
        blocks: [
          {
            type: "text",
            text:
              "已查看关键帧截图：\n\n![p_01_1.5s.jpg](data:image/svg+xml;base64," +
              DEMO_FRAME_SVG_BASE64 +
              ")",
          },
        ],
      },
    ],
  },
};
