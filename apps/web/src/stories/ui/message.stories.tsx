import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bubble, BubbleContent } from "../../components/ui/bubble.tsx";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "../../components/ui/message.tsx";

const meta = { title: "shadcn/Message 消息", component: Message } satisfies Meta<typeof Message>;
export default meta;
type Story = StoryObj<typeof meta>;

function FallbackAvatar({ label }: { label: string }) {
  return (
    <span className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
      {label}
    </span>
  );
}

export const Alignments: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-8">
      {(["start", "end"] as const).map((align) => (
        <Message key={align} align={align}>
          <MessageAvatar>
            <FallbackAvatar label={align === "start" ? "AI" : "HG"} />
          </MessageAvatar>
          <MessageContent>
            <MessageHeader>{align === "start" ? "助手" : "你"}</MessageHeader>
            <Bubble variant={align === "start" ? "muted" : "default"} align={align}>
              <BubbleContent>这是一条消息。</BubbleContent>
            </Bubble>
            <MessageFooter>刚刚</MessageFooter>
          </MessageContent>
        </Message>
      ))}
    </div>
  ),
};
export const WithoutFooter: Story = {
  render: () => (
    <div className="w-96">
      <Message>
        <MessageAvatar>
          <FallbackAvatar label="AI" />
        </MessageAvatar>
        <MessageContent>
          <MessageHeader>助手</MessageHeader>
          <Bubble variant="muted">
            <BubbleContent>这是一条消息。</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </div>
  ),
};
