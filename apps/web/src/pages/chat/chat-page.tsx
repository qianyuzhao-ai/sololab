import type { AgentView } from "@sololab/protocol";
import { MAIN_SESSION_ID } from "@sololab/protocol";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { Composer } from "../../components/composer.tsx";
import { ConnectionBanner } from "../../components/connection-banner.tsx";
import { IconButton } from "../../components/icon-button.tsx";
import { ArrowDownIcon } from "../../components/icons.tsx";
import { MessageBubble } from "../../components/message-bubble.tsx";
import { accountApi } from "../../lib/api.ts";
import { useChat } from "../../lib/use-chat.ts";
import { ChatSidebar } from "./sidebar.tsx";
import {
  TaskEventNote,
  TaskIncomingNote,
  TaskSessionHeader,
  useRenderTool,
} from "./task-views.tsx";

/** 空状态里的几个建议问题，点一下直接发。 */
const SUGGESTIONS = ["你能帮我做什么？", "帮我把今天要做的事排个优先级", "用三句话介绍一下你自己"];

/** 离底部多近算「在底部」，在底部时新内容来了自动跟着滚。 */
const NEAR_BOTTOM_PX = 80;

/**
 * 主对话页。agent 列表加载完发现没有这个 agent（删掉了、地址写错了），
 * 显示「找不到」，也不去连它的 WebSocket。
 */
export function ChatPage({ agentId }: { agentId: string }) {
  const { data: agents } = useQuery({ queryKey: ["agents"], queryFn: accountApi.agents });
  if (agents && !agents.some((a) => a.id === agentId)) {
    return (
      <div className="flex h-dvh">
        <ChatSidebar agents={agents} currentId={agentId} />
        <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-bg">
          <p className="m-0 text-title">找不到这个 agent</p>
          <p className="m-0 text-fg-muted">它可能已经被删掉了。</p>
          <Link to="/" className="text-accent">
            回到主 agent
          </Link>
        </main>
      </div>
    );
  }
  return <ChatView agentId={agentId} />;
}

/** 左侧栏 + 顶部 agent 名字和模型 + 消息 + 输入框。 */
function ChatView({ agentId }: { agentId: string }) {
  const { data: agents } = useQuery({ queryKey: ["agents"], queryFn: accountApi.agents });
  const { data: detail } = useQuery({
    queryKey: ["agent", agentId],
    queryFn: () => accountApi.agent(agentId),
  });
  const agent: AgentView | undefined = agents?.find((a) => a.id === agentId);
  const chat = useChat(agentId);
  const renderTool = useRenderTool(agents ?? []);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const canChat = chat.status.kind === "ready";
  const last = chat.lastMain;

  // 新内容来了：用户本来就在底部就跟着滚；往上翻了就不打扰，右下角出现「回到底部」。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 消息内容变化时都要检查一次
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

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
    setAtBottom(true);
  }

  function scrollToBottom() {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setAtBottom(true);
  }

  return (
    <div className="flex h-dvh">
      <ChatSidebar agents={agents ?? []} currentId={agentId} />

      <main className="relative flex min-w-0 flex-1 flex-col bg-bg">
        <header className="flex h-16 shrink-0 items-center justify-center">
          {agent && (
            <Link
              to="/settings/agents/$agentId"
              params={{ agentId: agent.id }}
              title="编辑这个 agent"
              className="flex items-center gap-2 rounded-full bg-surface py-1.5 pr-3 pl-1.5 text-fg no-underline hover:bg-surface-2"
            >
              <AgentAvatar color={agent.color} size="s" primary={agent.isPrimary} />
              <span className="text-body">{agent.name}</span>
              {detail?.model && (
                <span className="text-caption text-fg-muted">{detail.model.model}</span>
              )}
            </Link>
          )}
        </header>

        <div className="pointer-events-none absolute inset-x-0 top-18 z-10 flex justify-center">
          <div className="pointer-events-auto">
            <ConnectionBanner status={chat.status} />
          </div>
        </div>

        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX);
          }}
          className="flex-1 overflow-y-auto"
        >
          <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col gap-4 px-6 pt-2 pb-6">
            {chat.synced && chat.messages.length === 0 && agent && (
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
              const firstInTask =
                inTask && !chat.messages.slice(0, i).some((x) => x.sessionId === m.sessionId);
              const body =
                m.role === "event" ? (
                  <TaskEventNote message={m} agents={agents ?? []} />
                ) : inTask && m.role === "user" ? (
                  <TaskIncomingNote message={m} agents={agents ?? []} first={firstInTask} />
                ) : (
                  <MessageBubble
                    message={m}
                    renderTool={renderTool}
                    onRegenerate={
                      m.id === last?.id && m.role === "assistant" && !chat.generating && canChat
                        ? chat.retry
                        : undefined
                    }
                  />
                );
              return (
                <Fragment key={m.id}>
                  {header}
                  {body}
                </Fragment>
              );
            })}
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[760px] shrink-0 px-6 pb-5">
          {!atBottom && (
            <div className="absolute -top-12 right-6">
              <IconButton
                variant="filled"
                label="回到底部"
                onClick={scrollToBottom}
                className="shadow-lg"
              >
                <ArrowDownIcon />
              </IconButton>
            </div>
          )}
          {notice && (
            <p role="status" className="m-0 mb-2 text-center text-footnote text-fg-muted">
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
    </div>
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
      <h1 className="m-0 mt-2 text-headline font-semibold">{agent.name}</h1>
      {persona && <p className="m-0 max-w-[480px] text-fg-muted">{persona}</p>}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={disabled}
            onClick={() => onPick(s)}
            className="rounded-full border border-border bg-surface px-3.5 py-2 text-footnote hover:bg-surface-2 disabled:opacity-40"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
