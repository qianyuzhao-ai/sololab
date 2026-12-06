import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AgentProjectsStore } from "../src/main/agent-projects.ts";

describe("AgentProjectsStore", () => {
  it("添加、去重、隐藏并持久化本地项目目录", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-projects-"));
    const file = join(dir, "agent-projects.json");
    const store = new AgentProjectsStore(file);

    expect(await store.list()).toEqual({ projects: [], hidden: [], hiddenAt: {} });
    await expect(store.add("relative/path")).rejects.toThrow("绝对路径");

    const afterAdd1 = await store.add("/tmp/repo-a/");
    expect(afterAdd1.projects).toHaveLength(1);
    expect(afterAdd1.projects[0]?.path).toBe("/tmp/repo-a");
    expect(afterAdd1.projects[0]?.name).toBe("repo-a");
    expect(afterAdd1.hidden).toEqual([]);

    // 重复添加不重复写入
    const afterDup = await store.add("/tmp/repo-a");
    expect(afterDup.projects).toHaveLength(1);

    await store.add("/tmp/repo-b");

    // 重新实例读取持久化文件（新添加的排在前面）
    const reloaded = new AgentProjectsStore(file);
    const snap = await reloaded.list();
    expect(snap.projects.map((p) => p.path)).toEqual(["/tmp/repo-b", "/tmp/repo-a"]);
    expect(snap.hidden).toEqual([]);

    // 移除后从 projects 删除，并记入 hidden 与 hiddenAt（避免历史会话复活）
    const afterRemove = await reloaded.remove("/tmp/repo-a");
    expect(afterRemove.projects.map((p) => p.path)).toEqual(["/tmp/repo-b"]);
    expect(afterRemove.hidden).toEqual(["/tmp/repo-a"]);
    expect(afterRemove.hiddenAt?.["/tmp/repo-a"]).toBeTruthy();

    // 即使删除不在 projects 里的自动发现目录，也会记入 hidden 与 hiddenAt
    const afterHideDiscovered = await reloaded.remove("/tmp/discovered-repo");
    expect(afterHideDiscovered.hidden).toEqual(["/tmp/repo-a", "/tmp/discovered-repo"]);
    expect(afterHideDiscovered.hiddenAt?.["/tmp/discovered-repo"]).toBeTruthy();

    // 重新添加被隐藏的项目时，自动从 hidden 和 hiddenAt 移除
    const afterReAdd = await reloaded.add("/tmp/repo-a");
    expect(afterReAdd.projects.map((p) => p.path)).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);
    expect(afterReAdd.hidden).toEqual(["/tmp/discovered-repo"]);
    expect(afterReAdd.hiddenAt?.["/tmp/repo-a"]).toBeUndefined();

    // unhide 仅解除隐藏标记，不改动 projects
    const afterUnhide = await reloaded.unhide("/tmp/discovered-repo");
    expect(afterUnhide.projects.map((p) => p.path)).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);
    expect(afterUnhide.hidden).toEqual([]);
    expect(afterUnhide.hiddenAt).toEqual({});
  });

  it("向后兼容旧版数组格式与缺少 hiddenAt 的对象格式", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-projects-legacy-"));
    const file = join(dir, "agent-projects.json");
    writeFileSync(
      file,
      JSON.stringify([
        { path: "/tmp/legacy-a/", name: "legacy-a", addedAt: "2026-12-01T00:00:00.000Z" },
      ]),
    );

    const store = new AgentProjectsStore(file);
    const snap = await store.list();
    expect(snap.projects).toHaveLength(1);
    expect(snap.projects[0]?.path).toBe("/tmp/legacy-a");
    expect(snap.hidden).toEqual([]);
    expect(snap.hiddenAt).toEqual({});

    const legacyObjFile = join(dir, "agent-projects-obj.json");
    writeFileSync(
      legacyObjFile,
      JSON.stringify({
        projects: [],
        hidden: ["/tmp/old-hidden"],
      }),
    );
    const legacyObjStore = new AgentProjectsStore(legacyObjFile);
    const objSnap = await legacyObjStore.list();
    expect(objSnap.hidden).toEqual(["/tmp/old-hidden"]);
    expect(objSnap.hiddenAt?.["/tmp/old-hidden"]).toBeTruthy();
  });
});
