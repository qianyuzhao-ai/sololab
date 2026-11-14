import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ScrollShadow } from "./scroll-shadow.tsx";
import { Button } from "./ui/button.tsx";

const meta = {
  title: "通用/滚动阴影",
  component: ScrollShadow,
  decorators: [
    (Story) => (
      <div className="w-80 bg-background text-foreground">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ScrollShadow>;
export default meta;
type Story = StoryObj<typeof meta>;
const rows = Array.from({ length: 30 }, (_, index) => `第 ${index + 1} 行内容`);

export const Overflow: Story = {
  args: {
    className: "h-64",
    children: rows.map((row) => (
      <p key={row} className="p-3">
        {row}
      </p>
    )),
  },
};
export const ShortContent: Story = {
  args: { className: "h-64", children: <p className="p-3">内容无需滚动，不显示阴影。</p> },
};
export const DynamicContent: Story = {
  render: () => {
    const [long, setLong] = useState(false);
    return (
      <div className="flex flex-col gap-3">
        <Button variant="outline" onClick={() => setLong(!long)}>
          切换内容长度
        </Button>
        <ScrollShadow className="h-64">
          {rows.slice(0, long ? rows.length : 2).map((row) => (
            <p key={row} className="p-3">
              {row}
            </p>
          ))}
        </ScrollShadow>
      </div>
    );
  },
};
