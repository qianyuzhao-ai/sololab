import type { ServerNotification } from "@sololab/codex-protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import events from "../../../test/fixtures/codex/file-and-command.json";
import { type CodingTurn, reduceThread } from "../../lib/coding/thread-reducer.ts";
import { CodingTimeline } from "./coding-timeline.tsx";

const turns = events.reduce<CodingTurn[]>(
  (state, event) => ("id" in event ? state : reduceThread(state, event as ServerNotification)),
  [],
);

const meta = {
  title: "Coding/对话记录",
  component: CodingTimeline,
  args: { items: turns.flatMap((turn) => turn.items) },
} satisfies Meta<typeof CodingTimeline>;

export default meta;
export const FileAndCommand: StoryObj<typeof meta> = {};

export const SentAttachments: StoryObj<typeof meta> = {
  args: {
    items: [
      {
        type: "userMessage",
        id: "attachments",
        clientId: null,
        content: [
          { type: "text", text: "看看这张截图里的问题。", text_elements: [] },
          {
            type: "image",
            url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1cAAAAASUVORK5CYII=",
          },
          { type: "localImage", path: "/Users/hugo/Downloads/界面截图.png" },
          { type: "skill", name: "coding-fix-bug", path: "/skills/coding-fix-bug/SKILL.md" },
          { type: "mention", name: "项目文档", path: "/project/CLAUDE.md" },
          { type: "localAudio", path: "/Users/hugo/Downloads/语音说明.wav" },
        ],
      },
    ],
  },
};

/** 异步提问：Codex 问完又补了一句话。选择列表要留在提问上，问题不重复显示。 */
export const AsyncQuestionThenReply: StoryObj<typeof meta> = {
  args: {
    answerable: true,
    onResend: async () => true,
    items: [
      {
        type: "userMessage",
        id: "u",
        clientId: null,
        content: [
          { type: "text", text: "给我一个要选择的审批，比如明天吃什么", text_elements: [] },
        ],
      },
      {
        type: "agentMessage",
        id: "q",
        text: "请审批明天的午餐安排，你选择哪一项？\n- 批准：番茄牛腩饭\n- 改选：鸡腿饭\n- 改选：牛肉面",
        phase: "final_answer",
        memoryCitation: null,
        delivery: "async",
        questions: [
          {
            title: "请审批明天的午餐安排，你选择哪一项？",
            options: ["批准：番茄牛腩饭", "改选：鸡腿饭", "改选：牛肉面"],
          },
        ],
      },
      {
        type: "agentMessage",
        id: "after",
        text: "已发起午餐审批，请选择你想吃的方案。",
        phase: "final_answer",
        memoryCitation: null,
        delivery: null,
        questions: null,
      },
    ],
  },
};
