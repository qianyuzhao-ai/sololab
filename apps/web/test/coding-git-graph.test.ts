import type { GitRepoOverview } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  buildCommitRefBadges,
  computeCommitGraph,
  formatCommitTime,
  UNCOMMITTED_COMMIT_SHA,
} from "../src/lib/coding/git-graph.ts";

/** 验证相邻两行泳道衔接：上一行所有 bottomSegments 终点都应在下一行 topSegments 有对应连线。 */
function assertGraphContinuity(rows: ReturnType<typeof computeCommitGraph>["rows"]) {
  for (let i = 0; i < rows.length - 1; i += 1) {
    const current = rows[i];
    const next = rows[i + 1];
    expect(current).toBeDefined();
    expect(next).toBeDefined();
    if (!current || !next) continue;

    const topStarts = new Set(next.topSegments.map((edge) => edge.fromCol));
    for (const edge of current.bottomSegments) {
      expect(topStarts.has(edge.toCol)).toBe(true);
    }
  }
}

describe("computeCommitGraph DAG 拓扑连线", () => {
  it("线性提交始终保持单泳道同色并平稳结束于根提交", () => {
    const { rows, maxLanes } = computeCommitGraph([
      { sha: "c3", parents: ["c2"] },
      { sha: "c2", parents: ["c1"] },
      { sha: "c1", parents: [] },
    ]);

    expect(maxLanes).toBe(1);
    expect(rows.map((r) => [r.col, r.color])).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    expect(rows[0]?.topSegments).toEqual([]);
    expect(rows[0]?.bottomSegments).toEqual([{ fromCol: 0, toCol: 0, color: 0 }]);
    expect(rows[2]?.bottomSegments).toEqual([]);
    assertGraphContinuity(rows);
  });

  it("分叉与合并提交跨行泳道连续不断裂，合并后及时回收空泳道", () => {
    const { rows, maxLanes } = computeCommitGraph([
      { sha: "m2", parents: ["m1", "f2"] },
      { sha: "f2", parents: ["f1"] },
      { sha: "m1", parents: ["base"] },
      { sha: "f1", parents: ["base"] },
      { sha: "base", parents: [] },
    ]);

    expect(maxLanes).toBe(2);
    expect(rows[0]?.isMerge).toBe(true);
    // m2 在泳道 0，把第二个父提交 f2 放到泳道 1
    expect(rows[0]?.col).toBe(0);
    expect(rows[0]?.bottomSegments).toEqual([
      { fromCol: 0, toCol: 0, color: 0 },
      { fromCol: 0, toCol: 1, color: 1 },
    ]);
    // f2 在泳道 1，泳道 0（m1）穿行而过
    expect(rows[1]?.col).toBe(1);
    // f1 在泳道 1 汇回 base（泳道 0），释放泳道 1
    expect(rows[3]?.col).toBe(1);
    expect(rows[3]?.bottomSegments).toContainEqual({ fromCol: 1, toCol: 0, color: 1 });
    // base 回到单泳道并终止
    expect(rows[4]?.col).toBe(0);
    expect(rows[4]?.laneCount).toBe(1);
    expect(rows[4]?.bottomSegments).toEqual([]);
    assertGraphContinuity(rows);
  });

  it("支持合成未提交节点与主线 HEAD 连线", () => {
    const { rows } = computeCommitGraph([
      { sha: UNCOMMITTED_COMMIT_SHA, parents: ["c2"] },
      { sha: "c3_other", parents: ["c1"] },
      { sha: "c2", parents: ["c1"] },
      { sha: "c1", parents: [] },
    ]);

    expect(rows[0]?.sha).toBe(UNCOMMITTED_COMMIT_SHA);
    expect(rows[0]?.col).toBe(0);
    expect(rows[0]?.bottomSegments).toEqual([{ fromCol: 0, toCol: 0, color: 0 }]);
    expect(rows[1]?.col).toBe(1);
    expect(rows[2]?.col).toBe(0);
    assertGraphContinuity(rows);
  });

  it("搜索过滤模式下只连接可见的父提交，不制造悬空泳道", () => {
    const { rows, maxLanes } = computeCommitGraph(
      [
        { sha: "c10", parents: ["c9_hidden"] },
        { sha: "c5", parents: ["c4_hidden"] },
      ],
      { filtered: true },
    );

    expect(maxLanes).toBe(1);
    expect(rows[0]?.bottomSegments).toEqual([]);
    expect(rows[1]?.topSegments).toEqual([]);
    expect(rows[1]?.bottomSegments).toEqual([]);
  });
});

describe("buildCommitRefBadges 分支与标签徽章", () => {
  it("同提交的本地与远端同名分支合并为 synced 徽章并把 HEAD 排在最前", () => {
    const overview: GitRepoOverview = {
      isGitRepo: true,
      unborn: false,
      detached: false,
      currentBranch: "feat/my-branch",
      headSha: "sha-head",
      headShort: "abc1234",
      localBranches: [
        {
          fullRef: "refs/heads/feat/my-branch",
          name: "feat/my-branch",
          kind: "local",
          sha: "sha-head",
          current: true,
        },
        {
          fullRef: "refs/heads/main",
          name: "main",
          kind: "local",
          sha: "sha-main",
          upstream: "origin/main",
        },
      ],
      remoteBranches: [
        {
          fullRef: "refs/remotes/origin/main",
          name: "origin/main",
          kind: "remote",
          remote: "origin",
          shortName: "main",
          sha: "sha-main",
        },
        {
          fullRef: "refs/remotes/origin/dev",
          name: "origin/dev",
          kind: "remote",
          remote: "origin",
          shortName: "dev",
          sha: "sha-dev",
        },
      ],
      tags: [
        {
          fullRef: "refs/tags/v2.1.0",
          name: "v2.1.0",
          kind: "tag",
          sha: "sha-main",
        },
      ],
      uncommittedCount: 0,
    };

    const badges = buildCommitRefBadges(overview);
    expect(badges.get("sha-head")).toEqual([
      {
        kind: "local",
        label: "feat/my-branch",
        isHead: true,
        fullRef: "refs/heads/feat/my-branch",
      },
    ]);
    expect(badges.get("sha-main")).toEqual([
      {
        kind: "synced",
        label: "origin & main",
        isHead: false,
        fullRef: "refs/heads/main",
      },
      {
        kind: "tag",
        label: "v2.1.0",
        isHead: false,
        fullRef: "refs/tags/v2.1.0",
      },
    ]);
    expect(badges.get("sha-dev")).toEqual([
      {
        kind: "remote",
        label: "origin/dev",
        isHead: false,
        fullRef: "refs/remotes/origin/dev",
      },
    ]);
  });

  it("相对时间格式化清晰可读", () => {
    const baseMs = new Date(2026, 11, 6, 16, 40, 0).getTime();
    expect(formatCommitTime(Math.floor((baseMs - 20_000) / 1000), baseMs)).toBe("刚刚");
    expect(formatCommitTime(Math.floor((baseMs - 8 * 60_000) / 1000), baseMs)).toBe("8 分钟前");
    expect(
      formatCommitTime(Math.floor(new Date(2026, 11, 6, 5, 10, 0).getTime() / 1000), baseMs),
    ).toBe("今天 05:10");
    expect(
      formatCommitTime(Math.floor(new Date(2025, 4, 3, 9, 0, 0).getTime() / 1000), baseMs),
    ).toBe("2025/05/03");
  });
});
