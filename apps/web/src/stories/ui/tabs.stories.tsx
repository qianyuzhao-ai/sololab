import type { Meta, StoryObj } from "@storybook/react-vite";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";

const meta = { title: "shadcn/Tabs 标签页", component: Tabs } satisfies Meta<typeof Tabs>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  variant = "default",
  orientation = "horizontal",
}: {
  variant?: "default" | "line";
  orientation?: "horizontal" | "vertical";
}) {
  return (
    <Tabs defaultValue="overview" orientation={orientation} className="w-80">
      <TabsList variant={variant}>
        <TabsTrigger value="overview">概览</TabsTrigger>
        <TabsTrigger value="settings">设置</TabsTrigger>
        <TabsTrigger value="history" disabled>
          记录
        </TabsTrigger>
      </TabsList>
      <TabsContent value="overview">工作区概览。</TabsContent>
      <TabsContent value="settings">修改工作区设置。</TabsContent>
      <TabsContent value="history">查看最近记录。</TabsContent>
    </Tabs>
  );
}
export const Variants: Story = {
  render: () => (
    <div className="flex flex-col gap-6">
      <Example />
      <Example variant="line" />
    </div>
  ),
};
export const Vertical: Story = {
  render: () => (
    <div className="flex flex-col gap-6">
      <Example orientation="vertical" />
      <Example variant="line" orientation="vertical" />
    </div>
  ),
};
