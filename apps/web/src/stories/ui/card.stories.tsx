import type { Meta, StoryObj } from "@storybook/react-vite";
import { MoreHorizontal } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.tsx";

const meta = { title: "shadcn/Card 卡片", component: Card } satisfies Meta<typeof Card>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  size = "default",
  footer = true,
  action = true,
}: {
  size?: "default" | "sm";
  footer?: boolean;
  action?: boolean;
}) {
  return (
    <Card size={size} className="w-80">
      <CardHeader>
        <CardTitle>工作区</CardTitle>
        <CardDescription>最近更新于今天。</CardDescription>
        {action && (
          <CardAction>
            <Button variant="ghost" size="icon-xs" aria-label="更多">
              <MoreHorizontal />
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>管理你的工作区和项目。</CardContent>
      {footer && (
        <CardFooter>
          <Button className="w-full" size={size === "sm" ? "sm" : "default"}>
            打开项目
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
export const Sizes: Story = {
  render: () => (
    <div className="flex items-start gap-6">
      <Example />
      <Example size="sm" />
    </div>
  ),
};
export const WithoutFooter: Story = { render: () => <Example footer={false} /> };
export const WithoutAction: Story = { render: () => <Example action={false} /> };
