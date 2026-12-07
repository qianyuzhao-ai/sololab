export type CanvasSaveEvent = {
  canvasId: string;
  sourceId: string;
};

type SaveListener = (event: CanvasSaveEvent) => void;

const saveQueues = new Map<string, Promise<void>>();
const listeners = new Set<SaveListener>();

/**
 * 同一张画布按 `canvasId` 串行排队保存：多个右侧标签同时打开同一张画布时，
 * 避免并发落盘互相盖掉，并在每次保存成功后通知其他标签同步画板。
 */
export function runSerializedCanvasSave<T>(
  canvasId: string,
  sourceId: string,
  save: () => Promise<T>,
): Promise<T> {
  const previous = saveQueues.get(canvasId) ?? Promise.resolve();
  const task = previous
    .catch(() => {})
    .then(async () => {
      const result = await save();
      for (const listener of [...listeners]) {
        listener({ canvasId, sourceId });
      }
      return result;
    });

  const queued: Promise<void> = task.then(
    () => {
      if (saveQueues.get(canvasId) === queued) saveQueues.delete(canvasId);
    },
    () => {
      if (saveQueues.get(canvasId) === queued) saveQueues.delete(canvasId);
    },
  );
  saveQueues.set(canvasId, queued);
  return task;
}

/** 等某一张画布当前已排队的保存全部落盘，读取前调用可保证拿到最新画布内容。 */
export async function waitForCanvasSaves(canvasId: string): Promise<void> {
  while (true) {
    const current = saveQueues.get(canvasId);
    if (!current) return;
    await current;
  }
}

/** 订阅任意画布标签保存完成的通知，方便其他同画布实例刷新。 */
export function subscribeCanvasSaved(listener: SaveListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
