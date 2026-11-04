import type { Meta, StoryObj } from "@storybook/react-vite";
import { AgentAvatar } from "./agent-avatar.tsx";

const meta = {
  title: "组件/AgentAvatar agent 头像",
  component: AgentAvatar,
  args: { color: "purple", size: "l", primary: false },
  argTypes: {
    color: {
      control: "inline-radio",
      options: ["purple", "blue", "red", "orange", "green", "pink"],
    },
    size: { control: "inline-radio", options: ["s", "m", "l", "xl"] },
  },
} satisfies Meta<typeof AgentAvatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** 四个尺寸，后两个是主 agent（带星标）。 */
export const Sizes: Story = {
  render: () => (
    <div className="flex items-end gap-6">
      <AgentAvatar color="purple" size="s" />
      <AgentAvatar color="purple" size="m" />
      <AgentAvatar color="purple" size="l" primary />
      <AgentAvatar color="purple" size="xl" primary />
    </div>
  ),
};

/** 六种颜色。 */
export const Colors: Story = {
  render: () => (
    <div className="flex gap-4">
      {(["purple", "blue", "red", "orange", "green", "pink"] as const).map((c) => (
        <AgentAvatar key={c} color={c} size="l" label={c} />
      ))}
    </div>
  ),
};
