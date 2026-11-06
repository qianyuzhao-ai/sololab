import type { Meta, StoryObj } from "@storybook/react-vite";
import { Check } from "lucide-react";
import { Bubble, BubbleContent, BubbleReactions } from "../../components/ui/bubble.tsx";

const meta = { title: "shadcn/Bubble 消息气泡", component: Bubble } satisfies Meta<typeof Bubble>;
export default meta;
type Story = StoryObj<typeof meta>;
const variants = [
  "default",
  "secondary",
  "muted",
  "tinted",
  "outline",
  "ghost",
  "destructive",
] as const;
export const Variants: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-6">
      {variants.map((variant) => (
        <div key={variant} className="flex flex-col gap-2">
          <span className="text-xs text-muted-foreground">{variant}</span>
          <Bubble variant={variant}>
            <BubbleContent>这是一条消息。</BubbleContent>
          </Bubble>
        </div>
      ))}
    </div>
  ),
};
export const Interactive: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-6">
      {variants.map((variant) => (
        <Bubble key={variant} variant={variant}>
          <BubbleContent asChild>
            <button type="button">这是一条消息。</button>
          </BubbleContent>
        </Bubble>
      ))}
    </div>
  ),
};
export const Reactions: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-12 py-6">
      {(["top", "bottom"] as const).map((side) =>
        (["start", "end"] as const).map((align) => (
          <Bubble key={`${side}-${align}`} align={align}>
            <BubbleContent>这是一条消息。</BubbleContent>
            <BubbleReactions side={side} align={align}>
              <Check className="size-3" />1
            </BubbleReactions>
          </Bubble>
        )),
      )}
    </div>
  ),
};
