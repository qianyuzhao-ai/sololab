import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";

/**
 * 能拖动调大小的分栏。对话页的 agent 列表和对话区之间就是它（sidebar.tsx 的 ChatSplit）。
 * 中间那条线能用鼠标拖，也能 Tab 过去按左右键。
 */
const meta = {
  title: "shadcn/Resizable 可调整分栏",
  component: ResizablePanelGroup,
} satisfies Meta<typeof ResizablePanelGroup>;
export default meta;
type Story = StoryObj<typeof meta>;

function Pane({ children }: { children: string }) {
  return (
    <div className="flex h-full items-center justify-center bg-muted text-sm text-muted-foreground">
      {children}
    </div>
  );
}

/** 跟对话页一样：左边按像素定宽（240～480），右边占剩下的。 */
export const PixelSidebar: Story = {
  args: { orientation: "horizontal" },
  render: () => (
    <div className="h-64 w-[720px] overflow-hidden rounded-lg border">
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel
          defaultSize="304px"
          minSize="240px"
          maxSize="480px"
          groupResizeBehavior="preserve-pixel-size"
        >
          <Pane>agent 列表</Pane>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel>
          <Pane>对话</Pane>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  ),
};

/** 带把手的分隔线。 */
export const WithHandle: Story = {
  args: { orientation: "horizontal" },
  render: () => (
    <div className="h-64 w-[720px] overflow-hidden rounded-lg border">
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel defaultSize="50">
          <Pane>左</Pane>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="50">
          <Pane>右</Pane>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  ),
};
