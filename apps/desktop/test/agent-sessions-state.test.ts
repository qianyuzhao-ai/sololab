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

  it("supports session meta (rename/pin/lastPromptAt) and batch deleteArchivedByCwd", async () => {
    const file = await makeTempFile();
    const store = new AgentSessionsStateStore(file);

    const renamed = await store.updateMeta({
      presetId: "agy",
      sessionId: "s1",
      customTitle: "自定义会话标题",
      pinned: true,
    });
    expect(renamed.customTitle).toBe("自定义会话标题");
    expect(renamed.pinned).toBe(true);
    expect(renamed.pinnedAt).toBeTruthy();

    await store.recordPrompt("agy", "s1", "2026-12-06T10:00:00.000Z");

    const reloaded = new AgentSessionsStateStore(file);
    const metaMap = await reloaded.listMeta();
    const entry = metaMap[sessionStateKey("agy", "s1")];
    expect(entry?.customTitle).toBe("自定义会话标题");
    expect(entry?.pinned).toBe(true);
    expect(entry?.lastPromptAt).toBe("2026-12-06T10:00:00.000Z");

    // 取消置顶与清空自定义标题
    await reloaded.updateMeta({ presetId: "agy", sessionId: "s1", pinned: false, customTitle: "" });
    const afterClear = await reloaded.listMeta();
    expect(afterClear[sessionStateKey("agy", "s1")]?.customTitle).toBeUndefined();
    expect(afterClear[sessionStateKey("agy", "s1")]?.pinned).toBeUndefined();
    expect(afterClear[sessionStateKey("agy", "s1")]?.lastPromptAt).toBe("2026-12-06T10:00:00.000Z");

    // deleteArchivedByCwd 只删除匹配项目的已归档会话并清理其 meta
    await reloaded.archive({
      presetId: "agy",
      sessionId: "p1-arch-1",
      cwd: "/Users/demo/Developer/sololab/",
    });
    await reloaded.archive({
      presetId: "codex",
      sessionId: "p1-arch-2",
      cwd: "/Users/demo/Developer/sololab",
    });
    await reloaded.archive({
      presetId: "agy",
      sessionId: "p2-arch-1",
      cwd: "/Users/demo/Developer/other-repo",
    });
    await reloaded.updateMeta({
      presetId: "agy",
      sessionId: "p1-arch-1",
      customTitle: "将被项目删除清理",
    });

    const deletedCount = await reloaded.deleteArchivedByCwd(
      "/Users/demo/Developer/sololab",
      (raw) => raw.replace(/\/+$/, ""),
    );
    expect(deletedCount).toBe(2);
    expect((await reloaded.listArchived()).map((item) => item.sessionId)).toEqual(["p2-arch-1"]);
    expect(await reloaded.isDeleted("agy", "p1-arch-1")).toBe(true);
    expect(await reloaded.isDeleted("codex", "p1-arch-2")).toBe(true);
    expect((await reloaded.listMeta())[sessionStateKey("agy", "p1-arch-1")]).toBeUndefined();
  });

  it("supports listDeleted, purge and listArchivedByCwd", async () => {
    const file = await makeTempFile();
    const store = new AgentSessionsStateStore(file);

    await store.archive({
      presetId: "agy",
      sessionId: "a1",
      cwd: "/Users/demo/repo/",
    });
    await store.updateMeta({ presetId: "agy", sessionId: "a1", customTitle: "保留测试" });
    await store.markDeleted("codex", "d1");
    await store.markDeleted("pi", "d2");

    const byCwd = await store.listArchivedByCwd("/Users/demo/repo", (raw) =>
      raw.replace(/\/+$/, ""),
    );
    expect(byCwd.map((item) => item.sessionId)).toEqual(["a1"]);

    const deletedList = await store.listDeleted();
    expect(deletedList.map((item) => item.sessionId).sort()).toEqual(["d1", "d2"]);

    // purge 同时移除 archived/deleted/meta，不再写入黑名单
    expect(await store.purge("agy", "a1")).toBe(true);
    expect(await store.purge("codex", "d1")).toBe(true);
    expect(await store.purge("codex", "missing")).toBe(false);

    const reloaded = new AgentSessionsStateStore(file);
    expect(await reloaded.listArchived()).toEqual([]);
    expect((await reloaded.listMeta())[sessionStateKey("agy", "a1")]).toBeUndefined();
    expect(await reloaded.isDeleted("agy", "a1")).toBe(false);
    expect(await reloaded.isDeleted("codex", "d1")).toBe(false);
    expect((await reloaded.listDeleted()).map((item) => item.sessionId)).toEqual(["d2"]);
  });
});
