import type { Meta, StoryObj } from "@storybook/react-vite";
import { IconButton } from "./icon-button.tsx";
import { ChevronLeftIcon, CloseIcon, SendIcon } from "./icons.tsx";

const meta = {
  title: "组件/IconButton 图标按钮",
  component: IconButton,
  args: { label: "返回", variant: "ghost", size: "m", children: <ChevronLeftIcon /> },
  argTypes: {
    variant: { control: "inline-radio", options: ["ghost", "filled", "accent"] },
    size: { control: "inline-radio", options: ["m", "s"] },
  },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** 三种样式 × 两种尺寸，最后一列是禁用态。 */
export const Matrix: Story = {
  render: () => (
    <div className="grid grid-cols-[repeat(3,max-content)] items-center gap-3">
      {(["m", "s"] as const).map((size) =>
        (
          [
            ["ghost", "关闭", <CloseIcon key="i" />],
            ["filled", "返回", <ChevronLeftIcon key="i" />],
            ["accent", "发送", <SendIcon key="i" />],
          ] as const
        ).map(([variant, label, icon]) => (
          <div key={`${size}-${variant}`} className="flex gap-2">
            <IconButton label={label} variant={variant} size={size}>
              {icon}
            </IconButton>
            <IconButton label={label} variant={variant} size={size} disabled>
              {icon}
            </IconButton>
          </div>
        )),
      )}
    </div>
  ),
};
