import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  gitCreateBranch,
  gitListBranches,
  gitSwitchBranch,
  validateGitBranchName,
} from "../src/main/git-branches.ts";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  tempDirs.push(dir);
  return dir;
}

function runGitSync(cwd: string, args: string[], env?: Record<string, string>): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: env ? { ...process.env, ...env } : process.env,
  }).trim();
}

function initRepo(initialBranch = "main"): string {
  const dir = makeTempDir("sololab-git-branches-");
  runGitSync(dir, ["init", "-q", "-b", initialBranch]);
  runGitSync(dir, ["config", "user.email", "test@sololab.local"]);
  runGitSync(dir, ["config", "user.name", "SoloLab Test"]);
  return dir;
}

function commitFile(
  dir: string,
  fileName: string,
  content: string,
  message: string,
  commitDate?: string,
): string {
  writeFileSync(join(dir, fileName), content);
  runGitSync(dir, ["add", fileName]);
  runGitSync(
    dir,
    ["commit", "-q", "-m", message],
    commitDate
      ? {
          GIT_AUTHOR_DATE: commitDate,
          GIT_COMMITTER_DATE: commitDate,
        }
      : undefined,
  );
  return runGitSync(dir, ["rev-parse", "HEAD"]);
}

describe("git-branches 分支列表、切换与新建", () => {
  it("非 Git 目录返回 isGitRepo: false，写操作抛中文提示", async () => {
    const dir = makeTempDir("sololab-nongit-");
    const info = await gitListBranches(dir);
    expect(info).toEqual({
      isGitRepo: false,
      current: null,
      detached: false,
      unborn: false,
      branches: [],
      remoteBranches: [],
    });

    await expect(gitSwitchBranch(dir, { name: "main" })).rejects.toThrow("不是 Git 仓库");
    await expect(gitCreateBranch(dir, { name: "feat/a" })).rejects.toThrow("不是 Git 仓库");
    await expect(gitListBranches("relative/path")).rejects.toThrow("绝对路径");
  });

  it("支持刚 git init 尚未提交的仓库（unborn HEAD）", async () => {
    const repo = initRepo("main");
    const initial = await gitListBranches(repo);
    expect(initial.isGitRepo).toBe(true);
    expect(initial.unborn).toBe(true);
    expect(initial.detached).toBe(false);
    expect(initial.current).toBe("main");
    expect(initial.branches).toEqual([{ name: "main", current: true }]);

    // 点当前 unborn 分支不会报错
    await expect(gitSwitchBranch(repo, { name: "main" })).resolves.toEqual({ branch: "main" });

    // 新建分支可重命名初始未提交分支
    const created = await gitCreateBranch(repo, { name: "feat/init" });
    expect(created).toEqual({ branch: "feat/init" });

    const after = await gitListBranches(repo);
    expect(after.current).toBe("feat/init");
    expect(after.unborn).toBe(true);
    expect(after.branches).toEqual([{ name: "feat/init", current: true }]);
  });

  it("多分支按当前分支置顶且其余按提交时间倒序，并安全处理工作区冲突", async () => {
    const repo = initRepo("main");
    commitFile(repo, "app.txt", "base\n", "init", "2026-01-01T00:00:00Z");

    runGitSync(repo, ["checkout", "-q", "-b", "feat/old"]);
    commitFile(repo, "old.txt", "old\n", "old branch", "2026-01-02T00:00:00Z");

    runGitSync(repo, ["checkout", "-q", "main"]);
    runGitSync(repo, ["checkout", "-q", "-b", "feat/new"]);
    commitFile(repo, "app.txt", "from-new\n", "new branch", "2026-01-03T00:00:00Z");

    // 切回 main 作为当前分支
    runGitSync(repo, ["checkout", "-q", "main"]);
    const info = await gitListBranches(repo);
    expect(info.isGitRepo).toBe(true);
    expect(info.current).toBe("main");
    expect(info.branches.map((b) => b.name)).toEqual(["main", "feat/new", "feat/old"]);
    expect(info.branches[0]?.current).toBe(true);

    // 不冲突的未跟踪文件在切分支时保留
    writeFileSync(join(repo, "scratch.txt"), "keep me");
    const switched = await gitSwitchBranch(repo, { name: "feat/old" });
    expect(switched).toEqual({ branch: "feat/old" });
    expect(readFileSync(join(repo, "scratch.txt"), "utf8")).toBe("keep me");

    // 修改 app.txt 制造与 feat/new 的冲突，切换应被阻止且不丢失修改
    writeFileSync(join(repo, "app.txt"), "dirty local edit\n");
    await expect(gitSwitchBranch(repo, { name: "feat/new" })).rejects.toThrow("未提交的改动");
    expect(readFileSync(join(repo, "app.txt"), "utf8")).toBe("dirty local edit\n");
  });

  it("支持游离 HEAD 展示、切回已有分支及基于游离 HEAD 新建分支", async () => {
    const repo = initRepo("main");
    const firstSha = commitFile(repo, "a.txt", "1\n", "first", "2026-01-01T00:00:00Z");
    commitFile(repo, "a.txt", "2\n", "second", "2026-01-02T00:00:00Z");

    runGitSync(repo, ["checkout", "-q", "--detach", firstSha]);
    const detachedInfo = await gitListBranches(repo);
    expect(detachedInfo.detached).toBe(true);
    expect(detachedInfo.current).toBeNull();
    expect(detachedInfo.detachedCommit).toBeTruthy();
    expect(firstSha.startsWith(detachedInfo.detachedCommit ?? "")).toBe(true);

    // 基于游离 HEAD 新建分支
    const created = await gitCreateBranch(repo, { name: "fix/from-detached" });
    expect(created).toEqual({ branch: "fix/from-detached" });
    expect(runGitSync(repo, ["rev-parse", "HEAD"])).toBe(firstSha);

    // 切回已有本地分支
    await expect(gitSwitchBranch(repo, { name: "main" })).resolves.toEqual({ branch: "main" });
  });

  it("支持指定起始分支新建分支，并拒绝重复或非法分支名", async () => {
    const repo = initRepo("main");
    const mainSha = commitFile(repo, "a.txt", "main\n", "main", "2026-01-01T00:00:00Z");
    runGitSync(repo, ["checkout", "-q", "-b", "dev"]);
    const devSha = commitFile(repo, "b.txt", "dev\n", "dev", "2026-01-02T00:00:00Z");

    const created = await gitCreateBranch(repo, {
      name: "feat/from-main",
      startPoint: "main",
    });
    expect(created).toEqual({ branch: "feat/from-main" });
    expect(runGitSync(repo, ["rev-parse", "HEAD"])).toBe(mainSha);
    expect(runGitSync(repo, ["rev-parse", "dev"])).toBe(devSha);

    await expect(gitCreateBranch(repo, { name: "dev" })).rejects.toThrow("已存在");

    for (const invalid of [
      "",
      "   ",
      "--force",
      "-b",
      "HEAD",
      "@",
      "feat bad",
      "feat..x",
      ".hidden",
      "a/.b",
      "a.lock",
      "a//b",
      "a/",
      "feat@{1}",
    ]) {
      expect(() => validateGitBranchName(invalid)).toThrow();
      await expect(gitCreateBranch(repo, { name: invalid })).rejects.toThrow();
    }
  });

  it("列出尚未检出的远端分支并支持一键建本地跟踪分支切换", async () => {
    const bare = makeTempDir("sololab-bare-");
    runGitSync(bare, ["init", "--bare", "-q"]);

    const seed = initRepo("main");
    commitFile(seed, "README.md", "# Seed\n", "init", "2026-01-01T00:00:00Z");
    runGitSync(seed, ["remote", "add", "origin", bare]);
    runGitSync(seed, ["push", "-q", "-u", "origin", "main"]);
    runGitSync(seed, ["checkout", "-q", "-b", "feat/remote-only"]);
    commitFile(seed, "remote.txt", "remote\n", "remote branch", "2026-01-02T00:00:00Z");
    runGitSync(seed, ["push", "-q", "-u", "origin", "feat/remote-only"]);
    // 配置 origin/HEAD 以确保不会被列成可选远端分支
    runGitSync(bare, ["symbolic-ref", "HEAD", "refs/heads/main"]);

    const clone = makeTempDir("sololab-clone-");
    runGitSync(clone, ["clone", "-q", bare, "."]);
    runGitSync(clone, ["config", "user.email", "test@sololab.local"]);
    runGitSync(clone, ["config", "user.name", "SoloLab Test"]);

    const info = await gitListBranches(clone);
    expect(info.current).toBe("main");
    expect(info.branches.map((b) => b.name)).toEqual(["main"]);
    expect(info.remoteBranches.map((r) => r.ref)).toEqual(["origin/feat/remote-only"]);
    expect(info.remoteBranches[0]?.name).toBe("feat/remote-only");

    const switched = await gitSwitchBranch(clone, {
      kind: "remote",
      ref: "origin/feat/remote-only",
    });
    expect(switched).toEqual({ branch: "feat/remote-only" });

    const after = await gitListBranches(clone);
    expect(after.current).toBe("feat/remote-only");
    expect(after.remoteBranches).toEqual([]);
    const tracked = after.branches.find((b) => b.name === "feat/remote-only");
    expect(tracked?.upstream).toBe("origin/feat/remote-only");
  });

  it("标出已在其他 worktree 检出的分支并阻止重复切换", async () => {
    const repo = initRepo("main");
    commitFile(repo, "README.md", "# Repo\n", "init", "2026-01-01T00:00:00Z");
    runGitSync(repo, ["branch", "feat/wt"]);

    const wtParent = makeTempDir("sololab-wt-");
    const wtDir = join(wtParent, "wt-feat");
    runGitSync(repo, ["worktree", "add", "-q", wtDir, "feat/wt"]);

    const info = await gitListBranches(repo);
    const wtBranch = info.branches.find((b) => b.name === "feat/wt");
    expect(wtBranch?.checkedOutElsewhere).toBe(true);

    await expect(gitSwitchBranch(repo, { name: "feat/wt" })).rejects.toThrow("worktree");
  });

  it("支持基于提交哈希和远端分支新建分支，且支持 checkout: false 不切换创建", async () => {
    const bare = makeTempDir("sololab-bare-start-");
    runGitSync(bare, ["init", "--bare", "-q"]);

    const repo = initRepo("main");
    const c1 = commitFile(repo, "a.txt", "1\n", "first", "2026-01-01T00:00:00Z");
    const c2 = commitFile(repo, "a.txt", "2\n", "second", "2026-01-02T00:00:00Z");
    runGitSync(repo, ["remote", "add", "origin", bare]);
    runGitSync(repo, ["push", "-q", "-u", "origin", "main"]);

    // 基于短 SHA 创建分支且不切换当前分支
    const noSwitch = await gitCreateBranch(repo, {
      name: "feat/no-switch",
      startPoint: c1.slice(0, 7),
      checkout: false,
    });
    expect(noSwitch).toEqual({ branch: "feat/no-switch" });
    expect(runGitSync(repo, ["rev-parse", "HEAD"])).toBe(c2);
    expect(runGitSync(repo, ["symbolic-ref", "--short", "HEAD"])).toBe("main");
    expect(runGitSync(repo, ["rev-parse", "refs/heads/feat/no-switch"])).toBe(c1);

    // 基于不同名的远端分支新建分支时，不应错误建立到 origin/main 的上游跟踪
    const fromRemote = await gitCreateBranch(repo, {
      name: "feat/from-remote",
      startPoint: "refs/remotes/origin/main",
    });
    expect(fromRemote).toEqual({ branch: "feat/from-remote" });
    const after = await gitListBranches(repo);
    expect(after.branches.find((b) => b.name === "feat/from-remote")?.upstream).toBeUndefined();
  });
});
