import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Archive,
  ArrowUp,
  Bot,
  Copy,
  Globe,
  LogOut,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { Avatar, AvatarFallback } from "../components/ui/avatar.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Bubble, BubbleContent } from "../components/ui/bubble.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../components/ui/card.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu.tsx";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "../components/ui/input-group.tsx";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "../components/ui/item.tsx";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageHeader,
} from "../components/ui/message.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select.tsx";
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
} from "../components/ui/sidebar.tsx";
import { Switch } from "../components/ui/switch.tsx";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs.tsx";

/**
 * Mac 端的页面样例：对话页、设置页、弹窗、菜单。
 *
 * 功能块 4 用它来比较风格方案，最后选了「Mac 原生感」。以后调 token 时，也在这几页上整体看效果。
 * 每一页都只用 components/ui 里的 shadcn 组件搭，不改组件本身。用顶部工具栏的「主题」切深浅色。
 */
const meta = {
  title: "页面样例/Mac 端",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const conversations = [
  { title: "整理本周的竞品资料", active: true },
  { title: "给登录页写文案" },
  { title: "排查 staging 部署失败" },
  { title: "周报草稿" },
];

const agents = [
  { name: "研究员", initial: "研", color: "bg-agent-blue" },
  { name: "写手", initial: "写", color: "bg-agent-pink" },
  { name: "工程师", initial: "工", color: "bg-agent-green" },
];

function AppSidebar() {
  return (
    <Sidebar collapsible="none" className="border-r border-sidebar-border">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">
              <Bot />
              <span className="font-medium">SoloLab</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton variant="outline">
              <Plus />
              <span>新对话</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>对话</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {conversations.map(({ title, active }) => (
                <SidebarMenuItem key={title}>
                  <SidebarMenuButton isActive={active}>
                    <span>{title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>工作 agent</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {agents.map(({ name, initial, color }) => (
                <SidebarMenuItem key={name}>
                  <SidebarMenuButton>
                    <Avatar size="sm">
                      <AvatarFallback className={`${color} text-on-agent`}>
                        {initial}
                      </AvatarFallback>
                    </Avatar>
                    <span>{name}</span>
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
            <SidebarMenuButton>
              <Settings />
              <span>偏好设置</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

function ChatMain() {
  return (
    <main className="flex min-w-0 flex-1 flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <span className="truncate text-sm font-medium">整理本周的竞品资料</span>
        <Badge variant="secondary">进行中</Badge>
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="搜索">
            <Search />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="更多">
            <MoreHorizontal />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-6 py-6">
        <Message align="end">
          <MessageContent>
            <Bubble align="end">
              <BubbleContent>帮我把这周三家竞品的更新整理成一页，重点看定价变化。</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>

        <Message>
          <MessageAvatar>
            <Avatar>
              <AvatarFallback className="bg-agent-purple text-on-agent">主</AvatarFallback>
            </Avatar>
          </MessageAvatar>
          <MessageContent>
            <MessageHeader>主 agent</MessageHeader>
            <Bubble variant="muted">
              <BubbleContent>
                好的。我让研究员先去查三家的官网和更新日志，查完我来汇总。
              </BubbleContent>
            </Bubble>
            <Item variant="outline" size="sm" className="max-w-md">
              <ItemMedia variant="icon">
                <Globe />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>研究员 · 搜索网页</ItemTitle>
                <ItemDescription>查了 3 个网站，找到 2 条定价更新</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Badge variant="outline">已完成</Badge>
              </ItemActions>
            </Item>
            <Bubble variant="muted">
              <BubbleContent>
                整理好了：A 家把专业版从 20 美元涨到 25 美元；B 家加了按量计费；C 家这周没有变化。
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      </div>

      <div className="shrink-0 px-6 pb-6">
        <InputGroup>
          <InputGroupTextarea placeholder="给主 agent 发消息…" aria-label="消息" />
          <InputGroupAddon align="block-end">
            <InputGroupButton size="icon-sm" variant="ghost" aria-label="添加附件">
              <Paperclip />
            </InputGroupButton>
            <InputGroupButton
              size="icon-sm"
              variant="default"
              className="ml-auto"
              aria-label="发送"
            >
              <ArrowUp />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </main>
  );
}

/** 对话页：侧栏 + 消息 + 工具调用 + 输入框。最常看的一页。 */
export const 对话页: Story = {
  render: () => (
    <SidebarProvider className="h-screen min-h-0">
      <AppSidebar />
      <ChatMain />
    </SidebarProvider>
  ),
};

/** 设置页：标签页、表单、开关、下拉框、主次按钮、危险按钮。 */
export const 设置页: Story = {
  render: () => (
    <div className="flex min-h-screen justify-center bg-background p-8 text-foreground">
      <div className="flex w-full max-w-xl flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">偏好设置</h1>
          <p className="text-sm text-muted-foreground">这些设置会同步到你的所有设备。</p>
        </div>
        <Tabs defaultValue="general">
          <TabsList>
            <TabsTrigger value="general">通用</TabsTrigger>
            <TabsTrigger value="models">模型</TabsTrigger>
            <TabsTrigger value="account">账户</TabsTrigger>
          </TabsList>
        </Tabs>
        <Card>
          <CardHeader>
            <CardTitle>主 agent</CardTitle>
            <CardDescription>跟你聊天、分派任务的那个 agent。</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="agent-name">名字</FieldLabel>
                <Input id="agent-name" defaultValue="小助手" />
              </Field>
              <Field>
                <FieldLabel>默认模型</FieldLabel>
                <Select defaultValue="opus">
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="opus">Claude Opus</SelectItem>
                    <SelectItem value="sonnet">Claude Sonnet</SelectItem>
                    <SelectItem value="haiku">Claude Haiku</SelectItem>
                  </SelectContent>
                </Select>
                <FieldDescription>新建对话时默认用这个模型。</FieldDescription>
              </Field>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="notify">任务完成时通知我</FieldLabel>
                  <FieldDescription>工作 agent 做完任务后，发一条系统通知。</FieldDescription>
                </FieldContent>
                <Switch id="notify" defaultChecked />
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter className="justify-end gap-2">
            <Button variant="outline">取消</Button>
            <Button>保存</Button>
          </CardFooter>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle>退出登录</CardTitle>
            <CardDescription>退出后，这台设备上的本地缓存会被清掉。</CardDescription>
          </CardHeader>
          <CardFooter className="justify-end">
            <Button variant="destructive">
              <LogOut data-icon="inline-start" />
              退出登录
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  ),
};

/** 弹窗：打开状态，带遮罩、输入框和底部按钮。 */
export const 弹窗: Story = {
  render: () => (
    <div className="min-h-screen bg-background p-8 text-foreground">
      <p className="text-sm text-muted-foreground">弹窗后面的页面内容，用来看遮罩的效果。</p>
      <Dialog defaultOpen>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重命名对话</DialogTitle>
            <DialogDescription>新名字会同步到你的所有设备。</DialogDescription>
          </DialogHeader>
          <Input defaultValue="整理本周的竞品资料" aria-label="对话名字" />
          <DialogFooter>
            <Button variant="outline">取消</Button>
            <Button>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  ),
};

/** 菜单：打开状态，带分组标题、快捷键、勾选项和危险项。 */
export const 菜单: Story = {
  render: () => (
    <div className="min-h-screen bg-background p-8 text-foreground">
      <DropdownMenu defaultOpen modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="对话操作">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>对话</DropdownMenuLabel>
          <DropdownMenuItem>
            <Pencil />
            重命名
            <DropdownMenuShortcut>⌘R</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <Copy />
            复制链接
            <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <Archive />
            归档
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked>置顶</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem>静音通知</DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive">
            <Trash2 />
            删除对话
            <DropdownMenuShortcut>⌘⌫</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ),
};
