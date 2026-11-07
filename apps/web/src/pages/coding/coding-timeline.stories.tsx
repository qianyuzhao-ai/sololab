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
