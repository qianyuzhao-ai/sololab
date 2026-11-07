import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryList } from "./memory-list.tsx";

const meta = {
  title: "组件/MemoryList 记忆列表",
  component: MemoryList,
  args: {
    memories: [
      {
        id: "ea3d0d7a-827d-4572-b654-d3529ed5de93",
        content: "下周三去上海出差。",
        tags: ["行程"],
        sourceSession: "main",
        sourceSeq: 12,
        createdAt: Date.UTC(2026, 10, 7),
      },
    ],
    onRemove: () => {},
  },
} satisfies Meta<typeof MemoryList>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = {};
export const Empty: Story = { args: { memories: [] } };
export const Removing: Story = { args: { disabled: true } };
