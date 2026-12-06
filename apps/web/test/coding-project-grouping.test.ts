import type { AgentProject, SessionInfo } from "@sololab/desktop/api";
import { describe, expect, it, vi } from "vitest";
import {
  canonicalProjectPath,
  fetchAllAgentSessions,
  groupProjectsAndSessions,
  isDiscoverableProjectCwd,
  isNoiseProjectPath,
  projectDisplayName,
} from "../src/lib/coding/project-grouping.ts";

const SCRATCH = "/Users/demo/Library/Application Support/SoloLab/agent-scratch";

function session(id: string, cwd: string, updatedAt: string, title?: string): SessionInfo {
  return { sessionId: id, cwd, updatedAt, title: title ?? null };
}

function project(path: string): AgentProject {
  return { path, name: projectDisplayName(path), addedAt: "2026-12-01T00:00:00Z" };
}

describe("project-grouping", () => {
  it("严格按归一化 cwd 分组，不受服务端忽略 cwd 返回全量会话的影响", () => {
    const result = groupProjectsAndSessions({
      savedProjects: [project("/Users/demo/Developer/sololab")],
      hiddenProjects: [],
      scratchCwd: SCRATCH,
      listedSessions: [
        session("s1", "/Users/demo/Developer/sololab", "2026-12-04T05:00:00Z", "旧对话"),
        session("s2", "/Users/demo/Developer/demo-site", "2026-12-04T06:00:00Z", "官网"),
        session("s3", "/Users/demo/Developer/sololab/", "2026-12-04T07:00:00Z", "新对话"),
      ],
      createdSessions: [],
    });

    expect(result.projects).toEqual([
      "/Users/demo/Developer/sololab",
      "/Users/demo/Developer/demo-site",
    ]);
    // sololab 只含 s3、s1 且按 updatedAt 倒序，绝不混入 demo-site 的 s2
    expect(
      result.sessionsByProject["/Users/demo/Developer/sololab"]?.map((s) => s.sessionId),
    ).toEqual(["s3", "s1"]);
    expect(
      result.sessionsByProject["/Users/demo/Developer/demo-site"]?.map((s) => s.sessionId),
    ).toEqual(["s2"]);
    expect(result.recentSessions).toEqual([]);
  });

  it("无项目聊天（scratchCwd 及旧家目录）归入最近分区，绝不变成项目", () => {
    const result = groupProjectsAndSessions({
      savedProjects: [],
      hiddenProjects: [],
      scratchCwd: SCRATCH,
      listedSessions: [
        session("p1", SCRATCH, "2026-12-04T08:00:00Z", "专属无项目聊天"),
        session("p2", "/Users/demo", "2026-12-04T07:00:00Z", "旧版家目录聊天"),
        session("repo1", "/Users/demo/Developer/sololab", "2026-12-04T06:00:00Z"),
      ],
      createdSessions: [],
    });

    expect(result.projects).toEqual(["/Users/demo/Developer/sololab"]);
    expect(result.recentSessions.map((s) => s.sessionId)).toEqual(["p1", "p2"]);
  });

  it("被用户移除（hidden）的项目既不出现在项目列表，也绝不倒灌进最近分区", () => {
    const result = groupProjectsAndSessions({
      savedProjects: [project("/Users/demo/Developer/sololab")],
      hiddenProjects: ["/Users/demo/Developer/demo-site"],
      hiddenAt: { "/Users/demo/Developer/demo-site": "2026-12-04T10:00:00Z" },
      scratchCwd: SCRATCH,
      listedSessions: [
        session("s1", "/Users/demo/Developer/sololab", "2026-12-04T05:00:00Z"),
        session("hidden-s", "/Users/demo/Developer/demo-site", "2026-12-04T09:00:00Z"),
        session("scratch-s", SCRATCH, "2026-12-04T04:00:00Z"),
      ],
      createdSessions: [],
    });

    expect(result.projects).toEqual(["/Users/demo/Developer/sololab"]);
    expect(result.recentSessions.map((s) => s.sessionId)).toEqual(["scratch-s"]);
  });

  it("被移除的项目在移除后新建聊天（本轮新建或晚于 hiddenAt）时自动恢复显示", () => {
    // 场景 1：外部或刷新后出现比 hiddenAt 更新的会话
    const revivedByTimestamp = groupProjectsAndSessions({
      savedProjects: [project("/Users/demo/Developer/sololab")],
      hiddenProjects: ["/Users/demo/Developer/demo-site"],
      hiddenAt: { "/Users/demo/Developer/demo-site": "2026-12-04T10:00:00Z" },
      scratchCwd: SCRATCH,
      listedSessions: [
        session("s1", "/Users/demo/Developer/sololab", "2026-12-04T05:00:00Z"),
        session("old-s", "/Users/demo/Developer/demo-site", "2026-12-04T09:00:00Z"),
        session("new-s", "/Users/demo/Developer/demo-site", "2026-12-04T10:05:00Z"),
      ],
      createdSessions: [],
    });

    expect(revivedByTimestamp.projects).toEqual([
      "/Users/demo/Developer/sololab",
      "/Users/demo/Developer/demo-site",
    ]);
    expect(
      revivedByTimestamp.sessionsByProject["/Users/demo/Developer/demo-site"]?.map(
        (s) => s.sessionId,
      ),
    ).toEqual(["new-s", "old-s"]);

    // 场景 2：即使没有 hiddenAt，本轮刚在该项目新建的会话也会立刻恢复显示目录
    const revivedByCreated = groupProjectsAndSessions({
      savedProjects: [],
      hiddenProjects: ["/Users/demo/Developer/demo-site"],
      scratchCwd: SCRATCH,
      listedSessions: [session("old-s", "/Users/demo/Developer/demo-site", "2026-12-04T09:00:00Z")],
      createdSessions: [
        session("created-s", "/Users/demo/Developer/demo-site", "2026-12-04T11:00:00Z"),
      ],
    });

    expect(revivedByCreated.projects).toEqual(["/Users/demo/Developer/demo-site"]);
    expect(
      revivedByCreated.sessionsByProject["/Users/demo/Developer/demo-site"]?.map(
        (s) => s.sessionId,
      ),
    ).toEqual(["created-s", "old-s"]);
  });

  it("自动发现过滤系统临时目录与 worktrees，但不阻拦用户手动添加的目录", () => {
    expect(isNoiseProjectPath("/var/folders/wj/abc/T/sololab-verifier-e2e-123")).toBe(true);
    expect(
      isNoiseProjectPath("/Users/demo/.gemini/antigravity/worktrees/demo-site/open_flow"),
    ).toBe(true);
    expect(isNoiseProjectPath("/tmp/test-dir")).toBe(true);
    expect(isNoiseProjectPath("/Users/demo")).toBe(true);
    expect(isDiscoverableProjectCwd(SCRATCH, SCRATCH)).toBe(false);
    expect(isDiscoverableProjectCwd("/Users/demo/Developer/sololab", SCRATCH)).toBe(true);

    const result = groupProjectsAndSessions({
      savedProjects: [project("/tmp/manual-sandbox")],
      hiddenProjects: [],
      scratchCwd: SCRATCH,
      listedSessions: [
        session(
          "tmp-noise",
          "/var/folders/wj/abc/T/sololab-verifier-e2e-1",
          "2026-12-04T09:00:00Z",
        ),
        session(
          "wt-noise",
          "/Users/demo/.gemini/antigravity/worktrees/demo-site/branch",
          "2026-12-04T08:00:00Z",
        ),
        session("manual", "/tmp/manual-sandbox", "2026-12-04T07:00:00Z"),
      ],
      createdSessions: [],
    });

    expect(result.projects).toEqual(["/tmp/manual-sandbox"]);
    expect(result.sessionsByProject["/tmp/manual-sandbox"]?.map((s) => s.sessionId)).toEqual([
      "manual",
    ]);
    // 临时目录和 worktrees 的对话也不会污染最近分区
    expect(result.recentSessions).toEqual([]);
  });

  it("正确解码并归并带 URL 百分号编码的路径", () => {
    expect(projectDisplayName("/Users/demo/Projects/%E6%A1%88%E4%BE%8B")).toBe("案例");
    expect(canonicalProjectPath("/Users/demo/Projects/%E6%A1%88%E4%BE%8B/")).toBe(
      "/Users/demo/Projects/案例",
    );

    const result = groupProjectsAndSessions({
      savedProjects: [project("/Users/demo/Projects/案例")],
      hiddenProjects: [],
      scratchCwd: SCRATCH,
      listedSessions: [
        session("cn1", "/Users/demo/Projects/%E6%A1%88%E4%BE%8B", "2026-12-04T05:00:00Z"),
      ],
      createdSessions: [],
    });

    expect(result.projects).toEqual(["/Users/demo/Projects/案例"]);
    expect(result.sessionsByProject["/Users/demo/Projects/案例"]?.map((s) => s.sessionId)).toEqual([
      "cn1",
    ]);
    // 保留原始 cwd 以便发回给 session/load
    expect(result.sessionsByProject["/Users/demo/Projects/案例"]?.[0]?.cwd).toBe(
      "/Users/demo/Projects/%E6%A1%88%E4%BE%8B",
    );
  });

  it("fetchAllAgentSessions 消费 nextCursor 分页并防止游标死循环", async () => {
    const listSessions = vi
      .fn()
      .mockResolvedValueOnce({
        sessions: [session("a", "/Users/demo/Developer/sololab", "2026-12-04T02:00:00Z")],
        nextCursor: "c2",
      })
      .mockResolvedValueOnce({
        sessions: [
          session("a", "/Users/demo/Developer/sololab", "2026-12-04T02:00:00Z"),
          session("b", "/Users/demo/Developer/sololab", "2026-12-04T03:00:00Z"),
        ],
        nextCursor: "c2", // 重复游标应立即停止
      });

    const items = await fetchAllAgentSessions({ listSessions });
    expect(listSessions).toHaveBeenCalledTimes(2);
    expect(items.map((s) => s.sessionId)).toEqual(["a", "b"]);
  });
});
