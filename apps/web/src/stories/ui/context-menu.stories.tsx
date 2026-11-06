import type { Meta, StoryObj } from "@storybook/react-vite";
import { Copy, Pencil, Pin, RotateCw, Trash2 } from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";

/** 右键菜单。我们用在侧栏的 agent（置顶、编辑）和消息气泡（复制、重新生成）上。 */
const meta = { title: "shadcn/Context Menu 右键菜单", component: ContextMenu } satisfies Meta<
  typeof ContextMenu
>;
export default meta;
type Story = StoryObj<typeof meta>;

function Area({ children }: { children: string }) {
  return (
    <div className="flex h-32 w-72 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
      {children}
    </div>
  );
}

/** 在虚线框里点右键。 */
export const Default: Story = {
  render: () => (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>
          <Area>右键点这里</Area>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuLabel>agent</ContextMenuLabel>
        <ContextMenuItem>
          <Pin />
          置顶
        </ContextMenuItem>
        <ContextMenuItem>
          <Pencil />
          编辑 agent
          <ContextMenuShortcut>⌘E</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive">
          <Trash2 />
          删除
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ),
};

/** 消息气泡上的菜单：复制、重新生成；不能用的项变灰。 */
export const WithDisabled: Story = {
  render: () => (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>
          <Area>右键点这里（重新生成不可用）</Area>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        <ContextMenuItem>
          <Copy />
          复制
        </ContextMenuItem>
        <ContextMenuItem disabled>
          <RotateCw />
          重新生成
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ),
};
