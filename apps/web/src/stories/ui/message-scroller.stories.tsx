import type { ChatMessage } from "@sololab/protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Composer } from "../../components/composer.tsx";
import { MessageBubble } from "../../components/message-bubble.tsx";
import { Bubble, BubbleContent } from "../../components/ui/bubble.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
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

function demoMessage(
  id: string,
  text: string,
  role: ChatMessage["role"] = "assistant",
): ChatMessage {
  return {
    id,
    seq: 0,
    sessionId: "main",
    role,
    parts: [{ type: "text", text }],
    status: "done",
    error: null,
    model: "demo",
    createdAt: 0,
  };
}

function ChatScenario() {
  const [items, setItems] = useState(() =>
    Array.from({ length: 20 }, (_, i) =>
      demoMessage(`message-${i}`, `历史消息 ${i + 1}：滚动到上面查看内容。`),
    ),
  );
  const [draft, setDraft] = useState("");
  const [generating, setGenerating] = useState(false);
  const { scrollToEnd, scrollToMessage } = useMessageScroller();
  return (
    <div className="flex h-160 w-full max-w-190 flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setItems((prev) => [
              demoMessage(crypto.randomUUID(), "更早的消息：加载后保持正在阅读的位置。"),
              ...prev,
            ])
          }
        >
          加载更早消息
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setItems((prev) =>
              prev.map((item, i) =>
                i === prev.length - 1
                  ? {
                      ...item,
                      parts: [
                        {
                          type: "text",
                          text: `${item.parts
                            .filter((p) => p.type === "text")
                            .map((p) => p.text)
                            .join("")}\n新增的流式片段。\n继续输出一行。\n再输出一行。`,
                        },
                      ],
                    }
                  : item,
              ),
            )
          }
        >
          追加流式片段
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => scrollToMessage("message-5", { align: "start", behavior: "auto" })}
        >
          定位第六条
        </Button>
      </div>
      <MessageScroller className="size-auto min-h-0 flex-1 rounded-lg border border-border">
        <MessageScrollerViewport aria-label="验收消息列表">
          <MessageScrollerContent className="gap-4 p-4">
            {items.map((message) => (
              <MessageScrollerItem key={message.id} messageId={message.id}>
                <MessageBubble message={message} />
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label="回到底部" behavior="auto" className="rounded-full" />
      </MessageScroller>
      <Composer
        value={draft}
        onChange={setDraft}
        generating={generating}
        onSend={() => {
          if (!draft.trim()) return;
          setItems((prev) => [
            ...prev,
            demoMessage(crypto.randomUUID(), draft, "user"),
            { ...demoMessage(crypto.randomUUID(), ""), status: "streaming" },
          ]);
          setDraft("");
          setGenerating(true);
          scrollToEnd({ behavior: "auto" });
        }}
        onStop={() => {
          setGenerating(false);
          setItems((prev) =>
            prev.map((item) =>
              item.status === "streaming" ? { ...item, status: "stopped" } : item,
            ),
          );
        }}
      />
    </div>
  );
}

export const ChatFlow: Story = {
  render: () => (
    <MessageScrollerProvider autoScroll scrollEdgeThreshold={80} scrollPreviousItemPeek={0}>
      <ChatScenario />
    </MessageScrollerProvider>
  ),
};
