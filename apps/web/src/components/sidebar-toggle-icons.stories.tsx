import type { Meta, StoryObj } from "@storybook/react-vite";
import { SidebarToggleIcon } from "./sidebar-toggle-icons.tsx";

const meta = {
  title: "组件/侧栏开关图标",
  component: SidebarToggleIcon,
} satisfies Meta<typeof SidebarToggleIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LeftOpen: Story = {
  args: { side: "left", open: true, className: "size-5" },
};

export const LeftClosed: Story = {
  args: { side: "left", open: false, className: "size-5" },
};

export const RightOpen: Story = {
  args: { side: "right", open: true, className: "size-5" },
};

export const RightClosed: Story = {
  args: { side: "right", open: false, className: "size-5" },
};

export const AllStates: Story = {
  args: { side: "left", open: true },
  render: () => (
    <div className="flex items-center gap-6 text-foreground">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SidebarToggleIcon side="left" open className="size-4 text-foreground" />
        <span>左栏展开</span>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SidebarToggleIcon side="left" open={false} className="size-4 text-foreground" />
        <span>左栏收起</span>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SidebarToggleIcon side="right" open className="size-4 text-foreground" />
        <span>右栏展开</span>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SidebarToggleIcon side="right" open={false} className="size-4 text-foreground" />
        <span>右栏收起</span>
      </div>
    </div>
  ),
};
