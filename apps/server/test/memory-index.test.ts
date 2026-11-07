import { Buffer } from "node:buffer";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { EMBEDDING_MODEL, type MemoryIndex, vectorIndex } from "../src/memory/index.ts";
import { MemoryService } from "../src/memory/service.ts";
import { MemoryStore } from "../src/memory/store.ts";
import { memoryTools } from "../src/memory/tools.ts";
import type { Sql } from "../src/providers/store.ts";

function memory(index: MemoryIndex) {
  const db = new DatabaseSync(":memory:");
  const sql = ((parts: TemplateStringsArray, ...values: unknown[]) =>
    db.prepare(parts.join("?")).all(...(values as never[]))) as Sql;
  const store = new MemoryStore(sql, (fn) => fn());
  const service = new MemoryService(store, index);
  const tools = memoryTools({
    remember: async (text, tags) => store.add(text, tags, "main", 1).id,
    recall: (query, limit) => service.recall(query, limit),
    forget: (id) => service.forget(id),
  });
  return { service, store, tools };
}

const execution = { toolCallId: "t", messages: [], context: {} };

it("向量服务失败仍能用三个工具，删除后旧向量也不能返回原文", async () => {
  const index = {
    upsert: vi.fn(async () => {
      throw new Error("quota");
    }),
    query: vi.fn<MemoryIndex["query"]>().mockRejectedValue(new Error("offline")),
    remove: vi.fn(async () => {
      throw new Error("offline");
    }),
  };
  const { service, tools, store } = memory(index);
  const result = await tools.remember.execute({ content: "铜鸢样本是青绿色" }, execution);
  if (!("id" in result)) throw new Error("remember 应返回单个结果");
  const { id } = result;
  await service.sync();
  expect(store.pending().map((entry) => entry.id)).toEqual([id]);
  expect(await tools.recall.execute({ query: "铜鸢样本" }, execution)).toMatchObject([{ id }]);
  expect(await tools.forget.execute({ memory_id: id }, execution)).toEqual({ removed: true });
  index.query.mockResolvedValue([id]);
  expect(await tools.recall.execute({ query: "铜鸢样本" }, execution)).toEqual([]);
});

it("补写期间删除记忆会补删迟到的向量", async () => {
  let finish!: () => void;
  const index = {
    upsert: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    ),
    query: async () => [],
    remove: vi.fn(async () => {}),
  };
  const { service, store } = memory(index);
  const { id } = store.add("测试样本", [], "main", 1);
  const sync = service.sync();
  await service.forget(id);
  finish();
  await sync;
  expect(index.remove.mock.calls).toEqual([[[id]], [[id]]]);
  expect(store.get(id)).toBeUndefined();
});

it("嵌入和向量绑定只收到当前 agent 的 namespace，metadata 没有原文", async () => {
  const values = Array.from({ length: 1024 }, () => 0.5);
  const run = vi.fn(async () => ({ data: [values] }));
  const upsert = vi.fn(async () => ({}));
  const query = vi.fn(async () => ({ matches: [{ id: "id" }] }));
  const index = { upsert, query } as unknown as VectorizeIndex;
  const ai = { run } as unknown as Ai;
  const a = vectorIndex(ai, index, "user-a:agent");
  const b = vectorIndex(ai, index, "user-b:agent");
  await a.upsert("id", "测试记忆");
  expect(await a.query("测试", 5)).toEqual(["id"]);
  await b.query("测试", 5);
  const namespace = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("user-a:agent"));
  const ns = Buffer.from(namespace).toString("hex");
  expect(run).toHaveBeenCalledWith(EMBEDDING_MODEL, { text: ["测试记忆"] });
  expect(upsert).toHaveBeenCalledWith([
    { id: "id", values, namespace: ns, metadata: { memoryId: "id" } },
  ]);
  expect(query).toHaveBeenNthCalledWith(1, values, { namespace: ns, topK: 5 });
  expect(query).not.toHaveBeenNthCalledWith(2, values, { namespace: ns, topK: 5 });
});
