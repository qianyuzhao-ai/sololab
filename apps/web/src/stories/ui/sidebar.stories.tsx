import type { Meta, StoryObj } from "@storybook/react-vite";
import { Archive, Bot, File, Search, Settings } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
} from "../../components/ui/sidebar.tsx";
import { TooltipProvider } from "../../components/ui/tooltip.tsx";

const meta = { title: "shadcn/Sidebar 侧栏", component: Sidebar } satisfies Meta<typeof Sidebar>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={!collapsed} className="h-96 min-h-0 w-fit">
        <Sidebar collapsible="icon" className="relative h-full">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="SoloLab">
                  <Bot />
                  <span>SoloLab</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarSeparator />
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>工作区</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {[
                    { label: "项目", Icon: File, active: true },
                    { label: "对话", Icon: Bot },
                    { label: "搜索", Icon: Search },
                    { label: "归档", Icon: Archive, disabled: true },
                  ].map(({ label, Icon, active, disabled }) => (
                    <SidebarMenuItem key={label}>
                      <SidebarMenuButton isActive={active} disabled={disabled} tooltip={label}>
                        <Icon />
                        <span>{label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="设置">
                  <Settings />
                  <span>设置</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
      </SidebarProvider>
    </TooltipProvider>
  );
}
export const Expanded: Story = { render: () => <Example /> };
export const Collapsed: Story = { render: () => <Example collapsed /> };
export const MenuSizes: Story = {
  render: () => (
    <SidebarProvider className="min-h-0 w-64">
      <div className="flex w-full flex-col gap-2 bg-sidebar p-2 text-sidebar-foreground">
        {(["default", "outline"] as const).map((variant) =>
          (["sm", "default", "lg"] as const).map((size) => (
            <SidebarMenuButton key={`${variant}-${size}`} variant={variant} size={size}>
              <File />
              <span>
                {variant} / {size}
              </span>
            </SidebarMenuButton>
          )),
        )}
      </div>
    </SidebarProvider>
  ),
};
