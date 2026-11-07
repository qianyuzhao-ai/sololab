import type { MemoryView } from "@sololab/protocol";
import { EMBEDDING_MODEL, type MemoryIndex } from "./index.ts";
import type { MemoryStore } from "./store.ts";

export class MemoryService {
  private readonly store: MemoryStore;
  private readonly index?: MemoryIndex;
  private syncing?: Promise<void>;

  constructor(store: MemoryStore, index?: MemoryIndex) {
    this.store = store;
    this.index = index;
  }

  async recall(query: string, limit: number): Promise<MemoryView[]> {
    if (this.index) {
      try {
        const ids = await this.index.query(query, limit * 2);
        const hits = ids.flatMap((id) => {
          const memory = this.store.get(id);
          return memory ? [memory] : [];
        });
        if (hits.length) return hits.slice(0, limit);
      } catch {
        console.warn("向量检索失败，改用本地记忆索引");
      }
    }
    return this.store.search(query, limit);
  }

  async forget(id?: string): Promise<number> {
    const ids = this.store.remove(id);
    await this.removeVectors(ids);
    return ids.length;
  }

  sync(): Promise<void> {
    this.syncing ??= this.syncPending().finally(() => {
      this.syncing = undefined;
    });
    return this.syncing;
  }

  private async syncPending(): Promise<void> {
    if (!this.index) return;
    for (const { id, content } of this.store.pending()) {
      if (!this.store.get(id)) continue;
      try {
        await this.index.upsert(id, content);
      } catch {
        this.store.failed(id);
        continue;
      }
      // 删除可能发生在嵌入请求期间，补删刚写进去的向量。
      if (!this.store.indexed(id, EMBEDDING_MODEL)) await this.removeVectors([id]);
    }
  }

  private async removeVectors(ids: string[]): Promise<void> {
    if (!ids.length || !this.index) return;
    try {
      await this.index.remove(ids);
    } catch {
      console.warn("记忆向量清理失败");
    }
  }
}
