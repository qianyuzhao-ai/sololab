import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bubble, BubbleContent } from "../../components/ui/bubble.tsx";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "../../components/ui/message-scroller.tsx";

const meta = {
  title: "shadcn/Message Scroller 消息滚动区",
  component: MessageScroller,
} satisfies Meta<typeof MessageScroller>;
export default meta;
type Story = StoryObj<typeof meta>;
const messages = [
  "消息 1",
  "消息 2",
  "消息 3",
  "消息 4",
  "消息 5",
  "消息 6",
  "消息 7",
  "消息 8",
  "消息 9",
  "消息 10",
  "消息 11",
  "消息 12",
];
export const Default: Story = {
  render: () => (
    <div className="h-96 w-96">
      <MessageScrollerProvider>
        <MessageScroller>
          <MessageScrollerViewport tabIndex={0} aria-label="消息列表">
            <MessageScrollerContent>
              {messages.map((message, index) => (
                <MessageScrollerItem key={message} className="flex flex-col">
                  <Bubble
                    variant={index % 2 ? "default" : "muted"}
                    align={index % 2 ? "end" : "start"}
                  >
                    <BubbleContent>{message}</BubbleContent>
                  </Bubble>
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
    </div>
  ),
};
