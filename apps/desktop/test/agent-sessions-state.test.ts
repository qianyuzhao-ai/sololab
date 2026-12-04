import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentSessionsStateStore, sessionStateKey } from "../src/main/agent-sessions-state.ts";

const tempDirs: string[] = [];

async function makeTempFile(name = "agent-sessions.json"): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "sololab-sessions-state-"));
  tempDirs.push(dir);
  return join(dir, name);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("AgentSessionsStateStore", () => {
  it("supports archive, unarchive, markDeleted and persists across instances", async () => {
    const file = await makeTempFile();
    const store = new AgentSessionsStateStore(file);

    expect(await store.listArchived()).toEqual([]);
    expect(await store.getHiddenKeys()).toEqual(new Set());

    const archived = await store.archive({
      presetId: "agy",
      sessionId: "s1",
      title: "重构侧栏",
      cwd: "/Users/demo/Developer/sololab",
      updatedAt: "2026-12-04T10:00:00.000Z",
    });
    expect(archived.presetId).toBe("agy");
    expect(archived.sessionId).toBe("s1");
    expect(archived.title).toBe("重构侧栏");
    expect(await store.isArchived("agy", "s1")).toBe(true);
    expect(await store.isArchived("codex", "s1")).toBe(false);

    // 重新实例读取，确认落盘生效
    const reloaded = new AgentSessionsStateStore(file);
    const list = await reloaded.listArchived();
    expect(list).toHaveLength(1);
    expect(list[0]?.sessionId).toBe("s1");
    expect(await reloaded.getHiddenKeys()).toEqual(new Set([sessionStateKey("agy", "s1")]));

    // 取消归档
    expect(await reloaded.unarchive("agy", "s1")).toBe(true);
    expect(await reloaded.unarchive("agy", "s1")).toBe(false);
    expect(await reloaded.listArchived()).toEqual([]);
    expect(await reloaded.isArchived("agy", "s1")).toBe(false);

    // 归档后再删除：自动从 archived 移出并记入 deleted
    await reloaded.archive({ presetId: "claude", sessionId: "s2", title: "测试" });
    await reloaded.markDeleted("claude", "s2");
    expect(await reloaded.isArchived("claude", "s2")).toBe(false);
    expect(await reloaded.isDeleted("claude", "s2")).toBe(true);
    expect(await reloaded.listArchived()).toEqual([]);
    expect(await reloaded.getHiddenKeys()).toEqual(new Set([sessionStateKey("claude", "s2")]));
  });

  it("gracefully falls back when file is corrupted", async () => {
    const file = await makeTempFile();
    await writeFile(file, "{not-valid-json");
    const store = new AgentSessionsStateStore(file);
    expect(await store.listArchived()).toEqual([]);
    expect(await store.getHiddenKeys()).toEqual(new Set());
  });
});
