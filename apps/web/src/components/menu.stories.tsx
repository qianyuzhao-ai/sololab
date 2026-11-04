import type { Meta, StoryObj } from "@storybook/react-vite";
import { IconButton } from "./icon-button.tsx";
import { MoreIcon } from "./icons.tsx";
import { Menu } from "./menu.tsx";

const meta = {
  title: "组件/Menu 下拉菜单",
  component: Menu,
  args: {
    trigger: (
      <IconButton label="更多操作">
        <MoreIcon />
      </IconButton>
    ),
    items: [
      { label: "编辑", onSelect: () => {} },
      { label: "测试连接", onSelect: () => {} },
      { label: "设为默认", onSelect: () => {}, disabled: true },
      { label: "删除", onSelect: () => {}, danger: true },
    ],
  },
  decorators: [(Story) => <div className="flex justify-end p-4">{Story()}</div>],
} satisfies Meta<typeof Menu>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 点 ⋯ 打开。「设为默认」是禁用态（已经是默认），「删除」标红、上面有分割线。 */
export const ProviderRow: Story = {};
