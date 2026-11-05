/**
 * 到 UserDO 的事件连接：整个应用共用一条（登录后建立）。
 *
 * - 每次握手成功都发 user.sync，拿到所有 agent 的当前状态。
 * - 收到 user.activity：更新某个 agent 的状态（侧栏的「正在回复」和预览）。
 * - 收到 user.changed：让对应的数据重新拉一次（别的标签页、别的设备改了设置）。
 * - 收到 user.task：更新某个委派任务（对话里的任务卡片、侧栏的「进行中」）。
 */
import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useReducer } from "react";
import { AgentConnection, type UserServerMessage } from "./agent-connection.ts";
import {
  type ActivityMap,
  applyActivityEvent,
  applyTaskEvent,
  queryKeysFor,
  type TaskMap,
} from "./user-events.ts";

const ActivityContext = createContext<ActivityMap>({});
const TaskContext = createContext<TaskMap>({});

function userSocketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/me/ws`;
}

export function UserEventsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const connection = useMemo(
    () => new AgentConnection({ url: userSocketUrl(), app: "web", appVersion: __APP_VERSION__ }),
    [],
  );
  const [activities, dispatch] = useReducer(applyActivityEvent, {});
  const [tasks, dispatchTask] = useReducer(applyTaskEvent, {});

  useEffect(() => {
    const offEvent = connection.onEvent((event) => {
      if (!event.type.startsWith("user.")) return;
      const userEvent = event as UserServerMessage;
      dispatch(userEvent);
      dispatchTask(userEvent);
      if (userEvent.type === "user.changed") {
        for (const queryKey of queryKeysFor(userEvent.topic)) {
          queryClient.invalidateQueries({ queryKey });
        }
      }
    });
    const offReady = connection.onReady(() => {
      connection.sendEvent({ type: "user.sync" });
      for (const queryKey of queryKeysFor("usage")) queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({ queryKey: ["mcp"] });
    });
    connection.start();
    return () => {
      offEvent();
      offReady();
      connection.stop();
    };
  }, [connection, queryClient]);

  return (
    <ActivityContext value={activities}>
      <TaskContext value={tasks}>{children}</TaskContext>
    </ActivityContext>
  );
}

/** 所有 agent 的状态（是不是正在回复、最后一条消息预览）。 */
export function useAgentActivity(): ActivityMap {
  return useContext(ActivityContext);
}

/** 进行中的和最近的委派任务。 */
export function useTasks(): TaskMap {
  return useContext(TaskContext);
}
