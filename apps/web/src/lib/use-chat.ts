import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { AgentConnection, type ChatServerMessage } from "./agent-connection.ts";
import {
  applyChatEvent,
  EMPTY_CHAT,
  isGenerating,
  lastMainMessage,
  syncFrom,
} from "./chat-state.ts";
import { clientApp } from "./platform.ts";
import { watchTaskHistory } from "./task-history.ts";
import { agentSocketUrl } from "./use-agent-connection.ts";

/**
 * 跟某个 agent 对话：连 WebSocket、收发 chat.* 消息、维护消息列表。
 * 每次握手成功（包括断线重连）都发一次 chat.sync，把缺的消息补上。
 * 换 agent 时组件要用 key 重建，不然会留着上一个 agent 的消息。
 */
export function useChat(agentId: string, taskId?: string) {
  const connection = useMemo(
    () =>
      new AgentConnection({
        url: agentSocketUrl(agentId),
        app: clientApp,
        appVersion: __APP_VERSION__,
      }),
    [agentId],
  );
  const [state, dispatch] = useReducer(applyChatEvent, EMPTY_CHAT);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** 第一次 chat.history 回来之前，不显示空状态，免得闪一下。 */
  const [synced, markSynced] = useReducer(() => true, false);
  const [taskHistory, setTaskHistory] = useState<{ id?: string; synced: boolean; error?: string }>({
    synced: false,
  });
  const [taskRetry, retryTask] = useReducer((n: number) => n + 1, 0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 用户重试时重新订阅并从头补齐任务
  useEffect(() => {
    if (!taskId) return;
    return watchTaskHistory(connection, taskId, dispatch, (synced, error) => {
      setTaskHistory({ id: taskId, synced, error });
    });
  }, [connection, taskId, taskRetry]);

  useEffect(() => {
    const offChat = connection.onEvent((event) => {
      if (!event.type.startsWith("chat.")) return;
      if (event.type === "chat.history" && event.sessionId) return;
      dispatch(event as ChatServerMessage);
      if (event.type === "chat.history") markSynced();
    });
    const offReady = connection.onReady(() => {
      connection.sendEvent({ type: "chat.sync", afterSeq: syncFrom(stateRef.current) });
    });
    connection.start();
    return () => {
      offChat();
      offReady();
      connection.stop();
    };
  }, [connection]);

  const { status } = useSyncExternalStore(connection.subscribe, connection.getSnapshot);

  return {
    status,
    synced,
    taskSynced: taskHistory.id === taskId && taskHistory.synced,
    taskError: taskHistory.id === taskId ? taskHistory.error : undefined,
    retryTask,
    messages: state.messages,
    /** 主对话的最后一条（工作 agent 的窗口里还有任务会话的消息，重新生成只对主对话）。 */
    lastMain: lastMainMessage(state),
    notice: state.notice,
    generating: isGenerating(state),
    send: (text: string) =>
      connection.sendEvent({ type: "chat.send", clientId: crypto.randomUUID(), text }),
    stop: () => connection.sendEvent({ type: "chat.stop" }),
    retry: () => connection.sendEvent({ type: "chat.retry" }),
  };
}
