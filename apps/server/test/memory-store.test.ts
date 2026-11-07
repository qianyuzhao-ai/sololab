import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { MemoryStore } from "../src/memory/store.ts";
import type { Sql } from "../src/providers/store.ts";

function store() {
  const db = new DatabaseSync(":memory:");
  const sql = ((parts: TemplateStringsArray, ...values: unknown[]) =>
    db.prepare(parts.join("?")).all(...(values as never[]))) as Sql;
  return new MemoryStore(sql, (fn) => fn());
}

it("中文词能命中，删除后检索和列表同步消失，其他 agent 看不到", () => {
  const a = store();
  const b = store();
  const saved = a.add("我下周三去上海出差", ["行程"], "main", 12);
  expect(a.search("什么时候去上海出差？", 5)).toEqual([saved]);
  expect(a.search("上海", 5)).toEqual([saved]);
  expect(b.search("上海出差", 5)).toEqual([]);
  expect(b.remove(saved.id)).toEqual([]);
  expect(a.remove(saved.id)).toEqual([saved.id]);
  expect(a.search("上海出差", 5)).toEqual([]);
  expect(a.list().memories).toEqual([]);
});

it("失败最多重试三次，新记忆可以重新开启补写，已建索引不再补写", () => {
  const a = store();
  const { id } = a.add("周三出差", [], "main", 1);
  for (let attempt = 0; attempt < 3; attempt++) a.failed(id);
  expect(a.pending()).toEqual([]);
  a.retryExhausted();
  expect(a.pending()).toEqual([{ id, content: "周三出差" }]);
  expect(a.indexed(id, "bge-m3")).toBe(true);
  expect(a.pending()).toEqual([]);
  a.remove();
  expect(a.indexed(id, "bge-m3")).toBe(false);
});

it("按稳定游标翻页，清空后关键词索引也清空", () => {
  const a = store();
  for (let n = 1; n <= 51; n++) a.add(`检索样本 ${n}`, [], "main", n);
  const page = a.list();
  expect(page.memories.map((memory) => memory.sourceSeq)).toEqual(
    Array.from({ length: 50 }, (_, n) => 51 - n),
  );
  expect(a.list(page.nextCursor ?? undefined).memories.map((memory) => memory.sourceSeq)).toEqual([
    1,
  ]);
  expect(a.remove()).toHaveLength(51);
  expect(a.search("检索样本", 10)).toEqual([]);
});
