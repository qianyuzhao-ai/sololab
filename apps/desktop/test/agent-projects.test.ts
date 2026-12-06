import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AgentProjectsStore } from "../src/main/agent-projects.ts";

describe("AgentProjectsStore", () => {
  it("添加、去重、移除、置顶、手动排序并持久化本地项目目录", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-projects-"));
    const file = join(dir, "agent-projects.json");
    const store = new AgentProjectsStore(file);

    expect(await store.list()).toEqual({
      projects: [],
      pinnedProjects: [],
      manualOrder: [],
    });
    await expect(store.add("relative/path")).rejects.toThrow("绝对路径");

    const afterAdd1 = await store.add("/tmp/repo-a/");
    expect(afterAdd1.projects).toHaveLength(1);
    expect(afterAdd1.projects[0]?.path).toBe("/tmp/repo-a");
    expect(afterAdd1.projects[0]?.name).toBe("repo-a");
    expect(afterAdd1.pinnedProjects).toEqual([]);
    expect(afterAdd1.manualOrder).toEqual([]);

    // 重复添加不重复写入
    const afterDup = await store.add("/tmp/repo-a");
    expect(afterDup.projects).toHaveLength(1);

    await store.add("/tmp/repo-b");

    // 置顶和手动排序持久化
    await store.setPinned("/tmp/repo-a", true);
    await store.setManualOrder(["/tmp/repo-a/", "/tmp/repo-b"]);

    // 重新实例读取持久化文件
    const reloaded = new AgentProjectsStore(file);
    const snap = await reloaded.list();
    expect(snap.projects.map((p) => p.path)).toEqual(["/tmp/repo-b", "/tmp/repo-a"]);
    expect(snap.pinnedProjects).toEqual(["/tmp/repo-a"]);
    expect(snap.manualOrder).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);

    // 取消置顶
    const afterUnpin = await reloaded.setPinned("/tmp/repo-a", false);
    expect(afterUnpin.pinnedProjects).toEqual([]);

    // 移除后从 projects / pinnedProjects / manualOrder 同步删除，不记黑名单
    await reloaded.setPinned("/tmp/repo-a", true);
    const afterRemove = await reloaded.remove("/tmp/repo-a");
    expect(afterRemove.projects.map((p) => p.path)).toEqual(["/tmp/repo-b"]);
    expect(afterRemove.pinnedProjects).toEqual([]);
    expect(afterRemove.manualOrder).toEqual(["/tmp/repo-b"]);

    // 重新添加同一个目录可直接加回
    const afterReAdd = await reloaded.add("/tmp/repo-a");
    expect(afterReAdd.projects.map((p) => p.path)).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);
  });

  it("向后兼容旧版数组格式以及带遗留 hidden 字段的对象格式", async () => {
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
    expect(snap.pinnedProjects).toEqual([]);
    expect(snap.manualOrder).toEqual([]);

    const legacyObjFile = join(dir, "agent-projects-obj.json");
    writeFileSync(
      legacyObjFile,
      JSON.stringify({
        projects: [{ path: "/tmp/kept", name: "kept", addedAt: "2026-12-01T00:00:00.000Z" }],
        hidden: ["/tmp/old-hidden"],
        hiddenAt: { "/tmp/old-hidden": "2026-12-02T00:00:00.000Z" },
      }),
    );
    const legacyObjStore = new AgentProjectsStore(legacyObjFile);
    const objSnap = await legacyObjStore.list();
    expect(objSnap.projects.map((p) => p.path)).toEqual(["/tmp/kept"]);
    expect(objSnap.pinnedProjects).toEqual([]);
    expect(objSnap.manualOrder).toEqual([]);
  });
});
