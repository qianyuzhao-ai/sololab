import type { AgentPromptInput } from "@sololab/desktop/api";
import { useCallback, useRef, useState } from "react";
import type { ComposerDraftEntry } from "./composer-drafts.ts";

export type QueuedPrompt = {
  id: string;
  sessionId: string;
  label: string;
  prompt: AgentPromptInput[];
  status: "waiting" | "editing" | "sending" | "failed";
  priority?: "queue" | "steer";
  /** 原始输入框草稿快照（文本、内联标签、附件），二次编辑时用于无损还原与重算。 */
  draft?: ComposerDraftEntry;
};

export type QueuedPromptPatch = Pick<QueuedPrompt, "label" | "prompt" | "draft">;

export type PromptQueueController = {
  getQueue(): QueuedPrompt[];
  enqueue(entry: Omit<QueuedPrompt, "status" | "priority">): void;
  /**
   * 插话 / 插队：将新消息插到当前会话队列最前并取消当前正在执行的轮次，
   * 原轮次一旦结束立刻发送这条插话，优先于此前排队的普通消息。
   */
  steer(
    entry: Omit<QueuedPrompt, "status" | "priority">,
    cancel: () => Promise<void>,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ): Promise<void>;
  /** 把队列中已有消息立刻置顶为插话，打断当前轮次并优先发送；可选同步提交二次编辑内容。 */
  steerQueued(
    id: string,
    cancel: (sessionId: string) => Promise<void>,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
    patch?: QueuedPromptPatch,
  ): Promise<void>;
  /** 进入二次编辑态并暂停队头继续自动派发；返回是否成功进入编辑态。 */
  startEdit(id: string): boolean;
  /** 保存二次编辑内容并恢复等待发送（保留原队列位置）；返回所属 sessionId。 */
  update(id: string, patch: QueuedPromptPatch): string | null;
  /** 取消二次编辑，还原进入编辑前的状态（waiting/failed）；返回所属 sessionId。 */
  cancelEdit(id: string): string | null;
  /** 从队列中移除指定消息；正在发送中的消息不可移除。返回所属 sessionId。 */
  remove(id: string): string | null;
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
  hasWaiting(sessionId: string): boolean;
  isSteering(sessionId: string): boolean;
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
  const steering = new Set<string>();
  const editReturnStatus = new Map<string, "waiting" | "failed">();

  const setQueue = (next: QueuedPrompt[]) => {
    queue = next;
    onChange?.(next);
  };

  // 严格按队头顺序派发：如果队头正在编辑或失败停住，后续等待项不得越位抢发。
  // 一旦派发进入对话时间线就立刻从排队列表移除，避免整轮回复期间一直滞留在下方。
  const shiftNext = (sessionId: string): QueuedPrompt | undefined => {
    const head = queue.find((item) => item.sessionId === sessionId);
    if (head?.status !== "waiting") return undefined;
    setQueue(queue.filter((item) => item.id !== head.id));
    return head;
  };

  // 发送失败时放回该会话队头并标为 failed，供用户重试、编辑或取消，同时阻塞后续排队项。
  const restoreFailed = (entry: QueuedPrompt) => {
    const failed: QueuedPrompt = { ...entry, status: "failed" };
    const firstIndex = queue.findIndex((item) => item.sessionId === entry.sessionId);
    if (firstIndex < 0) {
      setQueue([...queue, failed]);
      return;
    }
    setQueue([...queue.slice(0, firstIndex), failed, ...queue.slice(firstIndex)]);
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
        const wasSteering = steering.delete(sessionId);
        if (!ok && !wasSteering) {
          restoreFailed(next);
          return;
        }
      } catch {
        if (steering.delete(sessionId)) {
          continue;
        }
        restoreFailed(next);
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
          const wasSteering = steering.delete(sessionId);
          if (ok || wasSteering) await drainInternal(sessionId, execute);
        },
        async () => {
          // 若是插话触发的 cancel 导致本轮以异常结束，仍继续 drain 把插话发出去。
          if (steering.delete(sessionId)) {
            await drainInternal(sessionId, execute);
          }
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

  const dispatchSteer = async (
    sessionId: string,
    cancel: () => Promise<void>,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ): Promise<void> => {
    if (running.has(sessionId)) {
      steering.add(sessionId);
      try {
        await cancel();
      } catch {
        // 即使取消请求失败，也保留在队列最前等待当前轮结束自动派发。
      }
      if (!running.has(sessionId)) {
        steering.delete(sessionId);
        await drain(sessionId, execute);
      }
      return;
    }
    try {
      await cancel();
    } catch {
      // 忽略（当前轮可能刚好结束）。
    }
    await drain(sessionId, execute);
  };

  const steer = async (
    entry: Omit<QueuedPrompt, "status" | "priority">,
    cancel: () => Promise<void>,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
  ): Promise<void> => {
    const queued: QueuedPrompt = { ...entry, status: "waiting", priority: "steer" };
    setQueue([queued, ...queue]);
    await dispatchSteer(entry.sessionId, cancel, execute);
  };

  const steerQueued = async (
    id: string,
    cancel: (sessionId: string) => Promise<void>,
    execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
    patch?: QueuedPromptPatch,
  ): Promise<void> => {
    const target = queue.find((item) => item.id === id);
    if (!target || target.status === "sending") return;
    editReturnStatus.delete(id);
    const promoted: QueuedPrompt = {
      ...target,
      ...(patch ?? {}),
      status: "waiting",
      priority: "steer",
    };
    setQueue([promoted, ...queue.filter((item) => item.id !== id)]);
    await dispatchSteer(target.sessionId, () => cancel(target.sessionId), execute);
  };

  return {
    getQueue: () => queue,
    enqueue(entry) {
      setQueue([...queue, { ...entry, status: "waiting", priority: "queue" }]);
    },
    steer,
    steerQueued,
    startEdit(id) {
      const target = queue.find((item) => item.id === id);
      if (!target || (target.status !== "waiting" && target.status !== "failed")) return false;
      editReturnStatus.set(id, target.status);
      setQueue(queue.map((item) => (item.id === id ? { ...item, status: "editing" } : item)));
      return true;
    },
    update(id, patch) {
      const target = queue.find((item) => item.id === id);
      if (!target || target.status === "sending") return null;
      editReturnStatus.delete(id);
      setQueue(
        queue.map((item) =>
          item.id === id
            ? {
                ...item,
                label: patch.label,
                prompt: patch.prompt,
                ...(patch.draft !== undefined ? { draft: patch.draft } : {}),
                status: "waiting",
              }
            : item,
        ),
      );
      return target.sessionId;
    },
    cancelEdit(id) {
      const target = queue.find((item) => item.id === id);
      if (target?.status !== "editing") return null;
      const previous = editReturnStatus.get(id) ?? "waiting";
      editReturnStatus.delete(id);
      setQueue(queue.map((item) => (item.id === id ? { ...item, status: previous } : item)));
      return target.sessionId;
    },
    remove(id) {
      const target = queue.find((item) => item.id === id);
      if (!target || target.status === "sending") return null;
      editReturnStatus.delete(id);
      setQueue(queue.filter((item) => item.id !== id));
      return target.sessionId;
    },
    retry(id) {
      editReturnStatus.delete(id);
      setQueue(queue.map((item) => (item.id === id ? { ...item, status: "waiting" } : item)));
    },
    launch,
    drain,
    isRunning: (sessionId) => running.has(sessionId),
    hasWaiting: (sessionId) =>
      queue.some((item) => item.sessionId === sessionId && item.status === "waiting"),
    isSteering: (sessionId) => steering.has(sessionId),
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
    (entry: Omit<QueuedPrompt, "status" | "priority">) => controller.enqueue(entry),
    [controller],
  );
  const steer = useCallback(
    (
      entry: Omit<QueuedPrompt, "status" | "priority">,
      cancel: () => Promise<void>,
      execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
    ) => controller.steer(entry, cancel, execute),
    [controller],
  );
  const steerQueued = useCallback(
    (
      id: string,
      cancel: (sessionId: string) => Promise<void>,
      execute: (sessionId: string, blocks: AgentPromptInput[]) => Promise<boolean>,
      patch?: QueuedPromptPatch,
    ) => controller.steerQueued(id, cancel, execute, patch),
    [controller],
  );
  const startEdit = useCallback((id: string) => controller.startEdit(id), [controller]);
  const update = useCallback(
    (id: string, patch: QueuedPromptPatch) => controller.update(id, patch),
    [controller],
  );
  const cancelEdit = useCallback((id: string) => controller.cancelEdit(id), [controller]);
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
  const hasWaiting = useCallback(
    (sessionId: string) => controller.hasWaiting(sessionId),
    [controller],
  );
  const isSteering = useCallback(
    (sessionId: string) => controller.isSteering(sessionId),
    [controller],
  );

  return {
    queue,
    enqueue,
    steer,
    steerQueued,
    startEdit,
    update,
    cancelEdit,
    remove,
    retry,
    launch,
    drain,
    hasWaiting,
    isSteering,
  };
}
