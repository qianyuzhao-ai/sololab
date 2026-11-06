/**
 * 对话里跟委派任务有关的两样东西，要读实时的任务状态和 agent 列表，所以放在页面这层：
 * - delegate 工具片段 → 任务卡片（状态跟着 user.task 变）
 * - 任务通知消息（role 是 event）→ 居中一行「消息来自 研究员」
 * - 工作 agent 的窗口里，任务会话的开头 → 一行「管家 派来的任务 · 状态」；派来的内容和回复 → 「消息来自 管家」
 */
import type { AgentView, ChatMessage, TaskPart, TaskView, ToolPart } from "@sololab/protocol";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RelayNote } from "../../components/relay-note.tsx";
import { StatusChip } from "../../components/status-chip.tsx";
import { TaskCard } from "../../components/task-card.tsx";
import { accountApi } from "../../lib/api.ts";
import { useTasks } from "../../lib/use-user-events.tsx";
import { TASK_STATUS } from "../../lib/user-events.ts";

/** delegate 工具的参数和结果里我们要用的字段。 */
function delegateInfo(part: ToolPart): { agentId?: string; brief?: string; taskId?: string } {
  const input = (part.input ?? {}) as { agent_id?: unknown; brief?: unknown };
  const output = (part.output ?? {}) as { taskId?: unknown };
  return {
    agentId: typeof input.agent_id === "string" ? input.agent_id : undefined,
    brief: typeof input.brief === "string" ? input.brief : undefined,
    taskId: typeof output.taskId === "string" ? output.taskId : undefined,
  };
}

/** 任务卡片下面那行说明。结果一般是 Markdown，卡片里只放一行预览，去掉标记符号。 */
function taskDetail(t: TaskView): string | null {
  const text =
    t.status === "done"
      ? t.result
      : t.status === "needs_input"
        ? t.question
        : t.status === "failed"
          ? t.error
          : null;
  return text
    ? text
        .replace(/[*#`>_]+/g, "")
        .replace(/\s+/g, " ")
        .trim()
    : null;
}

/**
 * 给 MessageBubble 的 renderTool：
 * - 主 agent 的 delegate 成功了 → 任务卡片
 * - 工作 agent 的 complete_task / ask_requester 成功了 → 「已发消息给 管家」，展开就是交回的结果 / 问的问题
 * - 其他工具用默认的工具卡片
 */
export function useRenderTool(agents: AgentView[], selectedTask?: TaskView) {
  const tasks = useTasks();
  const primary = agents.find((a) => a.isPrimary);
  return (part: ToolPart, sessionId?: string) => {
    const sessionTask = selectedTask?.id === sessionId ? selectedTask : tasks[sessionId ?? ""];
    const requester = agents.find((a) => a.id === sessionTask?.fromAgentId) ?? primary;
    if (
      (part.toolName === "complete_task" || part.toolName === "ask_requester") &&
      part.state === "done"
    ) {
      const input = (part.input ?? {}) as { result?: unknown; question?: unknown };
      const body = String(
        (part.toolName === "complete_task" ? input.result : input.question) ?? "",
      );
      return (
        <RelayNote
          direction="to"
          agentName={requester?.name ?? "主 agent"}
          agentColor={requester?.color ?? "purple"}
          title={part.toolName === "complete_task" ? "交回结果" : "提了个问题"}
          body={body}
          defaultOpen
        />
      );
    }
    if (part.toolName !== "delegate" || part.state !== "done") return null;
    return <DelegatedTaskCard part={part} agents={agents} />;
  };
}

function DelegatedTaskCard({ part, agents }: { part: ToolPart; agents: AgentView[] }) {
  const tasks = useTasks();
  const info = delegateInfo(part);
  const live = info.taskId ? tasks[info.taskId] : undefined;
  const query = useQuery({
    queryKey: ["task", info.agentId, info.taskId],
    queryFn: () => accountApi.task(info.agentId ?? "", info.taskId ?? ""),
    enabled: !live && !!info.agentId && !!info.taskId,
    retry: false,
  });
  const task = live && (!query.data || live.updatedAt >= query.data.updatedAt) ? live : query.data;
  const agent = agents.find((a) => a.id === (task?.toAgentId ?? info.agentId));
  return (
    <TaskCard
      agentName={agent?.name ?? "工作 agent"}
      agentColor={agent?.color ?? "blue"}
      title={task?.brief ?? info.brief ?? ""}
      status={
        task?.status ?? (query.error || !info.taskId || !info.agentId ? "unavailable" : "loading")
      }
      detail={task ? taskDetail(task) : query.error?.message}
      action={
        info.taskId && (task?.toAgentId ?? info.agentId) ? (
          <Link
            to="/agents/$agentId"
            params={{ agentId: task?.toAgentId ?? info.agentId ?? "" }}
            search={{ task: info.taskId }}
            className="inline-block rounded-sm py-2 text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            查看执行过程 →
          </Link>
        ) : null
      }
    />
  );
}

const EVENT_TITLE: Record<TaskPart["event"], string> = {
  done: "完成了任务",
  failed: "任务失败了",
  needs_input: "提了个问题",
};

/** 任务通知消息。 */
export function TaskEventNote({ message, agents }: { message: ChatMessage; agents: AgentView[] }) {
  const part = message.parts.find((p): p is TaskPart => p.type === "task");
  if (!part) return null;
  const agent = agents.find((a) => a.id === part.agentId);
  return (
    <RelayNote
      direction="from"
      agentName={agent?.name ?? part.agentName}
      agentColor={agent?.color ?? "blue"}
      title={`${EVENT_TITLE[part.event]}：${part.brief}`}
      body={part.text}
      failed={part.event === "failed"}
    />
  );
}

/** 工作 agent 的窗口里，一段任务会话的开头：谁派的、现在什么状态。 */
export function TaskSessionHeader({ taskId, agents }: { taskId: string; agents: AgentView[] }) {
  const tasks = useTasks();
  const task = tasks[taskId];
  const from = agents.find((a) => a.id === task?.fromAgentId) ?? agents.find((a) => a.isPrimary);
  const status = task ? TASK_STATUS[task.status] : null;
  return (
    <div className="flex items-center gap-3 pt-2 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      <span>{from?.name ?? "主 agent"} 派来的任务</span>
      {status && <StatusChip tone={status.tone}>{status.label}</StatusChip>}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/** 任务会话里主 agent 发来的消息（任务内容、回复）。默认展开，内容就是要做的事。 */
export function TaskIncomingNote({
  message,
  agents,
  first,
  task: selectedTask,
}: {
  message: ChatMessage;
  agents: AgentView[];
  first: boolean;
  task?: TaskView;
}) {
  const tasks = useTasks();
  const task = selectedTask ?? tasks[message.sessionId];
  const from = agents.find((a) => a.id === task?.fromAgentId) ?? agents.find((a) => a.isPrimary);
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  return (
    <RelayNote
      direction="from"
      agentName={from?.name ?? "主 agent"}
      agentColor={from?.color ?? "purple"}
      title={first ? "派来的任务" : "回复"}
      body={text}
      defaultOpen
    />
  );
}
