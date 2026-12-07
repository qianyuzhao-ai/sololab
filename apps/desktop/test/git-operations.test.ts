import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { gitOverview } from "../src/main/git-history.ts";
import {
  gitCommit,
  gitCommitAction,
  gitCreateWorktree,
  gitDeleteBranch,
  gitDiscard,
  gitFetch,
  gitMerge,
  gitOperation,
  gitPull,
  gitPush,
  gitRebase,
  gitRenameBranch,
  gitStage,
  gitStashAction,
  gitTagAction,
  gitUnstage,
  gitUpdateBranch,
} from "../src/main/git-operations.ts";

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
  const dir = makeTempDir("sololab-git-ops-");
  runGitSync(dir, ["init", "-q", "-b", initialBranch]);
  runGitSync(dir, ["config", "user.email", "test@sololab.local"]);
  runGitSync(dir, ["config", "user.name", "SoloLab Test"]);
  return dir;
}

function commitFiles(
  dir: string,
  files: Record<string, string>,
  message: string,
  commitDate?: string,
): string {
  for (const [relPath, content] of Object.entries(files)) {
    const abs = join(dir, relPath);
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, content);
    runGitSync(dir, ["add", relPath]);
  }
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

function setupRemotePair() {
  const bare = makeTempDir("sololab-ops-bare-");
  runGitSync(bare, ["init", "--bare", "-q"]);

  const repoA = initRepo("main");
  commitFiles(repoA, { "README.md": "# Init\n" }, "init", "2026-01-01T00:00:00Z");
  runGitSync(repoA, ["remote", "add", "origin", bare]);
  runGitSync(repoA, ["push", "-q", "-u", "origin", "main"]);
  runGitSync(bare, ["symbolic-ref", "HEAD", "refs/heads/main"]);

  const repoB = makeTempDir("sololab-ops-clone-");
  runGitSync(repoB, ["clone", "-q", bare, "."]);
  runGitSync(repoB, ["config", "user.email", "test@sololab.local"]);
  runGitSync(repoB, ["config", "user.name", "SoloLab Test"]);

  return { bare, repoA, repoB };
}

describe("git-operations 完整 Git 操作台后端", () => {
  it("支持 Fetch(prune)、Push(-u/tags/forceWithLease) 与 Pull(merge/ff-only/rebase)", async () => {
    const { repoA, repoB } = setupRemotePair();

    // repoA 上创建并推送新分支，repoB 通过 fetch 拉取；删掉后 prune 清理
    runGitSync(repoA, ["checkout", "-q", "-b", "feat/remote-test"]);
    commitFiles(repoA, { "r.txt": "hello\n" }, "feat: remote");
    const pushRes = await gitPush(repoA, {});
    expect(pushRes.message).toContain("已将分支「feat/remote-test」推送到 origin");

    await gitFetch(repoB, { prune: true });
    let overviewB = await gitOverview(repoB);
    expect(overviewB.remoteBranches.some((r) => r.name === "origin/feat/remote-test")).toBe(true);

    runGitSync(repoA, ["push", "-q", "origin", "--delete", "feat/remote-test"]);
    await gitFetch(repoB, { prune: true });
    overviewB = await gitOverview(repoB);
    expect(overviewB.remoteBranches.some((r) => r.name === "origin/feat/remote-test")).toBe(false);

    // repoA 切回 main 推进提交并推送，repoB ff-only 拉取
    runGitSync(repoA, ["checkout", "-q", "main"]);
    const remoteMainSha = commitFiles(repoA, { "a.txt": "from A\n" }, "feat: A main");
    await gitPush(repoA, {});

    const pullFf = await gitPull(repoB, { mode: "ff-only" });
    expect(pullFf.message).toContain("已拉取并更新分支「main」");
    expect(runGitSync(repoB, ["rev-parse", "HEAD"])).toBe(remoteMainSha);

    // rebase pull：repoA 和 repoB 各自新增不冲突文件
    commitFiles(repoA, { "only-a.txt": "a\n" }, "feat: only-a");
    await gitPush(repoA, {});
    commitFiles(repoB, { "only-b.txt": "b\n" }, "feat: only-b");
    await gitPull(repoB, { mode: "rebase" });
    expect(existsSync(join(repoB, "only-a.txt"))).toBe(true);
    expect(existsSync(join(repoB, "only-b.txt"))).toBe(true);

    // force-with-lease：修改刚才提交并强推
    writeFileSync(join(repoB, "only-b.txt"), "b2\n");
    runGitSync(repoB, ["add", "only-b.txt"]);
    runGitSync(repoB, ["commit", "-q", "--amend", "-m", "feat: only-b amended"]);
    await expect(gitPush(repoB, { forceWithLease: true })).resolves.toMatchObject({
      branch: "main",
    });

    // detached HEAD 拉取/推送应给出清晰提示
    const sha = runGitSync(repoB, ["rev-parse", "HEAD"]);
    runGitSync(repoB, ["checkout", "-q", "--detach", sha]);
    await expect(gitPull(repoB, {})).rejects.toThrow("游离 HEAD");
    await expect(gitPush(repoB, {})).rejects.toThrow("游离 HEAD");
  });

  it("支持 gitUpdateBranch 更新当前分支与非当前分支（快进/已最新/领先/分叉/worktree 拦截）", async () => {
    const { repoA, repoB } = setupRemotePair();

    // repoB 创建 dev 切过去，使 main 成为非当前分支
    runGitSync(repoB, ["checkout", "-q", "-b", "dev"]);
    const newMainSha = commitFiles(repoA, { "up.txt": "updated\n" }, "feat: update main");
    await gitPush(repoA, {});

    // 1. 更新非当前分支 main -> 无检出直接快进
    const updatedNonCurrent = await gitUpdateBranch(repoB, { name: "main" });
    expect(updatedNonCurrent.message).toContain("快进更新");
    expect(runGitSync(repoB, ["rev-parse", "refs/heads/main"])).toBe(newMainSha);

    // 2. 再次更新 -> 已是最新
    const alreadyUpToDate = await gitUpdateBranch(repoB, { name: "main" });
    expect(alreadyUpToDate.message).toContain("已是最新");

    // 3. 本地分支领先远端 -> 提示本地领先
    runGitSync(repoB, ["checkout", "-q", "main"]);
    commitFiles(repoB, { "local-ahead.txt": "1\n" }, "local ahead");
    runGitSync(repoB, ["checkout", "-q", "dev"]);
    const localAhead = await gitUpdateBranch(repoB, { name: "main" });
    expect(localAhead.message).toContain("本地领先远端");

    // 4. 分叉情况 -> 提示先切过去
    commitFiles(repoA, { "remote-div.txt": "2\n" }, "remote div");
    await gitPush(repoA, {});
    await expect(gitUpdateBranch(repoB, { name: "main" })).rejects.toThrow("存在本地分叉");

    // 5. 未关联远端的分支 -> 当前分支走 pull 报错，非当前分支报未关联远端
    await expect(gitUpdateBranch(repoB, { name: "dev" })).rejects.toThrow("尚未关联远端上游分支");
    runGitSync(repoB, ["branch", "feat/local-only"]);
    await expect(gitUpdateBranch(repoB, { name: "feat/local-only" })).rejects.toThrow(
      "未关联远端分支",
    );

    // 6. 已在其他 worktree 检出的分支 -> 拦截
    runGitSync(repoA, ["branch", "feat/wt"]);
    const wtDir = join(makeTempDir("sololab-ops-wt-"), "wt");
    runGitSync(repoA, ["worktree", "add", "-q", wtDir, "feat/wt"]);
    await expect(gitUpdateBranch(repoA, { name: "feat/wt" })).rejects.toThrow("其他 worktree");
  });

  it("支持重命名分支、安全删除/强删分支、同步删除远端分支以及直接删远端分支", async () => {
    const { repoA, repoB } = setupRemotePair();

    runGitSync(repoA, ["checkout", "-q", "-b", "feat/old-name"]);
    commitFiles(repoA, { "f.txt": "1\n" }, "feat: old-name");
    await gitPush(repoA, {});

    // 重命名分支
    const renamed = await gitRenameBranch(repoA, {
      oldName: "feat/old-name",
      newName: "feat/new-name",
    });
    expect(renamed.branch).toBe("feat/new-name");
    expect(runGitSync(repoA, ["symbolic-ref", "--short", "HEAD"])).toBe("feat/new-name");

    // 不能删当前分支
    await expect(gitDeleteBranch(repoA, { kind: "local", name: "feat/new-name" })).rejects.toThrow(
      "当前正在检出",
    );

    // 在重命名后的分支上新增一条未推送、未合并的本地提交
    commitFiles(repoA, { "unmerged.txt": "u\n" }, "feat: unmerged local commit");

    // 切回 main 后，安全删除未合并分支会拦截并提示「尚未合并」
    runGitSync(repoA, ["checkout", "-q", "main"]);
    await expect(gitDeleteBranch(repoA, { kind: "local", name: "feat/new-name" })).rejects.toThrow(
      "尚未合并",
    );

    // 强制删除本地分支成功
    const forceDeleted = await gitDeleteBranch(repoA, {
      kind: "local",
      name: "feat/new-name",
      force: true,
    });
    expect(forceDeleted.message).toContain("已删除本地分支");

    // 删除远端分支 origin/feat/old-name
    await gitFetch(repoB, { prune: true });
    const remoteDeleted = await gitDeleteBranch(repoB, {
      kind: "remote",
      name: "origin/feat/old-name",
    });
    expect(remoteDeleted.message).toContain("已删除远端分支「origin/feat/old-name」");

    // 验证同时删本地与远端分支
    runGitSync(repoA, ["checkout", "-q", "-b", "feat/both"]);
    commitFiles(repoA, { "both.txt": "x\n" }, "both");
    await gitPush(repoA, {});
    runGitSync(repoA, ["checkout", "-q", "main"]);
    runGitSync(repoA, ["merge", "-q", "feat/both"]);
    const bothDeleted = await gitDeleteBranch(repoA, {
      kind: "local",
      name: "feat/both",
      deleteRemote: true,
    });
    expect(bothDeleted.message).toContain("及远端分支");
    await gitFetch(repoB, { prune: true });
    const overviewAfter = await gitOverview(repoB);
    expect(overviewAfter.remoteBranches.some((r) => r.name === "origin/feat/both")).toBe(false);
  });

  it("支持工作区暂存、取消暂存（含未提交空仓库）、丢弃改动与提交/Amend/推送", async () => {
    // 1. unborn 仓库下的暂存与取消暂存
    const unborn = initRepo("main");
    writeFileSync(join(unborn, "draft.txt"), "hello\n");
    await gitStage(unborn, { paths: ["draft.txt"] });
    let status = runGitSync(unborn, ["status", "--short"]);
    expect(status).toContain("A  draft.txt");

    await gitUnstage(unborn, { paths: ["draft.txt"] });
    status = runGitSync(unborn, ["status", "--short"]);
    expect(status).toContain("?? draft.txt");

    // 空暂存区提交拦截
    await expect(gitCommit(unborn, { message: "empty" })).rejects.toThrow("暂存区为空");

    // stageAll 提交首版
    const first = await gitCommit(unborn, { message: "feat: initial", stageAll: true });
    expect(first.message).toContain("已创建提交");

    // 2. 正常仓库暂存/取消暂存/丢弃（已跟踪 & 未跟踪）/Amend/Push
    const { repoA, repoB } = setupRemotePair();
    commitFiles(repoA, { "keep.txt": "v1\n" }, "add keep");
    await gitPush(repoA, {});

    writeFileSync(join(repoA, "keep.txt"), "v2\n");
    writeFileSync(join(repoA, "temp.txt"), "untracked\n");
    await gitStage(repoA, { paths: ["keep.txt"] });
    await gitUnstage(repoA, { all: true });
    expect(runGitSync(repoA, ["diff", "--cached", "--name-only"])).toBe("");

    // 丢弃单个已跟踪和未跟踪文件
    await gitDiscard(repoA, { paths: ["keep.txt", "temp.txt"] });
    expect(readFileSync(join(repoA, "keep.txt"), "utf8")).toBe("v1\n");
    expect(existsSync(join(repoA, "temp.txt"))).toBe(false);

    // 批量丢弃全部未暂存改动
    writeFileSync(join(repoA, "keep.txt"), "dirty\n");
    writeFileSync(join(repoA, "temp2.txt"), "trash\n");
    await gitDiscard(repoA, { all: true, includeUntracked: true });
    expect(readFileSync(join(repoA, "keep.txt"), "utf8")).toBe("v1\n");
    expect(existsSync(join(repoA, "temp2.txt"))).toBe(false);

    // 提交并顺带推送
    writeFileSync(join(repoA, "keep.txt"), "v3\n");
    await gitStage(repoA, { all: true });
    const committedAndPushed = await gitCommit(repoA, {
      message: "feat: v3",
      push: true,
    });
    expect(committedAndPushed.message).toContain("推送到远端");

    // Amend 修订上次提交
    writeFileSync(join(repoA, "keep.txt"), "v3-fixed\n");
    const amended = await gitCommit(repoA, {
      message: "feat: v3 amended",
      amend: true,
      stageAll: true,
      push: true,
    });
    expect(amended.message).toContain("已修订提交");

    await gitPull(repoB, {});
    expect(readFileSync(join(repoB, "keep.txt"), "utf8")).toBe("v3-fixed\n");
  });

  it("支持合并/变基冲突检测及继续/跳过/中止操作", async () => {
    const repo = initRepo("main");
    commitFiles(repo, { "shared.txt": "base\n" }, "init", "2026-01-01T00:00:00Z");

    runGitSync(repo, ["checkout", "-q", "-b", "feat/conflict"]);
    commitFiles(repo, { "shared.txt": "from-feat\n" }, "feat edit", "2026-01-02T00:00:00Z");

    runGitSync(repo, ["checkout", "-q", "main"]);
    commitFiles(repo, { "shared.txt": "from-main\n" }, "main edit", "2026-01-03T00:00:00Z");

    // 1. 合并产生冲突 -> 检测状态 -> 中止合并
    const mergeRes = await gitMerge(repo, { ref: "feat/conflict" });
    expect(mergeRes.conflicts).toBe(true);
    let overview = await gitOverview(repo);
    expect(overview.operationState).toBe("merge");
    expect(overview.conflictCount).toBe(1);

    // 未解决冲突直接 continue 应阻止
    await expect(gitOperation(repo, { action: "continue" })).rejects.toThrow("未解决的冲突");

    await gitOperation(repo, { action: "abort" });
    overview = await gitOverview(repo);
    expect(overview.operationState).toBeUndefined();
    expect(overview.conflictCount).toBe(0);

    // 2. 再次合并 -> 解决冲突并暂存 -> continue 完成合并
    const mergeRes2 = await gitMerge(repo, { ref: "feat/conflict", noFf: true });
    expect(mergeRes2.conflicts).toBe(true);
    writeFileSync(join(repo, "shared.txt"), "resolved\n");
    await gitStage(repo, { paths: ["shared.txt"] });
    const merged = await gitOperation(repo, { action: "continue" });
    expect(merged.message).toContain("已完成合并");

    // 3. 变基冲突与 skip：从初始提交分叉，提交 1 修改 shared.txt 制造冲突，提交 2 新增 extra.txt
    const initSha = runGitSync(repo, ["rev-list", "--max-parents=0", "HEAD"]);
    runGitSync(repo, ["checkout", "-q", "-b", "feat/rebase-skip", initSha]);
    commitFiles(
      repo,
      { "shared.txt": "rebase-conflict\n" },
      "conflicting commit",
      "2026-01-04T00:00:00Z",
    );
    commitFiles(repo, { "extra.txt": "keep-extra\n" }, "feat extra commit", "2026-01-04T01:00:00Z");
    const rebaseRes = await gitRebase(repo, { onto: "main" });
    expect(rebaseRes.conflicts).toBe(true);
    overview = await gitOverview(repo);
    expect(overview.operationState).toBe("rebase");

    const skipRes = await gitOperation(repo, { action: "skip" });
    expect(skipRes.conflicts).toBeUndefined();
    expect(existsSync(join(repo, "extra.txt"))).toBe(true);
    expect(readFileSync(join(repo, "shared.txt"), "utf8")).toBe("resolved\n");
  });

  it("支持提交级操作（Checkout / Cherry-pick / Revert 含合并提交 / Reset）、标签与储藏", async () => {
    const { repoA, repoB } = setupRemotePair();
    const c1 = commitFiles(repoA, { "a.txt": "1\n" }, "c1", "2026-01-01T01:00:00Z");

    runGitSync(repoA, ["checkout", "-q", "-b", "topic"]);
    const cTopic = commitFiles(repoA, { "topic.txt": "t\n" }, "topic work", "2026-01-02T01:00:00Z");
    const cPick = commitFiles(repoA, { "pick.txt": "p\n" }, "pick me", "2026-01-02T02:00:00Z");

    runGitSync(repoA, ["checkout", "-q", "main"]);
    await gitMerge(repoA, { ref: "topic", noFf: true });
    const mergeSha = runGitSync(repoA, ["rev-parse", "HEAD"]);

    // 1. Revert 合并提交（验证自动带 -m 1）
    const reverted = await gitCommitAction(repoA, { action: "revert", sha: mergeSha });
    expect(reverted.conflicts).toBeUndefined();
    expect(existsSync(join(repoA, "topic.txt"))).toBe(false);

    // 2. Cherry-pick 提交
    const picked = await gitCommitAction(repoA, { action: "cherry-pick", sha: cPick });
    expect(picked.conflicts).toBeUndefined();
    expect(readFileSync(join(repoA, "pick.txt"), "utf8")).toBe("p\n");

    // 3. Tag 创建（附注 + 推送）、单独推送、删本地与远端
    const tagRes = await gitTagAction(repoA, {
      action: "create",
      name: "v1.0.0",
      target: cTopic,
      message: "release 1.0.0",
      push: true,
    });
    expect(tagRes.message).toContain("推送到 origin");
    await gitFetch(repoB, {});
    expect((await gitOverview(repoB)).tags.some((t) => t.name === "v1.0.0")).toBe(true);

    await gitTagAction(repoA, { action: "delete", name: "v1.0.0", deleteRemote: true });
    await gitFetch(repoB, { prune: true });
    expect((await gitOverview(repoA)).tags.some((t) => t.name === "v1.0.0")).toBe(false);
    expect((await gitOverview(repoB)).tags.some((t) => t.name === "v1.0.0")).toBe(false);

    // 4. Stash save（含未跟踪）/ overview 读取 / branch / apply / drop
    writeFileSync(join(repoA, "a.txt"), "dirty\n");
    writeFileSync(join(repoA, "untracked-stash.txt"), "u\n");
    await gitStashAction(repoA, { action: "save", message: "wip work", includeUntracked: true });
    const overviewWithStash = await gitOverview(repoA);
    expect(overviewWithStash.stashes?.length).toBe(1);
    expect(overviewWithStash.stashes?.[0]?.message).toContain("wip work");
    expect(existsSync(join(repoA, "untracked-stash.txt"))).toBe(false);

    // apply 保留 stash
    await gitStashAction(repoA, { action: "apply", ref: "stash@{0}" });
    expect(readFileSync(join(repoA, "untracked-stash.txt"), "utf8")).toBe("u\n");
    await gitDiscard(repoA, { all: true, includeUntracked: true });

    // pop 弹出 stash
    await gitStashAction(repoA, { action: "pop", ref: "stash@{0}" });
    expect((await gitOverview(repoA)).stashes).toEqual([]);

    // branch 基于 stash 创建分支
    await gitStashAction(repoA, { action: "save", message: "for branch", includeUntracked: true });
    const stashBranch = await gitStashAction(repoA, {
      action: "branch",
      ref: "stash@{0}",
      branchName: "feat/from-stash",
    });
    expect(stashBranch.branch).toBe("feat/from-stash");
    runGitSync(repoA, ["add", "-A"]);
    runGitSync(repoA, ["commit", "-q", "-m", "save stash work"]);

    // 5. Checkout detached & Reset
    await gitCommitAction(repoA, { action: "checkout", sha: c1 });
    expect((await gitOverview(repoA)).detached).toBe(true);

    runGitSync(repoA, ["checkout", "-q", "main"]);
    writeFileSync(join(repoA, "reset-dirty.txt"), "bye\n");
    runGitSync(repoA, ["add", "reset-dirty.txt"]);
    await gitCommitAction(repoA, { action: "reset", sha: c1, mode: "hard" });
    expect(runGitSync(repoA, ["rev-parse", "HEAD"])).toBe(c1);
    expect(existsSync(join(repoA, "pick.txt"))).toBe(false);
  });

  it("严格拦截参数注入、非法哈希、非法储藏引用与路径穿越", async () => {
    const repo = initRepo("main");
    commitFiles(repo, { "a.txt": "1\n" }, "init");

    await expect(gitStage(repo, { paths: ["../outside.txt"] })).rejects.toThrow("上级目录");
    await expect(gitDiscard(repo, { paths: ["/etc/passwd"] })).rejects.toThrow("不合法");
    await expect(gitRenameBranch(repo, { oldName: "main", newName: "--force" })).rejects.toThrow();
    await expect(gitTagAction(repo, { action: "create", name: "--bad" })).rejects.toThrow();
    await expect(
      gitCommitAction(repo, { action: "reset", sha: "not-a-sha", mode: "soft" }),
    ).rejects.toThrow("无效的提交哈希");
    await expect(gitStashAction(repo, { action: "apply", ref: "HEAD~1" })).rejects.toThrow(
      "无效的储藏引用",
    );
  });

  it("支持基于新分支或已有未检出分支创建独立 Git 工作树，并拦截异常路径与重名检出", async () => {
    const repo = initRepo("main");
    const c1 = commitFiles(repo, { "base.txt": "v1\n" }, "init", "2026-01-01T00:00:00Z");
    const c2 = commitFiles(repo, { "base.txt": "v2\n" }, "second", "2026-01-02T00:00:00Z");
    runGitSync(repo, ["branch", "feat/existing", c1]);

    const wtParent = makeTempDir("sololab-create-wt-");
    const wtNewPath = join(wtParent, "wt-new");
    const createdNew = await gitCreateWorktree(repo, {
      path: wtNewPath,
      branch: "feat/from-wt",
      createBranch: true,
      startPoint: c1.slice(0, 7),
    });
    expect(createdNew).toMatchObject({ branch: "feat/from-wt", path: wtNewPath });
    expect(runGitSync(wtNewPath, ["rev-parse", "HEAD"])).toBe(c1);
    expect(runGitSync(repo, ["rev-parse", "HEAD"])).toBe(c2);

    // 复用已有未检出本地分支创建工作树
    const wtExistingPath = join(wtParent, "wt-existing");
    const createdExisting = await gitCreateWorktree(repo, {
      path: wtExistingPath,
      branch: "feat/existing",
      createBranch: false,
    });
    expect(createdExisting).toMatchObject({ branch: "feat/existing", path: wtExistingPath });
    expect(runGitSync(wtExistingPath, ["symbolic-ref", "--short", "HEAD"])).toBe("feat/existing");

    // 拦截已存在目录、相对路径、非法分支名和已在其他工作树检出的分支
    await expect(
      gitCreateWorktree(repo, { path: wtNewPath, branch: "feat/another", createBranch: true }),
    ).rejects.toThrow("已存在");
    await expect(
      gitCreateWorktree(repo, { path: "relative/wt", branch: "feat/another", createBranch: true }),
    ).rejects.toThrow("绝对路径");
    await expect(
      gitCreateWorktree(repo, {
        path: join(wtParent, "wt-bad"),
        branch: "--bad",
        createBranch: true,
      }),
    ).rejects.toThrow();
    await expect(
      gitCreateWorktree(repo, {
        path: join(wtParent, "wt-dup"),
        branch: "feat/existing",
        createBranch: false,
      }),
    ).rejects.toThrow("工作树");
  });
});
