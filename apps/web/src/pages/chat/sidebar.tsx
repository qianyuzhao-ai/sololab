import type { AgentView } from "@sololab/protocol";
import { Link } from "@tanstack/react-router";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { PlusIcon } from "../../components/icons.tsx";
import { useAgentActivity, useTasks } from "../../lib/use-user-events.tsx";
import { hasActiveTask } from "../../lib/user-events.ts";

/** 主对话页的 agent 列表：主 agent 卡片置顶，下面是工作 agent。账号和设置在窗口外框左边那一列（app-shell.tsx）。 */
export function ChatSidebar({ agents, currentId }: { agents: AgentView[]; currentId: string }) {
  const primary = agents.find((a) => a.isPrimary);
  const workers = agents.filter((a) => !a.isPrimary);
  const activity = useAgentActivity();
  const tasks = useTasks();
  /** 工作 agent 的状态：有没做完的任务是「进行中」，在跟你聊是「正在回复」。 */
  const workerStatus = (id: string) =>
    hasActiveTask(tasks, id) ? "进行中" : activity[id]?.busy ? "正在回复" : null;

  return (
    <nav
      aria-label="agent"
      className="flex w-76 shrink-0 flex-col gap-1 overflow-y-auto border-r bg-sidebar px-3 pt-4 pb-3"
    >
      {primary && (
        <div className="flex justify-center pb-4">
          <Link
            to="/"
            className={`flex w-40 flex-col items-center gap-2 rounded-lg pt-5 pb-3.5 no-underline ${
              currentId === primary.id ? "bg-accent" : "bg-muted hover:bg-accent"
            }`}
          >
            <AgentAvatar color={primary.color} size="xl" primary />
            <span className="text-base text-foreground">{primary.name}</span>
            {activity[primary.id]?.busy && (
              <span className="text-xs text-status-running">正在回复</span>
            )}
          </Link>
        </div>
      )}

      <div className="flex items-center pr-1 pl-3">
        <span className="flex-1 text-xs text-muted-foreground">工作 agent</span>
        <Link
          to="/settings/agents/new"
          aria-label="新建工作 agent"
          title="新建工作 agent"
          className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <PlusIcon width={16} height={16} />
        </Link>
      </div>
      {workers.length === 0 ? (
        <span className="px-3 py-2 text-sm text-muted-foreground">
          还没有。点右上角的「+」建一个，比如「研究员」。
        </span>
      ) : (
        workers.map((a) => (
          <Link
            key={a.id}
            to="/agents/$agentId"
            params={{ agentId: a.id }}
            className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-foreground no-underline ${
              currentId === a.id ? "bg-accent" : "hover:bg-muted"
            }`}
          >
            <span className="relative">
              <AgentAvatar color={a.color} size="l" />
              {workerStatus(a.id) && (
                <span
                  aria-hidden="true"
                  className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-status-running ring-2 ring-sidebar"
                />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-2">
                <span className="truncate text-base">{a.name}</span>
                {workerStatus(a.id) && (
                  <span className="ml-auto shrink-0 text-xs text-status-running">
                    {workerStatus(a.id)}
                  </span>
                )}
              </span>
              {activity[a.id]?.preview && (
                <span className="truncate text-sm text-muted-foreground">
                  {activity[a.id]?.preview?.text}
                </span>
              )}
            </span>
          </Link>
        ))
      )}
    </nav>
  );
}
