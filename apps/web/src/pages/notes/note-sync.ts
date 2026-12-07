export type NoteSaveEvent = {
  pageId: string;
  sourceId: string;
};

type SaveListener = (event: NoteSaveEvent) => void;

const saveQueues = new Map<string, Promise<void>>();
const listeners = new Set<SaveListener>();

/**
 * 同一篇笔记按 `pageId` 串行排队保存：多个右侧标签同时打开同一页时，
 * 不会因为并发落盘互相盖掉，并在每次保存成功后通知其他标签刷新。
 */
export function runSerializedNoteSave<T>(
  pageId: string,
  sourceId: string,
  save: () => Promise<T>,
): Promise<T> {
  const previous = saveQueues.get(pageId) ?? Promise.resolve();
  const task = previous
    .catch(() => {})
    .then(async () => {
      const result = await save();
      for (const listener of [...listeners]) {
        listener({ pageId, sourceId });
      }
      return result;
    });

  const queued: Promise<void> = task.then(
    () => {
      if (saveQueues.get(pageId) === queued) saveQueues.delete(pageId);
    },
    () => {
      if (saveQueues.get(pageId) === queued) saveQueues.delete(pageId);
    },
  );
  saveQueues.set(pageId, queued);
  return task;
}

/** 等某一篇笔记当前已排队的保存全部落盘，读笔记前调用可保证拿到最新内容。 */
export async function waitForNoteSaves(pageId: string): Promise<void> {
  while (true) {
    const current = saveQueues.get(pageId);
    if (!current) return;
    await current;
  }
}

/** 订阅任意笔记标签保存完成的通知，方便其他同页实例同步刷新。 */
export function subscribeNoteSaved(listener: SaveListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
