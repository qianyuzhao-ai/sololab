import type { Meta, StoryObj } from "@storybook/react-vite";
import { Spinner } from "../../components/ui/spinner.tsx";

const meta = { title: "shadcn/Spinner 加载", component: Spinner } satisfies Meta<typeof Spinner>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const WithLabel: Story = {
  render: () => (
    <div className="flex items-center gap-2 text-sm">
      <Spinner />
      正在加载…
    </div>
  ),
};
