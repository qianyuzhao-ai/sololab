import type { Meta, StoryObj } from "@storybook/react-vite";
import { CircleCheck } from "lucide-react";
import { Marker, MarkerContent, MarkerIcon } from "../../components/ui/marker.tsx";

const meta = { title: "shadcn/Marker 对话标记", component: Marker } satisfies Meta<typeof Marker>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Variants: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-6">
      {(["default", "separator", "border"] as const).map((variant) => (
        <Marker key={variant} variant={variant}>
          <MarkerIcon>
            <CircleCheck />
          </MarkerIcon>
          <MarkerContent>上下文已更新</MarkerContent>
        </Marker>
      ))}
    </div>
  ),
};
