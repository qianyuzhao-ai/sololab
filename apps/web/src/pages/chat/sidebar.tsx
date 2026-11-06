import type { AgentView } from "@sololab/protocol";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pencil, Pin, PinOff, Plus } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";
import { accountApi } from "../../lib/api.ts";
import { useAgentActivity, useTasks } from "../../lib/use-user-events.tsx";
import { hasActiveTask } from "../../lib/user-events.ts";

/**
 * 主对话页的 agent 列表。账号和设置在窗口外框左边那一列（app-shell.tsx）。
 *
 * - 置顶的 agent 排在最上面，显示成大卡片（可以置顶好几个，按置顶的先后排）。
 * - 其余的一行一行列，主 agent 排第一。主 agent 不管在哪，都靠头像右下角的黄色星标区分。
 * - 右键点 agent：置顶 / 取消置顶、编辑。
 */
/** agent 列表的宽度（像素）：默认跟 Figma 一样 304，能拖到 240～480。拖过的宽度记在本机。 */
const LIST_WIDTH = { default: 304, min: 240, max: 480 };
const LIST_WIDTH_KEY = "sololab.agentListWidth";

function savedListWidth(): number {
  const value = Number(localStorage.getItem(LIST_WIDTH_KEY));
  return value >= LIST_WIDTH.min && value <= LIST_WIDTH.max ? value : LIST_WIDTH.default;
}

/**
 * 对话页的左右两栏：左边 agent 列表，右边对话。中间那条线能拖动，调 agent 列表的宽度。
 * - 窗口变大变小时，agent 列表保持原来的像素宽度，多出来的给对话区。
 * - 拖完的宽度存在 localStorage，换 agent、重开 App 都还是这个宽度。
 * - 收起 agent 列表时（标题栏的按钮）只剩对话区。
 */
export function ChatSplit({
  sidebar,
  children,
}: {
  sidebar: ReactNode | null;
  children: ReactNode;
}) {
  if (!sidebar) return <div className="flex min-w-0 flex-1">{children}</div>;
  return (
    <ResizablePanelGroup orientation="horizontal" className="min-w-0 flex-1">
      <ResizablePanel
        id="agent-list"
        defaultSize={`${savedListWidth()}px`}
        minSize={`${LIST_WIDTH.min}px`}
        maxSize={`${LIST_WIDTH.max}px`}
        groupResizeBehavior="preserve-pixel-size"
        onResize={(size) => localStorage.setItem(LIST_WIDTH_KEY, String(Math.round(size.inPixels)))}
      >
        {sidebar}
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="chat" className="flex">
        {children}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

export function ChatSidebar({ agents, currentId }: { agents: AgentView[]; currentId: string }) {
  const pinned = agents
    .filter((a) => a.pinnedAt !== null)
    .sort((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0));
  const rest = agents
    .filter((a) => a.pinnedAt === null)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  const hasWorker = agents.some((a) => !a.isPrimary);
  const activity = useAgentActivity();
  const tasks = useTasks();
  /** agent 的状态：有没做完的任务是「进行中」，在跟你聊是「正在回复」。 */
  const statusOf = (id: string) =>
    hasActiveTask(tasks, id) ? "进行中" : activity[id]?.busy ? "正在回复" : null;

  return (
    <div className="relative h-full w-full bg-sidebar">
      <nav
        aria-label="agent"
        className="flex h-full w-full flex-col gap-1 overflow-y-auto px-3 pt-4 pb-16"
      >
        {pinned.length > 0 && (
          <div
            className={`pb-3 ${pinned.length === 1 ? "flex justify-center" : "grid grid-cols-2 gap-2"}`}
          >
            {pinned.map((a) => (
              <AgentMenu key={a.id} agent={a}>
                <AgentLink
                  agent={a}
                  className={`flex flex-col items-center gap-2 rounded-lg pt-5 pb-3.5 no-underline ${
                    pinned.length === 1 ? "w-40" : "w-full"
                  } ${currentId === a.id ? "bg-accent" : "hover:bg-muted"}`}
                >
                  <AgentAvatar color={a.color} size="xl" primary={a.isPrimary} />
                  <span className="max-w-full truncate px-2 text-base text-foreground">
                    {a.name}
                  </span>
                  {statusOf(a.id) && (
                    <span className="text-xs text-status-running">{statusOf(a.id)}</span>
                  )}
                </AgentLink>
              </AgentMenu>
            ))}
          </div>
        )}

        {rest.map((a) => {
          const status = statusOf(a.id);
          return (
            <AgentMenu key={a.id} agent={a}>
              <AgentLink
                agent={a}
                className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-foreground no-underline ${
                  currentId === a.id ? "bg-accent" : "hover:bg-muted"
                }`}
              >
                <span className="relative">
                  <AgentAvatar color={a.color} size="l" primary={a.isPrimary} />
                  {/* 主 agent 的右下角是星标，状态只用右边的文字表示，免得两个角标叠在一起 */}
                  {status && !a.isPrimary && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-status-running ring-2 ring-sidebar"
                    />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-base">{a.name}</span>
                    {status && (
                      <span className="ml-auto shrink-0 text-xs text-status-running">{status}</span>
                    )}
                  </span>
                  {activity[a.id]?.preview && (
                    <span className="truncate text-sm text-muted-foreground">
                      {activity[a.id]?.preview?.text}
                    </span>
                  )}
                </span>
              </AgentLink>
            </AgentMenu>
          );
        })}

        {!hasWorker && (
          <span className="px-3 py-2 text-sm text-muted-foreground">
            还没有工作 agent。点右下角的「+」建一个，比如「研究员」。
          </span>
        )}
      </nav>

      {/* 新建工作 agent：浮在列表右下角，列表底下留了 pb-16 的空，最后一行不会被挡住 */}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            asChild
            className="absolute right-3 bottom-3 rounded-full"
          >
            <Link to="/settings/agents/new" aria-label="新建工作 agent">
              <Plus />
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">新建工作 agent</TooltipContent>
      </Tooltip>
    </div>
  );
}

/**
 * 点进这个 agent 的对话。主 agent 的地址是首页。
 * 外面套着右键菜单的 Trigger（asChild），它会塞进来 onContextMenu、data-state、ref 这些，
 * 所以剩下的 props 要原样转给 Link，不然右键菜单打不开。
 */
function AgentLink({ agent, ...props }: { agent: AgentView } & Omit<ComponentProps<"a">, "href">) {
  return agent.isPrimary ? (
    <Link {...props} to="/" />
  ) : (
    <Link {...props} to="/agents/$agentId" params={{ agentId: agent.id }} />
  );
}

/** 右键菜单：置顶 / 取消置顶、编辑。改完先直接改本地的列表，服务端广播过来再以它为准。 */
function AgentMenu({ agent, children }: { agent: AgentView; children: ReactNode }) {
  const queryClient = useQueryClient();
  const pin = useMutation({
    mutationFn: (pinned: boolean) => accountApi.pinAgent(agent.id, pinned),
    onSuccess: (updated) => {
      queryClient.setQueryData<AgentView[]>(["agents"], (list) =>
        list?.map((a) => (a.id === updated.id ? updated : a)),
      );
      void queryClient.invalidateQueries({ queryKey: ["agents"] });
    },
  });
  const isPinned = agent.pinnedAt !== null;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        <ContextMenuItem disabled={pin.isPending} onSelect={() => pin.mutate(!isPinned)}>
          {isPinned ? <PinOff /> : <Pin />}
          {isPinned ? "取消置顶" : "置顶"}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem asChild>
          <Link to="/settings/agents/$agentId" params={{ agentId: agent.id }}>
            <Pencil />
            编辑 agent
          </Link>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
