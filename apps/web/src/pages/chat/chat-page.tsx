import type { AgentView } from "@sololab/protocol";
import { MAIN_SESSION_ID } from "@sololab/protocol";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { Composer } from "../../components/composer.tsx";
import { ConnectionBanner } from "../../components/connection-banner.tsx";
import { MessageBubble } from "../../components/message-bubble.tsx";
import { TaskDetails } from "../../components/task-details.tsx";
import { TaskUsage } from "../../components/task-usage.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "../../components/ui/message-scroller.tsx";
import { accountApi } from "../../lib/api.ts";
import { useChat } from "../../lib/use-chat.ts";
import { useTasks } from "../../lib/use-user-events.tsx";
import { AgentIsland } from "./agent-island.tsx";
import { useShell } from "./app-shell.tsx";
import { ChatSidebar, ChatSplit } from "./sidebar.tsx";
import {
  TaskEventNote,
  TaskIncomingNote,
  TaskSessionHeader,
  useRenderTool,
} from "./task-views.tsx";

/** 空状态里的几个建议问题，点一下直接发。 */
const SUGGESTIONS = ["你能帮我做什么？", "帮我把今天要做的事排个优先级", "用三句话介绍一下你自己"];

/**
 * 主对话页。agent 列表加载完发现没有这个 agent（删掉了、地址写错了），
 * 显示「找不到」，也不去连它的 WebSocket。
 */
export function ChatPage({ agentId, taskId }: { agentId: string; taskId?: string }) {
  const {
    data: agents,
    error,
    refetch,
  } = useQuery({ queryKey: ["agents"], queryFn: accountApi.agents });
  const { sidebarOpen } = useShell();
  if (!agents)
    return (
      <main
        className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-background"
        role="status"
      >
        <p>{error ? "读取 agent 列表失败" : "正在加载…"}</p>
        {error && (
          <Button type="button" variant="link" className="h-auto p-0" onClick={() => refetch()}>
            重试
          </Button>
        )}
      </main>
    );
  if (agents && !agents.some((a) => a.id === agentId)) {
    return (
      <ChatSplit sidebar={sidebarOpen && <ChatSidebar agents={agents} currentId={agentId} />}>
        <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-background">
          <p className="m-0 text-lg">找不到这个 agent</p>
          <p className="m-0 text-muted-foreground">它可能已经被删掉了。</p>
          <Link to="/" className="text-primary">
            回到主 agent
          </Link>
        </main>
      </ChatSplit>
    );
  }
  return <ChatView agentId={agentId} taskId={taskId} />;
}

/** 左侧栏 + 顶部 agent 名字和模型 + 消息 + 输入框。 */
function ChatView({ agentId, taskId }: { agentId: string; taskId?: string }) {
  return (
    <MessageScrollerProvider
      key={`${agentId}:${taskId ?? "main"}`}
      autoScroll
      defaultScrollPosition={taskId ? "start" : "end"}
      scrollEdgeThreshold={80}
      scrollPreviousItemPeek={0}
    >
      <ChatViewContent agentId={agentId} taskId={taskId} />
    </MessageScrollerProvider>
  );
}

function ChatViewContent({ agentId, taskId }: { agentId: string; taskId?: string }) {
  const { data: agents } = useQuery({ queryKey: ["agents"], queryFn: accountApi.agents });
  const { sidebarOpen } = useShell();
  const { data: detail } = useQuery({
    queryKey: ["agent", agentId],
    queryFn: () => accountApi.agent(agentId),
  });
  const agent: AgentView | undefined = agents?.find((a) => a.id === agentId);
  const taskQuery = useQuery({
    queryKey: ["task", agentId, taskId],
    queryFn: () => accountApi.task(agentId, taskId ?? ""),
    enabled: !!taskId,
    retry: false,
  });
  const chat = useChat(agentId, taskQuery.data?.id === taskId ? taskId : undefined);
  const tasks = useTasks();
  const liveTask = taskId ? tasks[taskId] : undefined;
  const task =
    taskQuery.data && liveTask && liveTask.updatedAt >= taskQuery.data.updatedAt
      ? liveTask
      : taskQuery.data;
  const renderTool = useRenderTool(agents ?? [], task);
  const [draft, setDraft] = useState("");
  const { scrollToEnd, scrollToMessage } = useMessageScroller();
  const taskStartRef = useRef<HTMLDivElement>(null);
  const locatedTask = useRef<string | undefined>(undefined);
  const canChat = chat.status.kind === "ready";
  const last = chat.lastMain;
  const firstMessageBySession = new Map<string, string>();
  for (const message of chat.messages) {
    if (!firstMessageBySession.has(message.sessionId))
      firstMessageBySession.set(message.sessionId, message.id);
  }

  useLayoutEffect(() => {
    if (!taskId || locatedTask.current === taskId || !chat.taskSynced) return;
    const first = chat.messages.find((message) => message.sessionId === taskId);
    const target = first?.id ?? `task-empty-${taskId}`;
    if (scrollToMessage(target, { align: "start", behavior: "auto", scrollMargin: 72 })) {
      taskStartRef.current?.focus({ preventScroll: true });
      locatedTask.current = taskId;
    }
  }, [chat.messages, taskId, chat.taskSynced, scrollToMessage]);

  const taskDetails = task && (
    <TaskDetails
      task={task}
      fromName={agents?.find((a) => a.id === task.fromAgentId)?.name ?? "主 agent"}
      toName={agent?.name ?? "工作 agent"}
      usage={<TaskUsage taskId={task.id} messages={chat.messages} synced={chat.taskSynced} />}
    />
  );

  const [notice, setNotice] = useState<string>();
  useEffect(() => {
    if (!chat.notice) return;
    setNotice(chat.notice.detail);
    const t = setTimeout(() => setNotice(undefined), 3000);
    return () => clearTimeout(t);
  }, [chat.notice]);

  function send(text: string) {
    if (!text.trim() || !chat.send(text.trim())) return;
    setDraft("");
    scrollToEnd({ behavior: "auto" });
  }

  return (
    <ChatSplit sidebar={sidebarOpen && <ChatSidebar agents={agents ?? []} currentId={agentId} />}>
      <main className="relative flex min-w-0 flex-1 flex-col bg-background">
        {/* 顶栏浮在消息上面，自己没有底色、不占高度：消息能一直滚到最上面，从 agent 胶囊后面穿过去 */}
        <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex min-h-16 flex-wrap items-center justify-center gap-3 px-4 py-2 *:pointer-events-auto">
          {taskId && (
            <Link
              to="/agents/$agentId"
              params={{ agentId }}
              search={{}}
              className="text-sm text-primary hover:underline"
            >
              退出任务定位
            </Link>
          )}
          {agent && <AgentIsland agent={agent} detail={detail} />}
        </header>

        <div className="pointer-events-none absolute inset-x-0 top-18 z-10 flex justify-center">
          <div className="pointer-events-auto">
            <ConnectionBanner status={chat.status} />
          </div>
        </div>

        <MessageScroller className="size-auto min-h-0 w-full flex-1">
          <MessageScrollerViewport aria-label="消息列表" className="mask-none">
            <MessageScrollerContent className="mx-auto w-full max-w-190 gap-4 px-6 pt-18 pb-6">
              {taskId && (
                <div className="flex flex-col gap-2 text-sm" role="status">
                  {taskQuery.error || chat.taskError ? (
                    <>
                      <p className="m-0 text-status-failed">
                        {taskQuery.error?.message ?? chat.taskError}
                      </p>
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto self-start p-0"
                        onClick={() => {
                          void taskQuery.refetch();
                          chat.retryTask();
                        }}
                      >
                        重新加载任务
                      </Button>
                    </>
                  ) : (
                    (!task || !chat.taskSynced) && (
                      <p className="m-0 text-muted-foreground">正在加载完整执行过程…</p>
                    )
                  )}
                </div>
              )}
              {chat.synced && chat.messages.length === 0 && agent && !taskId && (
                <EmptyState
                  agent={agent}
                  persona={detail?.persona ?? ""}
                  onPick={send}
                  disabled={!canChat}
                />
              )}
              {chat.messages.map((m, i) => {
                const prev = chat.messages[i - 1];
                const inTask = m.sessionId !== MAIN_SESSION_ID;
                // 工作 agent 的窗口：任务会话的一段开头加一行「管家 派来的任务」。
                const header =
                  inTask && prev?.sessionId !== m.sessionId ? (
                    <TaskSessionHeader taskId={m.sessionId} agents={agents ?? []} />
                  ) : null;
                const firstInTask = inTask && firstMessageBySession.get(m.sessionId) === m.id;
                const body =
                  m.role === "event" ? (
                    <TaskEventNote message={m} agents={agents ?? []} />
                  ) : inTask && m.role === "user" ? (
                    <TaskIncomingNote
                      message={m}
                      agents={agents ?? []}
                      first={firstInTask}
                      task={m.sessionId === task?.id ? task : undefined}
                    />
                  ) : (
                    <MessageBubble
                      message={m}
                      renderTool={(part) => renderTool(part, m.sessionId)}
                      onRegenerate={
                        m.id === last?.id && m.role === "assistant" && !chat.generating && canChat
                          ? chat.retry
                          : undefined
                      }
                    />
                  );
                return (
                  <MessageScrollerItem
                    messageId={m.id}
                    key={m.id}
                    ref={m.sessionId === taskId && firstInTask ? taskStartRef : undefined}
                    tabIndex={m.sessionId === taskId && firstInTask ? -1 : undefined}
                    className={`flex flex-col gap-4 ${m.sessionId === taskId ? "rounded-md border-l-2 border-primary pl-4" : ""}`}
                  >
                    {m.sessionId === task?.id && firstInTask ? taskDetails : header}
                    {body}
                  </MessageScrollerItem>
                );
              })}
              {task && chat.taskSynced && !chat.messages.some((m) => m.sessionId === task.id) && (
                <MessageScrollerItem
                  messageId={`task-empty-${task.id}`}
                  ref={taskStartRef}
                  tabIndex={-1}
                  className="flex flex-col gap-3"
                >
                  {taskDetails}
                  <p className="m-0 text-sm text-muted-foreground">
                    还没有执行记录，工作 agent 开始后会自动显示。
                  </p>
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton
            aria-label="回到底部"
            title="回到底部"
            type="button"
            behavior="auto"
            size="icon"
            className="rounded-full shadow-lg motion-reduce:transition-none"
          />
        </MessageScroller>

        <div className="relative mx-auto w-full max-w-[760px] shrink-0 px-6 pb-5">
          {notice && (
            <p role="status" className="m-0 mb-2 text-center text-sm text-muted-foreground">
              {notice}
            </p>
          )}
          <Composer
            value={draft}
            onChange={setDraft}
            onSend={() => send(draft)}
            onStop={chat.stop}
            generating={chat.generating}
            disabled={!canChat}
            placeholder={agent ? `给 ${agent.name} 发消息` : "发消息"}
          />
        </div>
      </main>
    </ChatSplit>
  );
}

/** 还没有任何对话：大头像、名字、人格、几个建议问题。 */
function EmptyState({
  agent,
  persona,
  onPick,
  disabled,
}: {
  agent: AgentView;
  persona: string;
  onPick: (text: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="my-auto flex flex-col items-center gap-3 py-12 text-center">
      <AgentAvatar color={agent.color} size="xl" primary={agent.isPrimary} />
      <h1 className="m-0 mt-2 text-2xl font-semibold">{agent.name}</h1>
      {persona && <p className="m-0 max-w-[480px] text-muted-foreground">{persona}</p>}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <Button
            key={s}
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => onPick(s)}
            className="rounded-full"
          >
            {s}
          </Button>
        ))}
      </div>
    </div>
  );
}
