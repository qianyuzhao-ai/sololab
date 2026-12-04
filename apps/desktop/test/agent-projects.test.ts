import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AgentProjectsStore } from "../src/main/agent-projects.ts";

describe("AgentProjectsStore", () => {
  it("添加、去重、持久化并移除本地项目目录", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-projects-"));
    const file = join(dir, "agent-projects.json");
    const store = new AgentProjectsStore(file);

    expect(await store.list()).toEqual([]);
    await expect(store.add("relative/path")).rejects.toThrow("绝对路径");

    const afterAdd1 = await store.add("/tmp/repo-a/");
    expect(afterAdd1).toHaveLength(1);
    expect(afterAdd1[0]?.path).toBe("/tmp/repo-a");
    expect(afterAdd1[0]?.name).toBe("repo-a");

    // 重复添加不重复写入
    const afterDup = await store.add("/tmp/repo-a");
    expect(afterDup).toHaveLength(1);

    await store.add("/tmp/repo-b");

    // 重新实例读取持久化文件
    const reloaded = new AgentProjectsStore(file);
    expect((await reloaded.list()).map((p) => p.path)).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);

    const afterRemove = await reloaded.remove("/tmp/repo-a");
    expect(afterRemove.map((p) => p.path)).toEqual(["/tmp/repo-b"]);
  });
});
