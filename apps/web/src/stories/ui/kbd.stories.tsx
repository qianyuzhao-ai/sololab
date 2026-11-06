import type { Meta, StoryObj } from "@storybook/react-vite";
import { Kbd, KbdGroup } from "../../components/ui/kbd.tsx";

const meta = { title: "shadcn/Kbd 键帽", component: Kbd, args: { children: "K" } } satisfies Meta<
  typeof Kbd
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Shortcut: Story = {
  render: () => (
    <KbdGroup>
      <Kbd>⌘</Kbd>
      <Kbd>K</Kbd>
    </KbdGroup>
  ),
};
