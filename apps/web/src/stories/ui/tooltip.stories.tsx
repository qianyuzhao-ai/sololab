import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../../components/ui/button.tsx";
import { Kbd, KbdGroup } from "../../components/ui/kbd.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";

const meta = { title: "shadcn/Tooltip 文字提示", component: Tooltip } satisfies Meta<
  typeof Tooltip
>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  side = "top",
  shortcut = false,
}: {
  side?: "top" | "bottom" | "left" | "right";
  shortcut?: boolean;
}) {
  return (
    <div className="flex h-64 items-center justify-center">
      <TooltipProvider>
        <Tooltip defaultOpen>
          <TooltipTrigger asChild>
            <Button variant="outline">项目</Button>
          </TooltipTrigger>
          <TooltipContent side={side}>
            打开项目
            {shortcut && (
              <KbdGroup>
                <Kbd>⌘</Kbd>
                <Kbd>K</Kbd>
              </KbdGroup>
            )}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}
export const Default: Story = { render: () => <Example /> };
export const WithShortcut: Story = { render: () => <Example shortcut /> };
export const Bottom: Story = { render: () => <Example side="bottom" /> };
export const Left: Story = { render: () => <Example side="left" /> };
export const Right: Story = { render: () => <Example side="right" /> };
