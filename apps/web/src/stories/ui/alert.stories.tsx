import type { Meta, StoryObj } from "@storybook/react-vite";
import { Info, TriangleAlert, X } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../../components/ui/alert.tsx";
import { Button } from "../../components/ui/button.tsx";

const meta = { title: "shadcn/Alert 提示条", component: Alert } satisfies Meta<typeof Alert>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({ icon = true, action = false }: { icon?: boolean; action?: boolean }) {
  return (
    <div className="flex w-96 flex-col gap-4">
      {(["default", "destructive"] as const).map((variant) => (
        <Alert key={variant} variant={variant}>
          {icon && (variant === "destructive" ? <TriangleAlert /> : <Info />)}
          <AlertTitle>{variant === "destructive" ? "操作失败" : "提示"}</AlertTitle>
          <AlertDescription>请检查网络连接，然后重试。</AlertDescription>
          {action && (
            <AlertAction>
              <Button variant="ghost" size="icon-xs" aria-label="关闭">
                <X />
              </Button>
            </AlertAction>
          )}
        </Alert>
      ))}
    </div>
  );
}
export const Variants: Story = { render: () => <Example /> };
export const WithoutIcon: Story = { render: () => <Example icon={false} /> };
export const WithAction: Story = { render: () => <Example action /> };
