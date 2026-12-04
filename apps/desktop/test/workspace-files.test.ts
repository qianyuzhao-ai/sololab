import { execFileSync } from "node:child_process";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createWorkspaceDirectory,
  FileWatchers,
  gitExec,
  MAX_WORKSPACE_FILE_BYTES,
  readDirectory,
  readWorkspaceFile,
  searchWorkspaceFiles,
  writeWorkspaceFile,
} from "../src/main/workspace-files.ts";
import type { FileWatchEvent } from "../src/shared/api.ts";

const watchersList: FileWatchers[] = [];

afterEach(() => {
  for (const w of watchersList.splice(0)) w.closeAll();
});

function initTempGitRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "sololab-ws-git-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@sololab.local"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "SoloLab Test"], { cwd: dir });
  writeFileSync(join(dir, ".gitignore"), "ignored.log\nsecret/\n");
  writeFileSync(join(dir, "README.md"), "# Hello\n");
  execFileSync("git", ["add", ".gitignore", "README.md"], { cwd: dir });
  execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
  return dir;
}

describe("workspace-files 本地文件读写与目录操作", () => {
  it("支持读写文件（含 mkdirp）、建目录、列目录（含符号链接）与 10 MB 大小上限", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-ws-files-"));
    const nestedDir = join(dir, "a", "b");
    await createWorkspaceDirectory(nestedDir);

    const filePath = join(dir, "nested", "hello.txt");
    const content = Buffer.from("你好 SoloLab", "utf8");
    await writeWorkspaceFile(filePath, content.toString("base64"), { mkdirp: true });

    const read = await readWorkspaceFile(filePath);
    expect(read.bytes).toBe(content.byteLength);
    expect(Buffer.from(read.dataBase64, "base64").toString("utf8")).toBe("你好 SoloLab");

    // 符号链接指向文件时，readDirectory 能解析出 isFile: true
    symlinkSync(filePath, join(dir, "link.txt"));
    const entries = await readDirectory(dir);
    expect(entries).toContainEqual({ name: "a", isDirectory: true, isFile: false });
    expect(entries).toContainEqual({ name: "nested", isDirectory: true, isFile: false });
    expect(entries).toContainEqual({ name: "link.txt", isDirectory: false, isFile: true });

    // 相对路径一律拒绝
    await expect(readDirectory("relative/dir")).rejects.toThrow("绝对路径");
    await expect(readWorkspaceFile("relative/file")).rejects.toThrow("绝对路径");

    // 超出 10 MB 上限时拒绝读取
    const bigFile = join(dir, "big.bin");
    writeFileSync(bigFile, Buffer.alloc(MAX_WORKSPACE_FILE_BYTES + 1));
    await expect(readWorkspaceFile(bigFile)).rejects.toThrow("10 MB");
  });
});

describe("workspace-files 模糊搜索", () => {
  it("在 git 仓库中遵守 .gitignore 并按相关性排序", async () => {
    const repo = initTempGitRepo();
    await writeWorkspaceFile(
      join(repo, "src", "agent-center.ts"),
      Buffer.from("export {}").toString("base64"),
      { mkdirp: true },
    );
    await writeWorkspaceFile(
      join(repo, "src", "other.ts"),
      Buffer.from("export {}").toString("base64"),
      { mkdirp: true },
    );
    writeFileSync(join(repo, "ignored.log"), "should not appear");

    const hits = await searchWorkspaceFiles(repo, "agcnt");
    expect(hits.map((h) => h.path)).toContain("src/agent-center.ts");
    expect(hits.some((h) => h.path === "ignored.log")).toBe(false);

    const all = await searchWorkspaceFiles(repo, "");
    expect(all.some((h) => h.path === "README.md")).toBe(true);
    expect(all.some((h) => h.path === "ignored.log")).toBe(false);
  });

  it("在非 git 目录中回退遍历并跳过 node_modules", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-ws-nongit-"));
    await writeWorkspaceFile(join(dir, "app", "index.ts"), Buffer.from("1").toString("base64"), {
      mkdirp: true,
    });
    await writeWorkspaceFile(
      join(dir, "node_modules", "pkg", "index.ts"),
      Buffer.from("2").toString("base64"),
      { mkdirp: true },
    );

    const hits = await searchWorkspaceFiles(dir, "index");
    expect(hits).toEqual([{ path: "app/index.ts", fileName: "index.ts" }]);
  });
});

describe("gitExec 只读白名单", () => {
  it("允许只读子命令，拒绝写操作与高危参数", async () => {
    const repo = initTempGitRepo();
    const rev = await gitExec(repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(rev.exitCode).toBe(0);
    expect(rev.stdout.trim().length).toBeGreaterThan(0);

    const status = await gitExec(repo, ["status", "--porcelain=v1"]);
    expect(status.exitCode).toBe(0);

    // 拒绝非只读子命令
    await expect(gitExec(repo, ["commit", "-m", "hack"])).rejects.toThrow("不允许执行非只读 Git");
    await expect(gitExec(repo, ["checkout", "--", "."])).rejects.toThrow("不允许执行非只读 Git");
    await expect(gitExec(repo, ["push"])).rejects.toThrow("不允许执行非只读 Git");
    await expect(gitExec(repo, ["-c", "core.pager=sh", "status"])).rejects.toThrow(
      "不允许执行非只读 Git",
    );

    // 拒绝高危参数
    await expect(gitExec(repo, ["diff", "--output=/tmp/evil"])).rejects.toThrow(
      "不允许使用 Git 参数",
    );
    await expect(gitExec(repo, ["diff", "--ext-diff"])).rejects.toThrow("不允许使用 Git 参数");
    await expect(gitExec(repo, ["show", "--textconv", "HEAD"])).rejects.toThrow(
      "不允许使用 Git 参数",
    );
    await expect(gitExec(repo, ["grep", "-O", "vim", "Hello"])).rejects.toThrow(
      "不允许使用 Git 参数",
    );

    // 非 git 目录返回非 0 退出码而不是抛异常
    const nonGit = mkdtempSync(join(tmpdir(), "sololab-ws-notgit-"));
    const nonGitRes = await gitExec(nonGit, ["status"]);
    expect(nonGitRes.exitCode).not.toBe(0);
  });
});

describe("FileWatchers", () => {
  it("合并推送变动绝对路径，并在 unwatch 后停止推送", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-ws-watch-"));
    const watchers = new FileWatchers();
    watchersList.push(watchers);

    const events: FileWatchEvent[] = [];
    watchers.watch("w1", dir, (event) => events.push(event));

    // 等 watcher 初始化就绪
    await new Promise((r) => setTimeout(r, 40));
    writeFileSync(join(dir, "changed.txt"), "v1");

    const deadline = Date.now() + 2500;
    while (events.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(events.length).toBeGreaterThan(0);
    expect(events[0]?.watchId).toBe("w1");
    expect(events[0]?.changedPaths.some((p) => p.endsWith("changed.txt"))).toBe(true);

    const countBeforeUnwatch = events.length;
    watchers.unwatch("w1");
    writeFileSync(join(dir, "after.txt"), "v2");
    await new Promise((r) => setTimeout(r, 180));
    expect(events.length).toBe(countBeforeUnwatch);
  });
});
