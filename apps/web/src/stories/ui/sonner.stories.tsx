import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect } from "react";
import { toast } from "sonner";
import { Toaster } from "../../components/ui/sonner.tsx";

const meta = { title: "shadcn/Sonner 通知", component: Toaster } satisfies Meta<typeof Toaster>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({ theme }: { theme: "light" | "dark" }) {
  useEffect(() => {
    const ids = [
      toast("通知", {
        description: "项目设置已更新。",
        duration: Infinity,
        action: { label: "关闭", onClick: () => toast.dismiss() },
      }),
      toast.success("已保存", { description: "你的更改已保存。", duration: Infinity }),
      toast.error("保存失败", { description: "请稍后重试。", duration: Infinity }),
    ];
    return () => {
      for (const id of ids) toast.dismiss(id);
    };
  }, []);
  return <Toaster theme={theme} position="top-right" expand visibleToasts={3} />;
}
export const Types: Story = {
  render: (_args, context) => (
    <Example theme={context.globals.theme === "dark" ? "dark" : "light"} />
  ),
};
