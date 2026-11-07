/**
 * 到 UserDO 的事件连接：整个应用共用一条（登录后建立）。
 *
 * - 每次握手成功都发 user.sync，拿到所有 agent 的当前状态。
 * - 收到 user.activity：更新某个 agent 的状态（侧栏的「正在回复」和预览）。
 * - 收到 user.changed：让对应的数据重新拉一次（别的标签页、别的设备改了设置）。
 * - 收到 user.task：更新某个委派任务（对话里的任务卡片、侧栏的「进行中」）。
 */
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { AgentConnection, type UserServerMessage } from "./agent-connection.ts";
import { notifyTask } from "./app-settings.ts";
import { clientApp, socketUrl } from "./platform.ts";
import { LocalMcpProvider } from "./use-local-mcp.tsx";
import {
  type ActivityMap,
  applyActivityEvent,
  applyTaskEvent,
  queryKeysFor,
  type TaskMap,
} from "./user-events.ts";

const ActivityContext = createContext<ActivityMap>({});
const TaskContext = createContext<TaskMap>({});

export function UserEventsProvider({ children, owner }: { children: ReactNode; owner: string }) {
  const queryClient = useQueryClient();
  const connection = useMemo(
    () =>
      new AgentConnection({
        url: socketUrl("/api/me/ws"),
        app: clientApp,
        appVersion: __APP_VERSION__,
      }),
    [],
  );
  const [activities, dispatch] = useReducer(applyActivityEvent, {});
  const [tasks, dispatchTask] = useReducer(applyTaskEvent, {});

  const knownTasks = useRef<Record<string, { updatedAt: number; status: string }>>({});

  useEffect(() => {
    const offEvent = connection.onEvent((event) => {
      if (!event.type.startsWith("user.")) return;
      const userEvent = event as UserServerMessage;
      if (userEvent.type === "user.snapshot") {
        for (const task of userEvent.tasks)
          knownTasks.current[task.id] = { updatedAt: task.updatedAt, status: task.status };
      } else if (userEvent.type === "user.task") {
        const task = userEvent.task,
          prev = knownTasks.current[task.id];
        if (!prev || task.updatedAt > prev.updatedAt) {
          knownTasks.current[task.id] = { updatedAt: task.updatedAt, status: task.status };
          if (
            prev?.status !== task.status &&
            (task.status === "done" || task.status === "needs_input")
          ) {
            void notifyTask("SoloLab", task.status === "needs_input").catch((error) =>
              console.error("任务通知发送失败", error),
            );
          }
        }
      }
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
      for (const queryKey of queryKeysFor("mcp")) queryClient.invalidateQueries({ queryKey });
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
      <TaskContext value={tasks}>
        <LocalMcpProvider owner={owner} connection={connection}>
          {children}
        </LocalMcpProvider>
      </TaskContext>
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
