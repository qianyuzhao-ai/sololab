import type { GitBranchesInfo } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  branchDisplayLabel,
  filterGitBranches,
  quickCreateBranchName,
  validateNewBranchName,
} from "../src/lib/coding/git-branch.ts";

const SAMPLE_INFO: GitBranchesInfo = {
  isGitRepo: true,
  current: "dev",
  detached: false,
  unborn: false,
  branches: [
    { name: "dev", current: true, upstream: "origin/dev" },
    { name: "main", current: false, upstream: "origin/main" },
    { name: "feat/Branch-Picker", current: false },
  ],
  remoteBranches: [
    { ref: "origin/feat/remote-alpha", name: "feat/remote-alpha" },
    { ref: "upstream/fix-bug", name: "fix-bug" },
  ],
};

describe("coding git-branch 纯函数", () => {
  it("计算分支按钮显示文案（正常分支与游离 HEAD）", () => {
    expect(branchDisplayLabel(SAMPLE_INFO)).toBe("dev");
    expect(
      branchDisplayLabel({
        ...SAMPLE_INFO,
        current: null,
        detached: true,
        detachedCommit: "a1b2c3d",
      }),
    ).toBe("a1b2c3d");
    expect(
      branchDisplayLabel({
        ...SAMPLE_INFO,
        current: null,
        detached: true,
      }),
    ).toBe("HEAD");
  });

  it("校验新建分支名（合法、非法字符、保留名、重名）", () => {
    const existing = ["main", "dev"];
    expect(validateNewBranchName("feat/branch-picker", existing)).toBeUndefined();
    expect(validateNewBranchName("  v2.1.0  ", existing)).toBeUndefined();

    expect(validateNewBranchName("", existing)).toContain("请输入");
    expect(validateNewBranchName("   ", existing)).toContain("请输入");
    expect(validateNewBranchName("--help", existing)).toContain("「-」");
    expect(validateNewBranchName("HEAD", existing)).toContain("保留名称");
    expect(validateNewBranchName("@", existing)).toContain("保留名称");
    expect(validateNewBranchName("/feat", existing)).toContain("「/」");
    expect(validateNewBranchName("feat/", existing)).toContain("「/」");
    expect(validateNewBranchName(".feat", existing)).toContain("「.」");
    expect(validateNewBranchName("feat.", existing)).toContain("「.」");
    expect(validateNewBranchName("feat//a", existing)).toContain("连续的「/」");
    expect(validateNewBranchName("feat..a", existing)).toContain("「..」");
    expect(validateNewBranchName("feat@{1}", existing)).toContain("「@{」");
    expect(validateNewBranchName("feat a", existing)).toContain("空格");
    expect(validateNewBranchName("feat:a", existing)).toContain("特殊字符");
    expect(validateNewBranchName("a/.hidden", existing)).toContain("路径分段");
    expect(validateNewBranchName("a/sub.lock", existing)).toContain("路径分段");
    expect(validateNewBranchName("a".repeat(256), existing)).toContain("过长");
    expect(validateNewBranchName("main", existing)).toContain("已存在");
  });

  it("按搜索词过滤本地与远端分支（忽略大小写）", () => {
    expect(filterGitBranches(SAMPLE_INFO, "")).toEqual({
      branches: SAMPLE_INFO.branches,
      remoteBranches: SAMPLE_INFO.remoteBranches,
    });

    const filtered = filterGitBranches(SAMPLE_INFO, "ALPHA");
    expect(filtered.branches).toEqual([]);
    expect(filtered.remoteBranches).toEqual([
      { ref: "origin/feat/remote-alpha", name: "feat/remote-alpha" },
    ]);

    const localMatch = filterGitBranches(SAMPLE_INFO, "picker");
    expect(localMatch.branches.map((b) => b.name)).toEqual(["feat/Branch-Picker"]);
    expect(localMatch.remoteBranches).toEqual([]);
  });

  it("仅在搜索词合法且不与已有本地分支重名时提供快速新建名称", () => {
    expect(quickCreateBranchName("  feat/new-ui  ", SAMPLE_INFO)).toBe("feat/new-ui");
    expect(quickCreateBranchName("", SAMPLE_INFO)).toBeUndefined();
    expect(quickCreateBranchName("main", SAMPLE_INFO)).toBeUndefined();
    expect(quickCreateBranchName("bad branch", SAMPLE_INFO)).toBeUndefined();
    expect(quickCreateBranchName("--bad", SAMPLE_INFO)).toBeUndefined();
  });
});
