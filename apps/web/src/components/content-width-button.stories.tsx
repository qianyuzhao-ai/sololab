import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import type { ContentWidth } from "../lib/preferences.ts";
import { ContentWidthButton } from "./content-width-button.tsx";
import { TooltipProvider } from "./ui/tooltip.tsx";

const meta = {
  title: "组件/ContentWidthButton 内容宽度切换",
  component: ContentWidthButton,
  args: {
    value: "720",
    menuLabel: "笔记正文宽度",
    onChange: () => {},
  },
  decorators: [
    (Story) => (
      <TooltipProvider>
        <div className="flex items-center justify-end gap-2 bg-background p-6 text-foreground">
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof ContentWidthButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => {
    const [width, setWidth] = useState<ContentWidth>(args.value);
    return <ContentWidthButton {...args} value={width} onChange={setWidth} />;
  },
};

export const FullWidthSelected: Story = {
  render: (args) => {
    const [width, setWidth] = useState<ContentWidth>("full");
    return <ContentWidthButton {...args} value={width} onChange={setWidth} />;
  },
};

export const WithTooltipIconSize: Story = {
  args: {
    menuLabel: "Coding 内容宽度",
    size: "icon",
    tooltip: true,
  },
  render: (args) => {
    const [width, setWidth] = useState<ContentWidth>("960");
    return <ContentWidthButton {...args} value={width} onChange={setWidth} />;
  },
};
