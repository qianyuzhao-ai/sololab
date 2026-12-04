import type { AgentPromptInput } from "@sololab/desktop/api";
import { useCallback, useRef, useState } from "react";

export type QueuedPrompt = {
  id: string;
  sessionId: string;
  label: string;
  prompt: AgentPromptInput[];
  status: "waiting" | "sending" | "failed";
};

export type PromptQueueController = {
  getQueue(): QueuedPrompt[];
  enqueue(entry: Omit<QueuedPrompt, "status">): void;
  remove(id: string): void;
  retry(id: string): void;
  /**
   * 立即在后台触发一次 prompt 执行（不阻塞调用方清空输入框），结束后按序自动派发同会话排队消息。
   * 返回的 Promise 仅在所有本轮及紧随的排队消息都派发结束时 settle，调用方无需 await 即可立刻恢复输入框。
   */
  launch(
    sessionId: string,
    blocks: AgentPromptInput[],
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ): Promise<void>;
  drain(
    sessionId: string,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ): Promise<void>;
  isRunning(sessionId: string): boolean;
};

/**
 * 纯逻辑的 ACP prompt 调度与排队控制器：
 * - 第一轮 prompt 发出后立刻进入 running，但不阻塞调用方释放输入框锁；
 * - 运行期间新消息进入 waiting 队列；
 * - 当前轮结束后自动顺序 drain 同会话的下一条 waiting 消息，同一会话不会并发 drain。
 */
export function createPromptQueueController(
  onChange?: (queue: QueuedPrompt[]) => void,
): PromptQueueController {
  let queue: QueuedPrompt[] = [];
  const running = new Set<string>();

  const setQueue = (next: QueuedPrompt[]) => {
    queue = next;
    onChange?.(next);
  };

  const shiftNext = (sessionId: string): QueuedPrompt | undefined => {
    const next = queue.find((item) => item.sessionId === sessionId && item.status === "waiting");
    if (!next) return undefined;
    setQueue(queue.map((item) => (item.id === next.id ? { ...item, status: "sending" } : item)));
    return next;
  };

  const drainInternal = async (
    sessionId: string,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ) => {
    for (;;) {
      const next = shiftNext(sessionId);
      if (!next) return;
      try {
        const ok = await execute(sessionId, next.prompt);
        if (ok) {
          setQueue(queue.filter((item) => item.id !== next.id));
        } else {
          setQueue(
            queue.map((item) => (item.id === next.id ? { ...item, status: "failed" } : item)),
          );
          return;
        }
      } catch {
        setQueue(queue.map((item) => (item.id === next.id ? { ...item, status: "failed" } : item)));
        return;
      }
    }
  };

  const launch = (
    sessionId: string,
    blocks: AgentPromptInput[],
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ): Promise<void> => {
    running.add(sessionId);
    let execution: Promise<boolean>;
    try {
      execution = execute(sessionId, blocks);
    } catch (error) {
      execution = Promise.reject(error);
    }
    return execution
      .then(
        async (ok) => {
          if (ok) await drainInternal(sessionId, execute);
        },
        () => {
          // 错误已由 execute 写入时间线并处理认证跳转，此处仅释放 running 状态。
        },
      )
      .finally(() => {
        running.delete(sessionId);
      });
  };

  const drain = (
    sessionId: string,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ): Promise<void> => {
    if (running.has(sessionId)) return Promise.resolve();
    running.add(sessionId);
    return drainInternal(sessionId, execute).finally(() => {
      running.delete(sessionId);
    });
  };

  return {
    getQueue: () => queue,
    enqueue(entry) {
      setQueue([...queue, { ...entry, status: "waiting" }]);
    },
    remove(id) {
      const target = queue.find((item) => item.id === id);
      if (!target || target.status === "sending") return;
      setQueue(queue.filter((item) => item.id !== id));
    },
    retry(id) {
      setQueue(queue.map((item) => (item.id === id ? { ...item, status: "waiting" } : item)));
    },
    launch,
    drain,
    isRunning: (sessionId) => running.has(sessionId),
  };
}

/**
 * 回复中排队消息队列：等当前 `session/prompt` 结束后按顺序自动发送下一条。
 */
export function useAgentPromptQueue() {
  const [queue, setQueue] = useState<QueuedPrompt[]>([]);
  const controllerRef = useRef<PromptQueueController | undefined>(undefined);
  controllerRef.current ??= createPromptQueueController(setQueue);
  const controller = controllerRef.current;

  const enqueue = useCallback(
    (entry: Omit<QueuedPrompt, "status">) => controller.enqueue(entry),
    [controller],
  );
  const remove = useCallback((id: string) => controller.remove(id), [controller]);
  const retry = useCallback((id: string) => controller.retry(id), [controller]);
  const launch = useCallback(
    (
      sessionId: string,
      blocks: AgentPromptInput[],
      execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
    ) => controller.launch(sessionId, blocks, execute),
    [controller],
  );
  const drain = useCallback(
    (
      sessionId: string,
      execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
    ) => controller.drain(sessionId, execute),
    [controller],
  );

  return { queue, enqueue, remove, retry, launch, drain };
}
