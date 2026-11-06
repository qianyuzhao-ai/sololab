import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "../../components/ui/popover.tsx";

const meta = { title: "shadcn/Popover 浮动面板", component: Popover } satisfies Meta<
  typeof Popover
>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({ open = false }: { open?: boolean }) {
  return (
    <div className="flex h-64 items-center justify-center">
      <Popover defaultOpen={open}>
        <PopoverTrigger asChild>
          <Button variant="outline">环境</Button>
        </PopoverTrigger>
        <PopoverContent>
          <PopoverHeader>
            <PopoverTitle>运行环境</PopoverTitle>
            <PopoverDescription>设置项目的运行环境。</PopoverDescription>
          </PopoverHeader>
          <Input defaultValue="本地" aria-label="运行环境" />
          <Button className="w-full">保存</Button>
        </PopoverContent>
      </Popover>
    </div>
  );
}
export const Default: Story = { render: () => <Example /> };
export const Open: Story = { render: () => <Example open /> };
