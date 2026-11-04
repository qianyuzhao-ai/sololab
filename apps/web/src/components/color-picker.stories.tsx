import type { AgentColor } from "@sololab/protocol";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ColorPicker } from "./color-picker.tsx";

const meta = {
  title: "组件/ColorPicker 颜色选择",
  component: ColorPicker,
  args: { value: "purple", onChange: () => {} },
  render: function Render(args) {
    const [value, setValue] = useState<AgentColor>(args.value);
    return <ColorPicker {...args} value={value} onChange={setValue} />;
  },
} satisfies Meta<typeof ColorPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 点一下切换，也可以用 Tab 和方向键。 */
export const Playground: Story = {};
