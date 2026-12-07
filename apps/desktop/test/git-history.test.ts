import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  gitCommitDetail,
  gitFileDiff,
  gitLog,
  gitOverview,
  gitUncommittedFiles,
} from "../src/main/git-history.ts";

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
  const dir = makeTempDir("sololab-git-history-");
  runGitSync(dir, ["init", "-q", "-b", initialBranch]);
  runGitSync(dir, ["config", "user.email", "test@sololab.local"]);
  runGitSync(dir, ["config", "user.name", "SoloLab Test"]);
  return dir;
}

function commitFiles(
  dir: string,
  files: Record<string, string | Buffer>,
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

describe("git-history 仓库总览、提交树、详情与单文件 Diff", () => {
  it("非 Git 目录与未提交空仓库都能安全返回", async () => {
    const nonGit = makeTempDir("sololab-nongit-hist-");
    const nonGitOverview = await gitOverview(nonGit);
    expect(nonGitOverview).toEqual({
      isGitRepo: false,
      unborn: false,
      detached: false,
      currentBranch: null,
      headSha: null,
      localBranches: [],
      remoteBranches: [],
      tags: [],
      uncommittedCount: 0,
    });
    await expect(gitLog(nonGit)).rejects.toThrow("不是 Git 仓库");

    const unbornRepo = initRepo("main");
    writeFileSync(join(unbornRepo, "draft.txt"), "hello\n");
    const unbornOverview = await gitOverview(unbornRepo);
    expect(unbornOverview.isGitRepo).toBe(true);
    expect(unbornOverview.unborn).toBe(true);
    expect(unbornOverview.currentBranch).toBe("main");
    expect(unbornOverview.headSha).toBeNull();
    expect(unbornOverview.uncommittedCount).toBe(1);

    const unbornLog = await gitLog(unbornRepo);
    expect(unbornLog).toEqual({ commits: [], hasMore: false });

    const unbornFiles = await gitUncommittedFiles(unbornRepo);
    expect(uncommittedSummary(unbornFiles)).toEqual([{ path: "draft.txt", status: "U" }]);
  });

  it("gitOverview 返回本地分支、全部远端分支（含同名）与剥壳后的 Tag", async () => {
    const bare = makeTempDir("sololab-hist-bare-");
    runGitSync(bare, ["init", "--bare", "-q"]);

    const seed = initRepo("main");
    const firstSha = commitFiles(seed, { "README.md": "# Init\n" }, "init", "2026-01-01T00:00:00Z");
    runGitSync(seed, ["remote", "add", "origin", bare]);
    runGitSync(seed, ["push", "-q", "-u", "origin", "main"]);

    runGitSync(seed, ["checkout", "-q", "-b", "dev"]);
    const devSha = commitFiles(
      seed,
      { "app.ts": "export const v = 1;\n" },
      "feat: dev init",
      "2026-01-02T00:00:00Z",
    );
    runGitSync(seed, ["push", "-q", "-u", "origin", "dev"]);

    // 附注 tag（annotated）与轻量 tag（lightweight）都应指到真实提交 SHA
    runGitSync(seed, ["tag", "-a", "v1.0.0", "-m", "release v1.0.0", firstSha]);
    runGitSync(seed, ["tag", "v1.0.1-lw", devSha]);
    runGitSync(seed, ["push", "-q", "origin", "--tags"]);

    const overview = await gitOverview(seed);
    expect(overview.isGitRepo).toBe(true);
    expect(overview.currentBranch).toBe("dev");
    expect(overview.headSha).toBe(devSha);
    expect(overview.localBranches.map((b) => b.name)).toEqual(["dev", "main"]);
    expect(overview.localBranches[0]?.current).toBe(true);

    // 与本地同名的 origin/main 和 origin/dev 也应保留
    expect(overview.remoteBranches.map((r) => r.name).sort()).toEqual([
      "origin/dev",
      "origin/main",
    ]);
    expect(overview.remoteBranches.find((r) => r.name === "origin/main")?.remote).toBe("origin");
    expect(overview.remoteBranches.find((r) => r.name === "origin/main")?.shortName).toBe("main");

    const annotatedTag = overview.tags.find((t) => t.name === "v1.0.0");
    const lightTag = overview.tags.find((t) => t.name === "v1.0.1-lw");
    expect(annotatedTag?.sha).toBe(firstSha);
    expect(lightTag?.sha).toBe(devSha);
  });

  it("支持提交筛选（全部分支/单分支/搜索/分页）、合并提交与重命名中文路径详情及单文件 Diff", async () => {
    const repo = initRepo("main");
    const c1 = commitFiles(
      repo,
      {
        "src/core.ts": "line 1\nline 2\n",
        "docs/旧说明.md": "title\nline a\nline b\nline c\nworld\n",
      },
      "init project",
      "2026-01-01T10:00:00Z",
    );

    runGitSync(repo, ["checkout", "-q", "-b", "feat/ui"]);
    const c2 = commitFiles(
      repo,
      {
        "src/panel with space.ts": "export const a = 1;\n",
        "assets/logo.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]),
      },
      "feat: add ui panel",
      "2026-01-02T10:00:00Z",
    );

    // 中文路径文件重命名 + 小修改
    runGitSync(repo, ["mv", "docs/旧说明.md", "docs/新说明 副本.md"]);
    writeFileSync(
      join(repo, "docs/新说明 副本.md"),
      "title\nline a\nline b\nline c\nworld updated\n",
    );
    runGitSync(repo, ["add", "docs/新说明 副本.md"]);
    runGitSync(repo, ["commit", "-q", "-m", "refactor: rename doc"], {
      GIT_AUTHOR_DATE: "2026-01-03T10:00:00Z",
      GIT_COMMITTER_DATE: "2026-01-03T10:00:00Z",
    });
    const c3 = runGitSync(repo, ["rev-parse", "HEAD"]);

    runGitSync(repo, ["checkout", "-q", "main"]);
    const c4 = commitFiles(
      repo,
      { "src/core.ts": "line 1\nline 2 updated\n" },
      "fix: update core on main",
      "2026-01-04T10:00:00Z",
    );

    // merge feat/ui into main
    runGitSync(repo, ["merge", "--no-ff", "-q", "-m", "merge feat/ui", "feat/ui"], {
      GIT_AUTHOR_DATE: "2026-01-05T10:00:00Z",
      GIT_COMMITTER_DATE: "2026-01-05T10:00:00Z",
    });
    const c5 = runGitSync(repo, ["rev-parse", "HEAD"]);

    // 全部分支 + 分页
    const page1 = await gitLog(repo, { ref: "all", limit: 2, skip: 0 });
    expect(page1.hasMore).toBe(true);
    expect(page1.commits.map((c) => c.sha)).toEqual([c5, c4]);

    const page2 = await gitLog(repo, { ref: "all", limit: 2, skip: 2 });
    expect(page2.hasMore).toBe(true);
    expect(page2.commits.map((c) => c.sha)).toEqual([c3, c2]);

    // 按 feat/ui 分支过滤不包含 main 的 c4/c5
    const uiLog = await gitLog(repo, { ref: "refs/heads/feat/ui" });
    expect(uiLog.commits.map((c) => c.sha)).toEqual([c3, c2, c1]);

    // 按关键字和短哈希搜索
    const searchSubject = await gitLog(repo, { ref: "all", search: "rename doc" });
    expect(searchSubject.commits.map((c) => c.sha)).toEqual([c3]);
    const searchSha = await gitLog(repo, { ref: "all", search: c2.slice(0, 7) });
    expect(searchSha.commits.map((c) => c.sha)).toEqual([c2]);

    // 重命名提交详情（包含空格和中文路径）
    const renameDetail = await gitCommitDetail(repo, c3);
    expect(renameDetail.files).toEqual([
      {
        path: "docs/新说明 副本.md",
        oldPath: "docs/旧说明.md",
        status: "R",
        additions: 1,
        deletions: 1,
        binary: false,
      },
    ]);
    expect(renameDetail.branches).toContain("main");
    expect(renameDetail.branches).toContain("feat/ui");

    // 针对重命名文件查单文件 Diff（必须保留 rename 增量而非整份新增）
    const renameDiff = await gitFileDiff(repo, {
      kind: "commit",
      sha: c3,
      path: "docs/新说明 副本.md",
      oldPath: "docs/旧说明.md",
    });
    expect(renameDiff.binary).toBe(false);
    expect(renameDiff.patch).toContain("rename from docs/旧说明.md");
    expect(renameDiff.patch).toContain("-world");
    expect(renameDiff.patch).toContain("+world updated");

    // 合并提交只按 first-parent 展示并入的文件，不含重复差异
    const mergeDetail = await gitCommitDetail(repo, c5);
    expect(mergeDetail.parents).toEqual([c4, c3]);
    expect(mergeDetail.files.map((f) => f.path).sort()).toEqual([
      "assets/logo.png",
      "docs/新说明 副本.md",
      "src/panel with space.ts",
    ]);

    // 二进制文件标记
    const uiDetail = await gitCommitDetail(repo, c2);
    const pngEntry = uiDetail.files.find((f) => f.path === "assets/logo.png");
    expect(pngEntry?.binary).toBe(true);
    const pngDiff = await gitFileDiff(repo, {
      kind: "commit",
      sha: c2,
      path: "assets/logo.png",
    });
    expect(pngDiff.binary).toBe(true);

    // 忽略空白字符差异选项
    commitFiles(
      repo,
      { "src/core.ts": "line 1\n  line 2 updated\n" },
      "chore: whitespace only",
      "2026-01-06T10:00:00Z",
    );
    const wsSha = runGitSync(repo, ["rev-parse", "HEAD"]);
    const withWs = await gitFileDiff(repo, {
      kind: "commit",
      sha: wsSha,
      path: "src/core.ts",
      ignoreWhitespace: false,
    });
    const ignoreWs = await gitFileDiff(repo, {
      kind: "commit",
      sha: wsSha,
      path: "src/core.ts",
      ignoreWhitespace: true,
    });
    expect(withWs.patch).toContain("+  line 2 updated");
    expect(ignoreWs.patch.trim()).toBe("");
  });

  it("支持未提交工作区文件（含修改、未跟踪文本与未跟踪二进制）并拦截非法参数", async () => {
    const repo = initRepo("main");
    commitFiles(repo, { "tracked.ts": "const a = 1;\n" }, "init");

    writeFileSync(join(repo, "tracked.ts"), "const a = 2;\n");
    writeFileSync(join(repo, "new-file.txt"), "hello\nworld\n");
    writeFileSync(join(repo, "raw.bin"), Buffer.from([0x00, 0x01, 0x02, 0x03]));

    const files = await gitUncommittedFiles(repo);
    expect(files.find((f) => f.path === "tracked.ts")).toMatchObject({
      status: "M",
      additions: 1,
      deletions: 1,
    });
    expect(files.find((f) => f.path === "new-file.txt")).toMatchObject({ status: "U" });
    expect(files.find((f) => f.path === "raw.bin")).toMatchObject({ status: "U" });

    const trackedDiff = await gitFileDiff(repo, {
      kind: "uncommitted",
      path: "tracked.ts",
      status: "M",
    });
    expect(trackedDiff.patch).toContain("-const a = 1;");
    expect(trackedDiff.patch).toContain("+const a = 2;");

    const untrackedText = await gitFileDiff(repo, {
      kind: "uncommitted",
      path: "new-file.txt",
      status: "U",
    });
    expect(untrackedText).toEqual({
      path: "new-file.txt",
      patch: "hello\nworld\n",
      rawKind: "add",
      binary: false,
    });

    const untrackedBin = await gitFileDiff(repo, {
      kind: "uncommitted",
      path: "raw.bin",
      status: "U",
    });
    expect(untrackedBin).toEqual({
      path: "raw.bin",
      patch: "",
      binary: true,
    });

    // 非法哈希与路径穿越均应被拦截
    await expect(gitCommitDetail(repo, "not-a-sha!")).rejects.toThrow("无效的提交哈希");
    await expect(
      gitFileDiff(repo, { kind: "uncommitted", path: "../escape.txt", status: "U" }),
    ).rejects.toThrow("上级目录");
    await expect(gitLog(repo, { ref: "--exec=sh" })).rejects.toThrow("无效的分支或标签引用");
  });

  it("拆分工作区已暂存与未暂存文件统计、Diff 范围及领先/落后追踪信息", async () => {
    const bare = makeTempDir("sololab-hist-track-bare-");
    runGitSync(bare, ["init", "--bare", "-q"]);

    const repo = initRepo("main");
    commitFiles(repo, { "app.ts": "line1\nline2\n" }, "init", "2026-01-01T00:00:00Z");
    runGitSync(repo, ["remote", "add", "origin", bare]);
    runGitSync(repo, ["push", "-q", "-u", "origin", "main"]);

    // 本地新增一条领先提交
    commitFiles(repo, { "ahead.ts": "a\n" }, "local ahead", "2026-01-02T00:00:00Z");
    const overview = await gitOverview(repo);
    expect(overview.remotes).toEqual(["origin"]);
    expect(overview.localBranches.find((b) => b.name === "main")?.ahead).toBe(1);

    // 同一文件同时有暂存修改与工作区修改（MM）
    writeFileSync(join(repo, "app.ts"), "line1-staged\nline2\n");
    runGitSync(repo, ["add", "app.ts"]);
    writeFileSync(join(repo, "app.ts"), "line1-staged\nline2\nline3-unstaged\n");

    const files = await gitUncommittedFiles(repo);
    const appFile = files.find((f) => f.path === "app.ts");
    expect(appFile).toMatchObject({
      staged: true,
      unstaged: true,
      conflicted: false,
      indexStatus: "M",
      worktreeStatus: "M",
      stagedAdditions: 1,
      stagedDeletions: 1,
      unstagedAdditions: 1,
      unstagedDeletions: 0,
    });

    const stagedDiff = await gitFileDiff(repo, {
      kind: "uncommitted",
      path: "app.ts",
      scope: "staged",
    });
    expect(stagedDiff.patch).toContain("+line1-staged");
    expect(stagedDiff.patch).not.toContain("+line3-unstaged");

    const unstagedDiff = await gitFileDiff(repo, {
      kind: "uncommitted",
      path: "app.ts",
      scope: "unstaged",
    });
    expect(unstagedDiff.patch).toContain("+line3-unstaged");
    expect(unstagedDiff.patch).not.toContain("+line1-staged");
  });
});

function uncommittedSummary(files: Awaited<ReturnType<typeof gitUncommittedFiles>>) {
  return files.map(({ path, status }) => ({ path, status }));
}
