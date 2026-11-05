import { DatabaseSync } from "node:sqlite";
import type { UsageRecord } from "@sololab/protocol";
import { describe, expect, it, vi } from "vitest";
import type { Sql } from "../src/providers/store.ts";
import { usageMetrics } from "../src/usage/metrics.ts";
import { UsageOutbox } from "../src/usage/outbox.ts";

const record: UsageRecord = {
  id: "r:0",
  agentId: "a",
  agentName: "a",
  providerId: "p",
  providerName: "p",
  model: "m",
  taskId: null,
  at: 0,
  usage: usageMetrics(null),
  price: null,
};
function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((s: TemplateStringsArray, ...v: unknown[]) =>
    db
      .prepare(s.reduce((q, p, i) => q + p + (i < v.length ? "?" : ""), ""))
      .all(...(v as never[]))) as Sql;
  return new UsageOutbox(sql);
}
describe("持久化用量上报", () => {
  it("正在运行的不提前上报；结算后只报一次", async () => {
    const outbox = setup(),
      report = vi.fn().mockResolvedValue(undefined);
    outbox.begin(record);
    await outbox.flush(report);
    expect(report).not.toHaveBeenCalled();
    outbox.settle(record.id, usageMetrics({ inputTokens: 10, outputTokens: 3, totalTokens: 13 }));
    await outbox.flush(report);
    await outbox.flush(report);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0]?.[0].usage.totalTokens).toBe(13);
  });
  it("上报失败不丢记录，恢复后重试相同 id", async () => {
    const outbox = setup();
    outbox.begin(record);
    outbox.settle(record.id);
    await expect(
      outbox.flush(async () => {
        throw Error("offline");
      }),
    ).rejects.toThrow("offline");
    const report = vi.fn().mockResolvedValue(undefined);
    await outbox.flush(report);
    expect(report.mock.calls[0]?.[0].id).toBe("r:0");
  });
  it("DO 重启把未结算调用记为未知，而不是零消费", async () => {
    const outbox = setup();
    outbox.begin(record);
    outbox.recover();
    const report = vi.fn().mockResolvedValue(undefined);
    await outbox.flush(report);
    expect(report.mock.calls[0]?.[0].usage.totalTokens).toBeNull();
  });
});
