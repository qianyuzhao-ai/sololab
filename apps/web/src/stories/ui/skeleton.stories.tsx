import type { Meta, StoryObj } from "@storybook/react-vite";
import { Skeleton } from "../../components/ui/skeleton.tsx";

const meta = { title: "shadcn/Skeleton 骨架屏", component: Skeleton } satisfies Meta<
  typeof Skeleton
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = { render: () => <Skeleton className="h-20 w-64" /> };
export const Content: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-64" />
      <Skeleton className="h-4 w-48" />
    </div>
  ),
};
