import type { Meta, StoryObj } from "@storybook/react-vite";
import { Avatar, AvatarFallback } from "../../components/ui/avatar.tsx";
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
export const Alignments: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-8">
      {(["start", "end"] as const).map((align) => (
        <Message key={align} align={align}>
          <MessageAvatar>
            <Avatar>
              <AvatarFallback>{align === "start" ? "AI" : "HG"}</AvatarFallback>
            </Avatar>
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
          <Avatar>
            <AvatarFallback>AI</AvatarFallback>
          </Avatar>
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
