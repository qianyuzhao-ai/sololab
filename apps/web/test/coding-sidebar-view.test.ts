import type {
  AgentProject,
  AgentProjectGitMeta,
  AgentSessionInfo,
  AgentSessionMeta,
  ArchivedAgentSession,
} from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  buildSidebarViewModel,
  countProjectSessions,
  DEFAULT_SIDEBAR_VIEW_PREFS,
  formatRelativeTime,
  hasActiveSidebarFilters,
  readSidebarViewPrefs,
  reorderList,
  type SidebarViewPrefs,
  writeSidebarViewPrefs,
} from "../src/lib/coding/sidebar-view.ts";

const SCRATCH = "/Users/demo/Library/Application Support/SoloLab/agent-scratch";
const NOW = Date.parse("2026-12-06T12:00:00Z");

function project(path: string, addedAt = "2026-12-01T00:00:00Z"): AgentProject {
  return {
    path,
    name: path.split("/").filter(Boolean).at(-1) ?? path,
    addedAt,
  };
}

function session(
  id: string,
  cwd: string,
  updatedAt: string,
  presetId: AgentSessionInfo["presetId"] = "agy",
): AgentSessionInfo {
  return { sessionId: id, cwd, updatedAt, title: `title-${id}`, presetId };
}

function makePrefs(patch: Partial<SidebarViewPrefs> = {}): SidebarViewPrefs {
  return {
    ...DEFAULT_SIDEBAR_VIEW_PREFS,
    filters: { ...DEFAULT_SIDEBAR_VIEW_PREFS.filters, ...patch.filters },
    subtitle: { ...DEFAULT_SIDEBAR_VIEW_PREFS.subtitle, ...patch.subtitle },
    decorations: { ...DEFAULT_SIDEBAR_VIEW_PREFS.decorations, ...patch.decorations },
    ...patch,
  };
}

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe("sidebar-view", () => {
  it("formatRelativeTime 输出紧凑相对时间", () => {
    expect(formatRelativeTime(null, NOW)).toBe("");
    expect(formatRelativeTime("2026-12-06T11:59:40Z", NOW)).toBe("刚刚");
    expect(formatRelativeTime("2026-12-06T11:45:00Z", NOW)).toBe("15m");
    expect(formatRelativeTime("2026-12-06T09:00:00Z", NOW)).toBe("3h");
    expect(formatRelativeTime("2026-12-04T12:00:00Z", NOW)).toBe("2d");
    expect(formatRelativeTime("2026-10-01T12:00:00Z", NOW)).toBe("2mo");
  });

  it("readSidebarViewPrefs / writeSidebarViewPrefs 持久化并在脏数据时回退默认值", () => {
    const storage = createMemoryStorage();
    expect(readSidebarViewPrefs(storage)).toEqual(DEFAULT_SIDEBAR_VIEW_PREFS);

    const custom = makePrefs({
      groupBy: "agent",
      sortBy: "manual",
      archivedOnly: true,
      autoPin: true,
      manualSessionOrder: ["s2", "s1"],
    });
    writeSidebarViewPrefs(custom, storage);
    expect(readSidebarViewPrefs(storage)).toEqual(custom);
    expect(hasActiveSidebarFilters(custom)).toBe(true);

    storage.setItem("sololab.coding.sidebarView", "{corrupt");
    expect(readSidebarViewPrefs(storage)).toEqual(DEFAULT_SIDEBAR_VIEW_PREFS);
  });

  it("支持按 Project、Repo、Agent、Status、None 5 种视图分组", () => {
    const projA = "/Users/demo/Developer/sololab";
    const projAWorktree = "/Users/demo/Developer/sololab-wt";
    const projB = "/Users/demo/Developer/notes-app";
    const activeSessions = [
      session("s1", projA, "2026-12-06T10:00:00Z", "agy"),
      session("s2", projAWorktree, "2026-12-06T11:00:00Z", "codex"),
      session("s3", projB, "2026-12-05T09:00:00Z", "claude"),
      session("s4", SCRATCH, "2026-12-06T08:00:00Z", "agy"),
    ];
    const gitMeta: Record<string, AgentProjectGitMeta> = {
      [projA]: {
        path: projA,
        repoRoot: projA,
        repoName: "sololab",
        branch: "main",
        isWorktree: false,
      },
      [projAWorktree]: {
        path: projAWorktree,
        repoRoot: projA,
        repoName: "sololab",
        branch: "feat/sidebar",
        isWorktree: true,
      },
      [projB]: {
        path: projB,
        repoRoot: projB,
        repoName: "notes-app",
        branch: "main",
        isWorktree: false,
      },
    };

    // 1. Project 分组：无项目对话位于底部
    const byProject = buildSidebarViewModel({
      prefs: makePrefs({ groupBy: "project" }),
      savedProjects: [project(projA), project(projB)],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions,
      archivedSessions: [],
      sessionMeta: {},
      projectGitMeta: gitMeta,
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(byProject.headerTitle).toBe("项目");
    expect(byProject.groups.map((g) => g.label)).toEqual([
      "sololab-wt",
      "sololab",
      "notes-app",
      "无项目对话",
    ]);

    // 2. Repo 分组：worktree 自动合并进主仓库
    const byRepo = buildSidebarViewModel({
      prefs: makePrefs({ groupBy: "repo" }),
      savedProjects: [project(projA), project(projAWorktree), project(projB)],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions,
      archivedSessions: [],
      sessionMeta: {},
      projectGitMeta: gitMeta,
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(byRepo.groups.map((g) => g.label)).toEqual(["sololab", "notes-app", "无项目对话"]);
    expect(byRepo.groups[0]?.sessions.map((s) => s.info.sessionId)).toEqual(["s2", "s1"]);

    // 3. Agent 分组
    const byAgent = buildSidebarViewModel({
      prefs: makePrefs({ groupBy: "agent" }),
      savedProjects: [],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions,
      archivedSessions: [],
      sessionMeta: {},
      agentLabels: { agy: "Antigravity", codex: "Codex", claude: "Claude Code" },
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(byAgent.groups.map((g) => g.label)).toEqual(["Codex", "Antigravity", "Claude Code"]);

    // 4. Status 分组
    const byStatus = buildSidebarViewModel({
      prefs: makePrefs({ groupBy: "status" }),
      savedProjects: [],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions,
      archivedSessions: [],
      sessionMeta: { "claude:s3": { presetId: "claude", sessionId: "s3", pinned: true } },
      sessionStates: { s2: { isRunning: true } },
      pendingApprovalSessionIds: new Set(["s1"]),
      unreadSessionIds: new Set(["s4"]),
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(byStatus.groups.map((g) => g.statusKey)).toEqual([
      "approval",
      "running",
      "unread",
      "pinned",
    ]);

    // 5. None 扁平时间流
    const flat = buildSidebarViewModel({
      prefs: makePrefs({ groupBy: "none" }),
      savedProjects: [],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions,
      archivedSessions: [],
      sessionMeta: {},
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(flat.groups).toHaveLength(1);
    expect(flat.groups[0]?.kind).toBe("flat");
    expect(flat.groups[0]?.sessions.map((s) => s.info.sessionId)).toEqual(["s2", "s1", "s4", "s3"]);
  });

  it("支持 Pin、Auto Pin、Last Prompt 排序以及 Manual Order", () => {
    const projA = "/Users/demo/Developer/a";
    const projB = "/Users/demo/Developer/b";
    const sessions = [
      session("s1", projA, "2026-12-06T09:00:00Z"),
      session("s2", projA, "2026-12-06T10:00:00Z"),
      session("s3", projB, "2026-12-06T11:00:00Z"),
    ];
    const sessionMeta: Record<string, AgentSessionMeta> = {
      "agy:s1": {
        presetId: "agy",
        sessionId: "s1",
        pinned: true,
        pinnedAt: "2026-12-06T11:50:00Z",
        lastPromptAt: "2026-12-06T11:40:00Z",
      },
    };

    // 手动置顶项目 projA > 普通项目 projB；项目内手动置顶 s1 > s2
    const pinnedView = buildSidebarViewModel({
      prefs: makePrefs({ sortBy: "lastPrompt" }),
      savedProjects: [project(projA), project(projB)],
      pinnedProjects: [projA],
      manualProjectOrder: [],
      activeSessions: sessions,
      archivedSessions: [],
      sessionMeta,
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(pinnedView.groups.map((g) => g.projectPath)).toEqual([projA, projB]);
    expect(pinnedView.groups[0]?.sessions.map((s) => s.info.sessionId)).toEqual(["s1", "s2"]);

    // Auto Pin 把含未读会话的 projB 临时顶上来，同时 s2 正常低于带未读/置顶会话
    const autoPinnedView = buildSidebarViewModel({
      prefs: makePrefs({ autoPin: true }),
      savedProjects: [project(projA), project(projB)],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions: sessions,
      archivedSessions: [],
      sessionMeta: {},
      unreadSessionIds: new Set(["s2"]),
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(autoPinnedView.groups.map((g) => g.projectPath)).toEqual([projA, projB]);
    expect(autoPinnedView.groups[0]?.sessions.map((s) => s.info.sessionId)).toEqual(["s2", "s1"]);

    // Manual Order 遵循手动项目与会话顺序
    const manualView = buildSidebarViewModel({
      prefs: makePrefs({
        sortBy: "manual",
        manualSessionOrder: ["s2", "s1"],
      }),
      savedProjects: [project(projA), project(projB)],
      pinnedProjects: [],
      manualProjectOrder: [projB, projA],
      activeSessions: sessions,
      archivedSessions: [],
      sessionMeta: {},
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(manualView.groups.map((g) => g.projectPath)).toEqual([projB, projA]);
    expect(manualView.groups[1]?.sessions.map((s) => s.info.sessionId)).toEqual(["s2", "s1"]);
  });

  it("支持 Archived Only 原地切换、Filters 筛选及项目删除精确计数", () => {
    const projA = "/Users/demo/Developer/a";
    const projEmpty = "/Users/demo/Developer/empty";
    const active = [
      session("a1", projA, "2026-12-06T11:00:00Z", "agy"),
      session("a2", projA, "2026-11-01T11:00:00Z", "codex"),
    ];
    const archived: ArchivedAgentSession[] = [
      {
        sessionId: "arch1",
        presetId: "agy",
        archivedAt: "2026-12-05T10:00:00Z",
        cwd: projA,
        title: "已归档对话",
      },
    ];

    expect(countProjectSessions(projA, active, archived)).toMatchObject({
      activeCount: 2,
      archivedCount: 1,
    });

    const archivedView = buildSidebarViewModel({
      prefs: makePrefs({ archivedOnly: true }),
      savedProjects: [project(projA), project(projEmpty)],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions: active,
      archivedSessions: archived,
      sessionMeta: {},
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    // 开启 Archived Only 时只显示有已归档会话的项目
    expect(archivedView.groups.map((g) => g.projectPath)).toEqual([projA]);
    expect(archivedView.groups[0]?.sessions[0]?.archived).toBe(true);

    // Filters: 近 7 天 + codex 会过滤掉老旧或非 codex 会话
    const filtered = buildSidebarViewModel({
      prefs: makePrefs({
        filters: { lastActivity: "7d", agent: "agy", showPlugins: true },
      }),
      savedProjects: [project(projA), project(projEmpty)],
      pinnedProjects: [],
      manualProjectOrder: [],
      activeSessions: active,
      archivedSessions: archived,
      sessionMeta: {},
      scratchCwd: SCRATCH,
      nowMs: NOW,
    });
    expect(filtered.groups.map((g) => g.projectPath)).toEqual([projA]);
    expect(filtered.groups[0]?.sessions.map((s) => s.info.sessionId)).toEqual(["a1"]);
  });

  it("reorderList 正确移动元素位置", () => {
    expect(reorderList(["a", "b", "c"], "c", "a", "before")).toEqual(["c", "a", "b"]);
    expect(reorderList(["a", "b", "c"], "a", "b", "after")).toEqual(["b", "a", "c"]);
    expect(reorderList(["a", "b"], "a", "a", "before")).toEqual(["a", "b"]);
  });
});
