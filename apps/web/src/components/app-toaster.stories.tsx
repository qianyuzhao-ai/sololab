import type { Meta, StoryObj } from "@storybook/react-vite";
import { toast } from "sonner";
import { AppToaster } from "./app-toaster.tsx";
import { Button } from "./ui/button.tsx";

const meta = {
  title: "组件/AppToaster 轻提示",
  component: AppToaster,
  decorators: [
    (Story) => (
      <div className="flex min-h-40 items-center justify-center gap-2 p-6">
        <Button type="button" size="sm" onClick={() => toast.success("配置已保存")}>
          成功提示
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            toast("已删除 1 条记忆", {
              action: {
                label: "撤销",
                onClick: () => toast.info("已恢复该条记忆"),
              },
            })
          }
        >
          带撤销操作
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          onClick={() => toast.error("操作失败，请稍后重试")}
        >
          错误提示
        </Button>
        {Story()}
      </div>
    ),
  ],
} satisfies Meta<typeof AppToaster>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};
