import type { Meta, StoryObj } from "@storybook/react-vite";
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
          { type: "text", text: "看看这张截图里的问题。" },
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
