/**
 * Coding 可视化 Git 操作台使用的写操作模块。
 *
 * 覆盖远端同步（Fetch / Pull / Push）、分支更新/重命名/删除、合并/变基与进行中状态控制、
 * 工作区暂存/取消暂存/丢弃/提交、单提交操作（Checkout / Cherry-pick / Revert / Reset）、
 * 标签以及储藏管理。所有参数经严格校验后再传给 git，防参数注入与路径穿越。
 */
import { execFile } from "node:child_process";
import { access, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import type {
  GitActionMessageResult,
  GitCommitActionInput,
  GitCommitInput,
  GitCreateWorktreeInput,
  GitDeleteBranchInput,
  GitDiscardInput,
  GitExecResult,
  GitFetchInput,
  GitMergeInput,
  GitOperationContinueInput,
  GitOperationState,
  GitPullInput,
  GitPushInput,
  GitRebaseInput,
  GitRenameBranchInput,
  GitStageInput,
  GitStashActionInput,
  GitTagActionInput,
  GitUnstageInput,
  GitUpdateBranchInput,
} from "../shared/api.ts";
import { validateGitBranchName } from "./git-branches.ts";

const GIT_TIMEOUT_MS = 15_000;
const GIT_NETWORK_TIMEOUT_MS = 60_000;
const GIT_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_REF_LENGTH = 512;

function assertAbsolute(targetPath: string, label = "工作目录"): string {
  const trimmed = targetPath.trim();
  if (!trimmed || !isAbsolute(trimmed)) {
    throw new Error(`${label}必须是绝对路径`);
  }
  return resolve(trimmed);
}

async function isExistingDirectory(dirPath: string): Promise<boolean> {
  try {
    return (await stat(dirPath)).isDirectory();
  } catch {
    return false;
  }
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function runGit(
  cwd: string,
  args: string[],
  timeoutMs = GIT_TIMEOUT_MS,
): Promise<GitExecResult> {
  return new Promise<GitExecResult>((resolveResult, reject) => {
    execFile(
      "git",
      ["--no-pager", "-c", "core.quotePath=false", ...args],
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: GIT_MAX_BUFFER_BYTES,
        env: {
          ...process.env,
          LC_MESSAGES: "C",
          LANGUAGE: "C",
          GIT_TERMINAL_PROMPT: "0",
          GIT_PAGER: "cat",
          // 防止 merge/rebase --continue 或 revert 吊起交互式编辑器把子进程挂死。
          GIT_EDITOR: "true",
        },
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolveResult({ exitCode: 0, stdout, stderr });
          return;
        }
        const err = error as NodeJS.ErrnoException & { code?: number | string; killed?: boolean };
        if (err.code === "ENOENT") {
          reject(new Error("本机未找到 git 命令"));
          return;
        }
        if (err.killed) {
          reject(new Error("Git 命令执行超时，请检查网络或仓库状态后重试。"));
          return;
        }
        const exitCode = typeof err.code === "number" ? err.code : 1;
        resolveResult({ exitCode, stdout: stdout ?? "", stderr: stderr ?? "" });
      },
    );
  });
}

async function ensureGitRepo(cwd: string): Promise<string> {
  const root = assertAbsolute(cwd, "工作目录");
  if (!(await isExistingDirectory(root))) {
    throw new Error("当前项目目录不存在。");
  }
  const check = await runGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (check.exitCode !== 0 || check.stdout.trim() !== "true") {
    throw new Error("当前项目目录不是 Git 仓库。");
  }
  return root;
}

function hasControlOrForbiddenChars(value: string): boolean {
  if (/[\s~^:?*[\\]/.test(value)) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function validateSafeRefToken(raw: string, label = "引用"): string {
  const ref = raw.trim();
  if (
    !ref ||
    ref.length > MAX_REF_LENGTH ||
    ref.startsWith("-") ||
    ref.startsWith("/") ||
    ref.endsWith("/") ||
    ref.includes("..") ||
    ref.includes("//") ||
    ref.includes("@{") ||
    hasControlOrForbiddenChars(ref)
  ) {
    throw new Error(`${label}格式不合法。`);
  }
  return ref;
}

function validateSha(raw: string): string {
  const sha = raw.trim();
  if (!/^[0-9a-f]{4,64}$/i.test(sha)) {
    throw new Error("无效的提交哈希。");
  }
  return sha;
}

function validateStashRef(raw: string): string {
  const ref = raw.trim();
  if (!/^stash@\{\d+\}$/.test(ref)) {
    throw new Error("无效的储藏引用。");
  }
  return ref;
}

function validateRepoRelativePath(raw: string): string {
  if (typeof raw !== "string") {
    throw new Error("文件路径必须是字符串。");
  }
  const trimmed = raw.trim();
  if (!trimmed || raw.includes("\0") || raw.startsWith("/")) {
    throw new Error("文件路径不合法。");
  }
  if (raw.split("/").some((segment) => segment === "..")) {
    throw new Error("文件路径不能包含上级目录跳转。");
  }
  return raw;
}

function validatePathList(paths?: readonly string[]): string[] {
  if (!paths || paths.length === 0) {
    throw new Error("请选择要操作的文件。");
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of paths) {
    const validated = validateRepoRelativePath(item);
    if (!seen.has(validated)) {
      seen.add(validated);
      unique.push(validated);
    }
  }
  return unique;
}

function isUnmergedPair(x: string, y: string): boolean {
  return x === "U" || y === "U" || (x === "D" && y === "D") || (x === "A" && y === "A");
}

async function refExists(cwd: string, fullRef: string): Promise<boolean> {
  const res = await runGit(cwd, ["show-ref", "--verify", "--quiet", fullRef]);
  return res.exitCode === 0;
}

async function commitExists(cwd: string, rev: string): Promise<boolean> {
  const res = await runGit(cwd, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);
  return res.exitCode === 0;
}

async function listRemoteNames(cwd: string): Promise<string[]> {
  const res = await runGit(cwd, ["remote"]);
  if (res.exitCode !== 0) return [];
  return res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
}

async function resolveDefaultRemote(cwd: string, explicitRemote?: string): Promise<string> {
  const remotes = await listRemoteNames(cwd);
  if (explicitRemote?.trim()) {
    const name = validateSafeRefToken(explicitRemote, "远程仓库名");
    if (!remotes.includes(name)) {
      throw new Error(`远程仓库「${name}」不存在。`);
    }
    return name;
  }
  if (remotes.includes("origin")) return "origin";
  if (remotes.length === 1 && remotes[0]) return remotes[0];
  if (remotes.length === 0) {
    throw new Error("当前仓库尚未配置任何远程仓库。");
  }
  throw new Error("当前仓库配置了多个远程仓库，请指定要操作的远端。");
}

function splitRemoteShortName(
  remoteFullName: string,
  remoteNames: readonly string[],
): { remote: string; shortName: string } {
  for (const remote of remoteNames) {
    if (remoteFullName.startsWith(`${remote}/`)) {
      return {
        remote,
        shortName: remoteFullName.slice(remote.length + 1),
      };
    }
  }
  const slashIndex = remoteFullName.indexOf("/");
  if (slashIndex <= 0) {
    return { remote: "", shortName: remoteFullName };
  }
  return {
    remote: remoteFullName.slice(0, slashIndex),
    shortName: remoteFullName.slice(slashIndex + 1),
  };
}

async function getCurrentBranch(cwd: string): Promise<string | null> {
  const res = await runGit(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]);
  return res.exitCode === 0 ? res.stdout.trim() || null : null;
}

async function detectOperationState(root: string): Promise<GitOperationState | undefined> {
  const res = await runGit(root, [
    "rev-parse",
    "--git-path",
    "MERGE_HEAD",
    "--git-path",
    "rebase-merge",
    "--git-path",
    "rebase-apply",
    "--git-path",
    "CHERRY_PICK_HEAD",
    "--git-path",
    "REVERT_HEAD",
  ]);
  if (res.exitCode !== 0) return undefined;
  const [mergeHead = "", rebaseMerge = "", rebaseApply = "", cherryPickHead = "", revertHead = ""] =
    res.stdout.trim().split(/\r?\n/);
  const checks = await Promise.all([
    rebaseMerge ? pathExists(resolve(root, rebaseMerge.trim())) : Promise.resolve(false),
    rebaseApply ? pathExists(resolve(root, rebaseApply.trim())) : Promise.resolve(false),
    mergeHead ? pathExists(resolve(root, mergeHead.trim())) : Promise.resolve(false),
    cherryPickHead ? pathExists(resolve(root, cherryPickHead.trim())) : Promise.resolve(false),
    revertHead ? pathExists(resolve(root, revertHead.trim())) : Promise.resolve(false),
  ]);
  if (checks[0] || checks[1]) return "rebase";
  if (checks[2]) return "merge";
  if (checks[3]) return "cherry-pick";
  if (checks[4]) return "revert";
  return undefined;
}

async function hasUnmergedFiles(root: string): Promise<boolean> {
  const statusRes = await runGit(root, ["status", "--porcelain=v1", "-z", "-uall"]);
  if (statusRes.exitCode !== 0) return false;
  const tokens = statusRes.stdout.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    if (!entry || entry.length < 4) continue;
    const x = entry[0] ?? " ";
    const y = entry[1] ?? " ";
    if (isUnmergedPair(x, y)) return true;
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      i += 1;
    }
  }
  return false;
}

function outputHasConflictMarker(res: GitExecResult): boolean {
  const combined = `${res.stdout}\n${res.stderr}`;
  return (
    /^\s*CONFLICT\b/m.test(combined) ||
    combined.includes("Automatic merge failed") ||
    combined.includes("Merge conflict in")
  );
}

function formatGitOpError(res: GitExecResult, fallback: string): string {
  const raw = `${res.stderr}\n${res.stdout}`;
  const lower = raw.toLowerCase();

  if (lower.includes("non-fast-forward") || lower.includes("fetch first")) {
    return "远端存在更新的提交，推送被拒绝，请先拉取更新后再推送。";
  }
  if (lower.includes("failed to push some refs")) {
    return "推送失败：远端分支可能有新提交或触发了保护规则。";
  }
  if (lower.includes("no tracking information") || lower.includes("no upstream branch")) {
    return "当前分支尚未关联远端上游分支，请先发布或指定远程仓库。";
  }
  if (
    lower.includes("could not resolve host") ||
    lower.includes("unable to access") ||
    lower.includes("connection refused") ||
    lower.includes("operation timed out")
  ) {
    return "无法连接远程仓库，请检查网络状态或远程仓库地址。";
  }
  if (
    lower.includes("authentication failed") ||
    lower.includes("permission denied") ||
    lower.includes("could not read username") ||
    lower.includes("repository not found")
  ) {
    return "远程仓库访问被拒绝，请检查认证凭据或仓库权限。";
  }
  if (
    lower.includes("local changes to the following files would be overwritten") ||
    lower.includes("your local changes to the following files") ||
    lower.includes("cannot rebase: you have unstaged changes") ||
    lower.includes("cannot pull with rebase: you have unstaged changes") ||
    lower.includes("uncommitted changes")
  ) {
    return "工作区存在未提交的改动，请先提交、暂存或储藏后再执行此操作。";
  }
  if (lower.includes("untracked working tree files would be overwritten")) {
    return "工作区有未跟踪的文件会被操作覆盖，请先处理后再重试。";
  }
  if (lower.includes("needs merge") || lower.includes("unmerged")) {
    return "当前存在未解决的冲突文件，请先处理并暂存后再操作。";
  }
  if (lower.includes("nothing to commit")) {
    return "没有需要提交的改动。";
  }
  if (lower.includes("not possible to fast-forward")) {
    return "本地分支与远端已分叉，无法仅快进更新，请改用合并或变基方式拉取。";
  }
  if (lower.includes("already exists")) {
    return "目标名称已存在，请换一个名称。";
  }

  const firstLine = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
    ?.replace(/^(?:fatal|error|hint):\s*/i, "");
  return firstLine ? `${fallback}：${firstLine}` : `${fallback}，请稍后重试。`;
}

async function resolveBranchUpstream(
  root: string,
  branchName: string,
): Promise<{ remote: string; remoteBranch: string } | null> {
  const [remoteRes, mergeRes] = await Promise.all([
    runGit(root, ["config", "--get", `branch.${branchName}.remote`]),
    runGit(root, ["config", "--get", `branch.${branchName}.merge`]),
  ]);
  const remote = remoteRes.exitCode === 0 ? remoteRes.stdout.trim() : "";
  const mergeRef = mergeRes.exitCode === 0 ? mergeRes.stdout.trim() : "";
  if (remote && mergeRef) {
    const short = mergeRef.startsWith("refs/heads/")
      ? mergeRef.slice("refs/heads/".length)
      : mergeRef;
    return { remote, remoteBranch: short };
  }
  return null;
}

/** 从远程仓库拉取最新引用（Fetch）。 */
export async function gitFetch(
  cwd: string,
  input: GitFetchInput = {},
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const prune = input.prune !== false;
  const remotes = await listRemoteNames(root);
  if (remotes.length === 0) {
    throw new Error("当前仓库尚未配置任何远程仓库。");
  }

  let args: string[];
  let label: string;
  if (input.remote?.trim()) {
    const remote = await resolveDefaultRemote(root, input.remote);
    args = ["fetch", "--tags", ...(prune ? ["--prune", "--prune-tags"] : []), remote];
    label = `已从 ${remote} 获取最新引用`;
  } else {
    args = ["fetch", "--all", "--tags", ...(prune ? ["--prune", "--prune-tags"] : [])];
    label = "已从远端获取全部最新引用";
  }

  const res = await runGit(root, args, GIT_NETWORK_TIMEOUT_MS);
  if (res.exitCode !== 0) {
    throw new Error(formatGitOpError(res, "获取远端引用失败"));
  }
  return { message: label };
}

/** 从上游或指定远端拉取并更新当前分支（Pull）。 */
export async function gitPull(
  cwd: string,
  input: GitPullInput = {},
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const currentBranch = await getCurrentBranch(root);
  if (!currentBranch) {
    throw new Error("当前处于游离 HEAD，请先切换到本地分支后再拉取。");
  }

  const remoteArg = input.remote?.trim()
    ? await resolveDefaultRemote(root, input.remote)
    : undefined;
  const branchArg = input.branch?.trim() ? validateGitBranchName(input.branch) : undefined;

  if (!remoteArg && !branchArg) {
    const upstream = await resolveBranchUpstream(root, currentBranch);
    if (!upstream) {
      throw new Error(`分支「${currentBranch}」尚未关联远端上游分支，无法直接拉取。`);
    }
  }

  const modeFlags =
    input.mode === "rebase"
      ? ["--rebase"]
      : input.mode === "ff-only"
        ? ["--ff-only"]
        : input.mode === "merge"
          ? ["--no-rebase"]
          : [];

  const args = [
    "pull",
    ...modeFlags,
    ...(remoteArg ? [remoteArg] : []),
    ...(branchArg ? [branchArg] : []),
  ];

  const res = await runGit(root, args, GIT_NETWORK_TIMEOUT_MS);
  if (res.exitCode !== 0) {
    const [opState, hasConflicts] = await Promise.all([
      detectOperationState(root),
      hasUnmergedFiles(root),
    ]);
    if (opState || hasConflicts || outputHasConflictMarker(res)) {
      return {
        message: `拉取更新「${currentBranch}」时发生冲突，请在工作区解决冲突后继续`,
        conflicts: true,
        branch: currentBranch,
      };
    }
    throw new Error(formatGitOpError(res, "拉取更新失败"));
  }

  if (res.stdout.includes("Already up to date")) {
    return { message: `分支「${currentBranch}」已是最新`, branch: currentBranch };
  }
  return { message: `已拉取并更新分支「${currentBranch}」`, branch: currentBranch };
}

/** 推送分支或标签到远端（Push）。 */
export async function gitPush(
  cwd: string,
  input: GitPushInput = {},
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);

  if (input.tags) {
    const remote = await resolveDefaultRemote(root, input.remote);
    const res = await runGit(root, ["push", remote, "--tags"], GIT_NETWORK_TIMEOUT_MS);
    if (res.exitCode !== 0) {
      throw new Error(formatGitOpError(res, "推送标签失败"));
    }
    return { message: `已将所有标签推送到 ${remote}` };
  }

  let targetBranch: string;
  if (input.branch?.trim()) {
    targetBranch = validateGitBranchName(input.branch);
    if (!(await refExists(root, `refs/heads/${targetBranch}`))) {
      throw new Error(`本地分支「${targetBranch}」不存在。`);
    }
  } else {
    const currentBranch = await getCurrentBranch(root);
    if (!currentBranch) {
      throw new Error("当前处于游离 HEAD，请先切换到本地分支或新建分支后再推送。");
    }
    if (!(await refExists(root, `refs/heads/${currentBranch}`))) {
      throw new Error("当前分支还没有任何提交，无法推送。");
    }
    targetBranch = currentBranch;
  }

  const upstream = await resolveBranchUpstream(root, targetBranch);
  const remote = input.remote?.trim()
    ? await resolveDefaultRemote(root, input.remote)
    : upstream?.remote
      ? upstream.remote
      : await resolveDefaultRemote(root);

  const setUpstream = input.setUpstream ?? !upstream;
  const remoteBranch =
    !input.remote?.trim() && upstream?.remoteBranch ? upstream.remoteBranch : targetBranch;
  const refspec = `refs/heads/${targetBranch}:refs/heads/${remoteBranch}`;

  const args = [
    "push",
    ...(setUpstream ? ["-u"] : []),
    ...(input.forceWithLease ? ["--force-with-lease"] : []),
    remote,
    refspec,
  ];

  const res = await runGit(root, args, GIT_NETWORK_TIMEOUT_MS);
  if (res.exitCode !== 0) {
    throw new Error(formatGitOpError(res, `推送分支「${targetBranch}」失败`));
  }

  const combined = `${res.stdout}\n${res.stderr}`;
  if (combined.includes("Everything up-to-date")) {
    return { message: `分支「${targetBranch}」已是最新，无需推送`, branch: targetBranch };
  }
  return {
    message: setUpstream
      ? `已将分支「${targetBranch}」推送到 ${remote} 并设为上游跟踪`
      : `已将分支「${targetBranch}」推送到 ${remote}`,
    branch: targetBranch,
  };
}

/** 更新本地分支：当前分支执行 pull；非当前分支从远端获取并用原子快进同步。 */
export async function gitUpdateBranch(
  cwd: string,
  input: GitUpdateBranchInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const name = validateGitBranchName(input.name);
  const localRef = `refs/heads/${name}`;
  if (!(await refExists(root, localRef))) {
    throw new Error(`本地分支「${name}」不存在。`);
  }

  const currentBranch = await getCurrentBranch(root);
  if (currentBranch === name) {
    return gitPull(root, { ...(input.mode ? { mode: input.mode } : {}) });
  }

  // 非当前分支若在其他 worktree 检出，不能直接在外部强改引用。
  const wtRes = await runGit(root, ["for-each-ref", "--format=%(worktreepath)", localRef]);
  if (wtRes.exitCode === 0 && wtRes.stdout.trim().length > 0) {
    throw new Error(`分支「${name}」已在其他 worktree 中检出，请前往对应目录更新。`);
  }

  let upstream = await resolveBranchUpstream(root, name);
  if (!upstream) {
    const remotes = await listRemoteNames(root);
    const orderedRemotes = remotes.includes("origin")
      ? ["origin", ...remotes.filter((item) => item !== "origin")]
      : remotes;
    for (const candidateRemote of orderedRemotes) {
      if (await refExists(root, `refs/remotes/${candidateRemote}/${name}`)) {
        upstream = { remote: candidateRemote, remoteBranch: name };
        break;
      }
    }
  }

  if (!upstream) {
    throw new Error(`分支「${name}」未关联远端分支，无法拉取更新。`);
  }

  const remoteTrackingRef = `refs/remotes/${upstream.remote}/${upstream.remoteBranch}`;
  const fetchRes = await runGit(
    root,
    ["fetch", upstream.remote, `refs/heads/${upstream.remoteBranch}:${remoteTrackingRef}`],
    GIT_NETWORK_TIMEOUT_MS,
  );
  if (fetchRes.exitCode !== 0) {
    if (fetchRes.stderr.toLowerCase().includes("couldn't find remote ref")) {
      throw new Error(`远端分支「${upstream.remote}/${upstream.remoteBranch}」已不存在。`);
    }
    throw new Error(
      formatGitOpError(fetchRes, `获取远端分支「${upstream.remote}/${upstream.remoteBranch}」失败`),
    );
  }

  const [localShaRes, remoteShaRes] = await Promise.all([
    runGit(root, ["rev-parse", localRef]),
    runGit(root, ["rev-parse", remoteTrackingRef]),
  ]);
  if (localShaRes.exitCode !== 0 || remoteShaRes.exitCode !== 0) {
    throw new Error(`无法解析分支「${name}」或其远端分支提交位置。`);
  }

  const localSha = localShaRes.stdout.trim();
  const remoteSha = remoteShaRes.stdout.trim();
  if (localSha === remoteSha) {
    return { message: `分支「${name}」已是最新`, branch: name };
  }

  const remoteIsAncestorOfLocal = await runGit(root, [
    "merge-base",
    "--is-ancestor",
    remoteSha,
    localSha,
  ]);
  if (remoteIsAncestorOfLocal.exitCode === 0) {
    return { message: `分支「${name}」本地领先远端，无需拉取更新`, branch: name };
  }

  const localIsAncestorOfRemote = await runGit(root, [
    "merge-base",
    "--is-ancestor",
    localSha,
    remoteSha,
  ]);
  if (localIsAncestorOfRemote.exitCode !== 0) {
    throw new Error(
      `分支「${name}」与远端「${upstream.remote}/${upstream.remoteBranch}」存在本地分叉，请先切换到该分支再拉取或变基。`,
    );
  }

  const ffRes = await runGit(root, ["fetch", ".", `${remoteTrackingRef}:${localRef}`]);
  if (ffRes.exitCode !== 0) {
    throw new Error(formatGitOpError(ffRes, `快进更新分支「${name}」失败`));
  }

  return { message: `已快进更新分支「${name}」`, branch: name };
}

/** 删除本地分支（可选强删与同步删除远端分支）或直接删除远端分支。 */
export async function gitDeleteBranch(
  cwd: string,
  input: GitDeleteBranchInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);

  if (input.kind === "remote") {
    const remoteNames = await listRemoteNames(root);
    const trimmed = validateSafeRefToken(input.name, "远端分支名称");
    let remote = input.remote?.trim();
    let shortName = trimmed;
    if (!remote) {
      const parsed = splitRemoteShortName(trimmed, remoteNames);
      remote = parsed.remote;
      shortName = parsed.shortName;
    } else if (trimmed.startsWith(`${remote}/`)) {
      shortName = trimmed.slice(remote.length + 1);
    }
    const targetRemote = await resolveDefaultRemote(root, remote);
    const validatedShort = validateGitBranchName(shortName);

    const res = await runGit(
      root,
      ["push", targetRemote, "--delete", `refs/heads/${validatedShort}`],
      GIT_NETWORK_TIMEOUT_MS,
    );
    if (res.exitCode !== 0) {
      throw new Error(
        formatGitOpError(res, `删除远端分支「${targetRemote}/${validatedShort}」失败`),
      );
    }
    return {
      message: `已删除远端分支「${targetRemote}/${validatedShort}」`,
      branch: `${targetRemote}/${validatedShort}`,
    };
  }

  const name = validateGitBranchName(input.name);
  const localRef = `refs/heads/${name}`;
  if (!(await refExists(root, localRef))) {
    throw new Error(`本地分支「${name}」不存在。`);
  }

  const currentBranch = await getCurrentBranch(root);
  if (currentBranch === name) {
    throw new Error(`不能删除当前正在检出的分支「${name}」，请先切换到其他分支。`);
  }

  const wtRes = await runGit(root, ["for-each-ref", "--format=%(worktreepath)", localRef]);
  if (wtRes.exitCode === 0 && wtRes.stdout.trim().length > 0) {
    throw new Error(`分支「${name}」已在其他 worktree 中检出，无法直接删除。`);
  }

  const upstream = input.deleteRemote ? await resolveBranchUpstream(root, name) : null;

  const delRes = await runGit(root, ["branch", input.force ? "-D" : "-d", name]);
  if (delRes.exitCode !== 0) {
    const lower = delRes.stderr.toLowerCase();
    if (lower.includes("not fully merged")) {
      throw new Error(`分支「${name}」尚未合并，如需强行删除请勾选「强制删除（-D）」。`);
    }
    throw new Error(formatGitOpError(delRes, `删除分支「${name}」失败`));
  }

  if (input.deleteRemote) {
    const targetRemote = input.remote?.trim() || upstream?.remote;
    const targetRemoteBranch = upstream?.remoteBranch || name;
    if (targetRemote) {
      const remoteRes = await runGit(
        root,
        ["push", targetRemote, "--delete", `refs/heads/${targetRemoteBranch}`],
        GIT_NETWORK_TIMEOUT_MS,
      );
      if (remoteRes.exitCode !== 0) {
        throw new Error(
          `本地分支「${name}」已删除，但删除远端分支「${targetRemote}/${targetRemoteBranch}」失败：${formatGitOpError(remoteRes, "删除远端失败")}`,
        );
      }
      return {
        message: `已删除本地分支「${name}」及远端分支「${targetRemote}/${targetRemoteBranch}」`,
        branch: name,
      };
    }
  }

  return { message: `已删除本地分支「${name}」`, branch: name };
}

/** 重命名本地分支。 */
export async function gitRenameBranch(
  cwd: string,
  input: GitRenameBranchInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const oldName = validateGitBranchName(input.oldName);
  const newName = validateGitBranchName(input.newName);
  if (oldName === newName) {
    return { message: `分支名称未变化（${newName}）`, branch: newName };
  }

  const formatCheck = await runGit(root, ["check-ref-format", "--branch", newName]);
  if (formatCheck.exitCode !== 0) {
    throw new Error("新分支名称不合法，请检查后重试。");
  }
  if (!(await refExists(root, `refs/heads/${oldName}`))) {
    throw new Error(`本地分支「${oldName}」不存在。`);
  }
  if (await refExists(root, `refs/heads/${newName}`)) {
    throw new Error(`分支「${newName}」已存在，请换一个名称。`);
  }

  const res = await runGit(root, ["branch", "-m", oldName, newName]);
  if (res.exitCode !== 0) {
    throw new Error(formatGitOpError(res, `重命名分支「${oldName}」失败`));
  }
  return { message: `已将分支「${oldName}」重命名为「${newName}」`, branch: newName };
}

/** 将指定分支或引用合并到当前分支。 */
export async function gitMerge(cwd: string, input: GitMergeInput): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const ref = validateSafeRefToken(input.ref, "合并引用");
  if (!(await commitExists(root, "HEAD"))) {
    throw new Error("当前分支还没有任何提交，请先完成首次提交后再合并。");
  }
  if (!(await commitExists(root, ref))) {
    throw new Error(`找不到要合并的分支或引用「${ref}」。`);
  }

  const args = ["merge", ...(input.noFf ? ["--no-ff"] : []), "--no-edit", ref];
  const res = await runGit(root, args);
  if (res.exitCode !== 0) {
    const [opState, hasConflicts] = await Promise.all([
      detectOperationState(root),
      hasUnmergedFiles(root),
    ]);
    if (opState === "merge" || hasConflicts || outputHasConflictMarker(res)) {
      return {
        message: `合并「${ref}」时发生冲突，请在工作区解决冲突后继续合并`,
        conflicts: true,
      };
    }
    throw new Error(formatGitOpError(res, `合并「${ref}」失败`));
  }

  if (res.stdout.includes("Already up to date")) {
    return { message: `当前分支已包含「${ref}」的全部改动，无需合并` };
  }
  return { message: `已将「${ref}」合并到当前分支` };
}

/** 将当前分支变基到指定目标分支或引用。 */
export async function gitRebase(
  cwd: string,
  input: GitRebaseInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const onto = validateSafeRefToken(input.onto, "变基目标");
  if (!(await commitExists(root, "HEAD"))) {
    throw new Error("当前分支还没有任何提交，无法执行变基。");
  }
  if (!(await commitExists(root, onto))) {
    throw new Error(`找不到变基目标「${onto}」。`);
  }

  const res = await runGit(root, ["rebase", onto]);
  if (res.exitCode !== 0) {
    const [opState, hasConflicts] = await Promise.all([
      detectOperationState(root),
      hasUnmergedFiles(root),
    ]);
    if (opState === "rebase" || hasConflicts || outputHasConflictMarker(res)) {
      return {
        message: `变基到「${onto}」时遇到冲突，请解决冲突并暂存后继续`,
        conflicts: true,
      };
    }
    throw new Error(formatGitOpError(res, `变基到「${onto}」失败`));
  }

  if (res.stdout.includes("is up to date")) {
    return { message: `当前分支已是「${onto}」的最新基线，无需变基` };
  }
  return { message: `已将当前分支变基到「${onto}」` };
}

/** 继续、跳过或中止正在进行的合并/变基/拣选/撤销。 */
export async function gitOperation(
  cwd: string,
  input: GitOperationContinueInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const op = await detectOperationState(root);
  if (!op) {
    throw new Error("当前没有正在进行的合并、变基、拣选或撤销操作。");
  }
  if (input.action === "skip" && op !== "rebase") {
    throw new Error("仅变基（rebase）操作支持跳过当前提交。");
  }

  const opLabel: Record<GitOperationState, string> = {
    merge: "合并",
    rebase: "变基",
    "cherry-pick": "拣选",
    revert: "撤销",
  };

  if (input.action === "continue" && (await hasUnmergedFiles(root))) {
    throw new Error("仍有未解决的冲突文件，请先解决冲突并点击暂存（标记已解决）后再继续。");
  }

  const res = await runGit(root, [op, `--${input.action}`]);
  if (res.exitCode !== 0) {
    if (input.action === "continue") {
      const [stillOp, hasConflicts] = await Promise.all([
        detectOperationState(root),
        hasUnmergedFiles(root),
      ]);
      if (stillOp === "rebase" && (hasConflicts || outputHasConflictMarker(res))) {
        return {
          message: "继续变基时后续提交遇到新的冲突，请解决冲突并暂存后再次继续",
          conflicts: true,
        };
      }
    }
    throw new Error(
      formatGitOpError(
        res,
        `${input.action === "abort" ? "中止" : input.action === "skip" ? "跳过" : "继续"}${opLabel[op]}失败`,
      ),
    );
  }

  if (input.action === "abort") {
    return { message: `已中止${opLabel[op]}并恢复到之前状态` };
  }
  if (input.action === "skip") {
    const nextOp = await detectOperationState(root);
    const hasConflicts = await hasUnmergedFiles(root);
    if (nextOp && (hasConflicts || outputHasConflictMarker(res))) {
      return {
        message: "已跳过当前提交，后续提交仍有冲突需要解决",
        conflicts: true,
      };
    }
    return { message: "已跳过当前提交并继续完成变基" };
  }
  return { message: `已完成${opLabel[op]}` };
}

/** 暂存工作区指定文件或全部改动。 */
export async function gitStage(cwd: string, input: GitStageInput): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const args = input.all ? ["add", "-A"] : ["add", "-A", "--", ...validatePathList(input.paths)];

  const res = await runGit(root, args);
  if (res.exitCode !== 0) {
    throw new Error(formatGitOpError(res, "暂存文件失败"));
  }
  return {
    message: input.all ? "已暂存全部工作区改动" : `已暂存 ${input.paths?.length ?? 0} 个文件`,
  };
}

/** 取消暂存指定文件或全部已暂存改动（兼容尚未首次提交的仓库）。 */
export async function gitUnstage(
  cwd: string,
  input: GitUnstageInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const hasHead = await commitExists(root, "HEAD");
  const paths = input.all ? undefined : validatePathList(input.paths);

  const args = hasHead
    ? paths
      ? ["reset", "-q", "HEAD", "--", ...paths]
      : ["reset", "-q", "HEAD"]
    : paths
      ? ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", ...paths]
      : ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "."];

  const res = await runGit(root, args);
  if (res.exitCode !== 0) {
    throw new Error(formatGitOpError(res, "取消暂存失败"));
  }
  return {
    message: input.all ? "已取消暂存全部改动" : `已取消暂存 ${paths?.length ?? 0} 个文件`,
  };
}

/** 丢弃工作区指定文件或全部未暂存改动（谨慎：不可恢复）。 */
export async function gitDiscard(
  cwd: string,
  input: GitDiscardInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const statusRes = await runGit(root, ["status", "--porcelain=v1", "-z", "-uall"]);
  if (statusRes.exitCode !== 0) {
    throw new Error(formatGitOpError(statusRes, "读取工作区状态失败"));
  }

  const statusByPath = new Map<string, { x: string; y: string }>();
  const tokens = statusRes.stdout.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    if (!entry || entry.length < 4) continue;
    const x = entry[0] ?? " ";
    const y = entry[1] ?? " ";
    const filePath = entry.slice(3);
    if (!filePath) continue;
    statusByPath.set(filePath, { x, y });
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      i += 1;
    }
  }

  const targetPaths = input.all ? [...statusByPath.keys()] : validatePathList(input.paths);

  const untrackedToClean: string[] = [];
  const trackedToRestore: string[] = [];

  for (const filePath of targetPaths) {
    const st = statusByPath.get(filePath);
    if (!st) continue;
    if (st.x === "?" && st.y === "?") {
      if (!input.all || input.includeUntracked) {
        untrackedToClean.push(filePath);
      }
      continue;
    }
    if (st.y !== " " || isUnmergedPair(st.x, st.y)) {
      trackedToRestore.push(filePath);
    }
  }

  if (trackedToRestore.length > 0) {
    const res = await runGit(root, ["checkout", "--", ...trackedToRestore]);
    if (res.exitCode !== 0) {
      throw new Error(formatGitOpError(res, "丢弃已跟踪文件改动失败"));
    }
  }

  if (untrackedToClean.length > 0) {
    const res = await runGit(root, ["clean", "-fd", "--", ...untrackedToClean]);
    if (res.exitCode !== 0) {
      throw new Error(formatGitOpError(res, "删除未跟踪文件失败"));
    }
  }

  const affected = trackedToRestore.length + untrackedToClean.length;
  if (affected === 0) {
    return { message: "没有可丢弃的未暂存改动" };
  }
  return {
    message: input.all ? `已丢弃 ${affected} 个未暂存改动` : `已丢弃 ${affected} 个文件的改动`,
  };
}

/** 创建提交（支持 Amend 修订、自动暂存全部以及提交后立即推送）。 */
export async function gitCommit(
  cwd: string,
  input: GitCommitInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const message = input.message.trim();
  if (!message) {
    throw new Error("请输入提交说明。");
  }

  if (input.amend && !(await commitExists(root, "HEAD"))) {
    throw new Error("当前分支还没有任何提交，无法修订（Amend）上次提交。");
  }

  if (input.stageAll) {
    await gitStage(root, { all: true });
  }

  if (!input.amend) {
    // 非修订提交时必须有已暂存内容（或初始提交的暂存内容）。
    const hasHead = await commitExists(root, "HEAD");
    if (hasHead) {
      const stagedCheck = await runGit(root, ["diff", "--cached", "--quiet"]);
      if (stagedCheck.exitCode === 0) {
        throw new Error(
          input.stageAll ? "工作区没有可提交的改动。" : "暂存区为空，请先暂存要提交的文件。",
        );
      }
    } else {
      const lsRes = await runGit(root, ["ls-files", "--cached"]);
      if (lsRes.exitCode !== 0 || !lsRes.stdout.trim()) {
        throw new Error(
          input.stageAll ? "工作区没有可提交的改动。" : "暂存区为空，请先暂存要提交的文件。",
        );
      }
    }
  }

  const args = ["commit", ...(input.amend ? ["--amend"] : []), "-m", message];
  const res = await runGit(root, args);
  if (res.exitCode !== 0) {
    throw new Error(formatGitOpError(res, input.amend ? "修订提交失败" : "创建提交失败"));
  }

  const shaRes = await runGit(root, ["rev-parse", "--short", "HEAD"]);
  const sha = shaRes.exitCode === 0 ? shaRes.stdout.trim() : undefined;

  if (input.push) {
    try {
      await gitPush(root, { forceWithLease: Boolean(input.amend) });
      return {
        message: `${input.amend ? "已修订" : "已创建"}提交并推送到远端`,
        ...(sha ? { sha } : {}),
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`提交（${sha ?? "已创建"}）成功，但推送失败：${reason}`);
    }
  }

  return {
    message: input.amend ? `已修订提交（${sha ?? "HEAD"}）` : `已创建提交（${sha ?? "HEAD"}）`,
    ...(sha ? { sha } : {}),
  };
}

/** 针对单个历史提交执行检出、拣选、撤销或重置操作。 */
export async function gitCommitAction(
  cwd: string,
  input: GitCommitActionInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const sha = validateSha(input.sha);
  if (!(await commitExists(root, sha))) {
    throw new Error(`找不到提交「${sha}」。`);
  }
  const shortSha = sha.slice(0, 7);

  switch (input.action) {
    case "checkout": {
      const res = await runGit(root, ["switch", "--detach", sha]);
      if (res.exitCode !== 0) {
        throw new Error(formatGitOpError(res, `检出提交 ${shortSha} 失败`));
      }
      return { message: `已检出到提交 ${shortSha}（游离 HEAD）`, sha };
    }
    case "cherry-pick": {
      const res = await runGit(root, ["cherry-pick", sha]);
      if (res.exitCode !== 0) {
        const [opState, hasConflicts] = await Promise.all([
          detectOperationState(root),
          hasUnmergedFiles(root),
        ]);
        if (opState === "cherry-pick" || hasConflicts || outputHasConflictMarker(res)) {
          return {
            message: `拣选提交 ${shortSha} 存在冲突，请在工作区解决冲突后继续`,
            conflicts: true,
            sha,
          };
        }
        throw new Error(formatGitOpError(res, `拣选提交 ${shortSha} 失败`));
      }
      return { message: `已拣选提交 ${shortSha} 到当前分支`, sha };
    }
    case "revert": {
      // 合并提交有多个父提交，默认沿第 1 父提交方向生成回滚提交。
      const parentRes = await runGit(root, ["rev-list", "--parents", "-n", "1", sha]);
      const parentCount =
        parentRes.exitCode === 0
          ? Math.max(0, parentRes.stdout.trim().split(/\s+/).filter(Boolean).length - 1)
          : 1;
      const args = ["revert", "--no-edit", ...(parentCount > 1 ? ["-m", "1"] : []), sha];
      const res = await runGit(root, args);
      if (res.exitCode !== 0) {
        const [opState, hasConflicts] = await Promise.all([
          detectOperationState(root),
          hasUnmergedFiles(root),
        ]);
        if (opState === "revert" || hasConflicts || outputHasConflictMarker(res)) {
          return {
            message: `撤销提交 ${shortSha} 存在冲突，请在工作区解决冲突后继续`,
            conflicts: true,
            sha,
          };
        }
        throw new Error(formatGitOpError(res, `撤销提交 ${shortSha} 失败`));
      }
      return { message: `已生成撤销提交 ${shortSha} 的新提交`, sha };
    }
    case "reset": {
      const res = await runGit(root, ["reset", `--${input.mode}`, sha]);
      if (res.exitCode !== 0) {
        throw new Error(formatGitOpError(res, `重置到提交 ${shortSha} 失败`));
      }
      const modeLabel = input.mode === "soft" ? "Soft" : input.mode === "mixed" ? "Mixed" : "Hard";
      return { message: `已将当前分支重置（${modeLabel}）到 ${shortSha}`, sha };
    }
  }
}

/** 创建、推送或删除标签。 */
export async function gitTagAction(
  cwd: string,
  input: GitTagActionInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const name = validateSafeRefToken(input.name, "标签名称");
  if (name === "HEAD" || name === "@") {
    throw new Error("不能使用保留名称作为标签名。");
  }
  const formatCheck = await runGit(root, ["check-ref-format", `refs/tags/${name}`]);
  if (formatCheck.exitCode !== 0) {
    throw new Error("标签名称不合法，请检查后重试。");
  }

  switch (input.action) {
    case "create": {
      if (await refExists(root, `refs/tags/${name}`)) {
        throw new Error(`标签「${name}」已存在。`);
      }
      const target = input.target?.trim() ? validateSafeRefToken(input.target, "目标提交") : "HEAD";
      if (!(await commitExists(root, target))) {
        throw new Error(`找不到目标提交「${target}」。`);
      }
      const note = input.message?.trim();
      const args = note
        ? ["tag", "-a", name, "-m", note, target]
        : ["tag", name, ...(input.target?.trim() ? [target] : [])];
      const res = await runGit(root, args);
      if (res.exitCode !== 0) {
        throw new Error(formatGitOpError(res, `创建标签「${name}」失败`));
      }
      if (input.push) {
        try {
          const remote = await resolveDefaultRemote(root);
          const pushRes = await runGit(
            root,
            ["push", remote, `refs/tags/${name}`],
            GIT_NETWORK_TIMEOUT_MS,
          );
          if (pushRes.exitCode !== 0) {
            throw new Error(formatGitOpError(pushRes, "推送标签失败"));
          }
          return { message: `已创建标签「${name}」并推送到 ${remote}` };
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          throw new Error(`标签「${name}」已在本地创建，但推送失败：${reason}`);
        }
      }
      return { message: `已创建标签「${name}」` };
    }
    case "delete": {
      if (!(await refExists(root, `refs/tags/${name}`))) {
        throw new Error(`标签「${name}」不存在。`);
      }
      const delRes = await runGit(root, ["tag", "-d", name]);
      if (delRes.exitCode !== 0) {
        throw new Error(formatGitOpError(delRes, `删除标签「${name}」失败`));
      }
      if (input.deleteRemote) {
        const remote = await resolveDefaultRemote(root, input.remote);
        const pushRes = await runGit(
          root,
          ["push", remote, "--delete", `refs/tags/${name}`],
          GIT_NETWORK_TIMEOUT_MS,
        );
        if (pushRes.exitCode !== 0) {
          throw new Error(
            `本地标签「${name}」已删除，但删除远端标签失败：${formatGitOpError(pushRes, "删除远端标签失败")}`,
          );
        }
        return { message: `已删除本地与 ${remote} 上的标签「${name}」` };
      }
      return { message: `已删除本地标签「${name}」` };
    }
    case "push": {
      if (!(await refExists(root, `refs/tags/${name}`))) {
        throw new Error(`标签「${name}」不存在。`);
      }
      const remote = await resolveDefaultRemote(root, input.remote);
      const res = await runGit(root, ["push", remote, `refs/tags/${name}`], GIT_NETWORK_TIMEOUT_MS);
      if (res.exitCode !== 0) {
        throw new Error(formatGitOpError(res, `推送标签「${name}」失败`));
      }
      return { message: `已将标签「${name}」推送到 ${remote}` };
    }
  }
}

/** 储藏（Stash）保存、应用、弹出、转分支或删除。 */
export async function gitStashAction(
  cwd: string,
  input: GitStashActionInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);

  if (input.action === "save") {
    if (!(await commitExists(root, "HEAD"))) {
      throw new Error("当前仓库还没有任何提交，无法创建储藏。");
    }
    const note = input.message?.trim();
    const args = [
      "stash",
      "push",
      ...(input.includeUntracked ? ["-u"] : []),
      ...(note ? ["-m", note] : []),
    ];
    const res = await runGit(root, args);
    if (res.exitCode !== 0) {
      throw new Error(formatGitOpError(res, "储藏工作区改动失败"));
    }
    if (res.stdout.includes("No local changes to save")) {
      throw new Error("当前工作区没有可储藏的改动。");
    }
    return { message: note ? `已储藏工作区改动：${note}` : "已储藏当前工作区改动" };
  }

  const ref = validateStashRef(input.ref);
  const check = await runGit(root, ["rev-parse", "--verify", "--quiet", ref]);
  if (check.exitCode !== 0) {
    throw new Error(`找不到储藏条目「${ref}」。`);
  }

  if (input.action === "drop") {
    const res = await runGit(root, ["stash", "drop", ref]);
    if (res.exitCode !== 0) {
      throw new Error(formatGitOpError(res, `删除储藏「${ref}」失败`));
    }
    return { message: `已删除储藏「${ref}」` };
  }

  if (input.action === "branch") {
    const branchName = validateGitBranchName(input.branchName);
    if (await refExists(root, `refs/heads/${branchName}`)) {
      throw new Error(`分支「${branchName}」已存在，请换一个名称。`);
    }
    const res = await runGit(root, ["stash", "branch", branchName, ref]);
    if (res.exitCode !== 0) {
      throw new Error(formatGitOpError(res, `基于储藏创建分支「${branchName}」失败`));
    }
    return { message: `已从「${ref}」创建并切换到分支「${branchName}」`, branch: branchName };
  }

  const res = await runGit(root, ["stash", input.action, ref]);
  if (res.exitCode !== 0) {
    const hasConflicts = await hasUnmergedFiles(root);
    if (hasConflicts || outputHasConflictMarker(res)) {
      return {
        message: `${input.action === "pop" ? "弹出" : "应用"}储藏遇到冲突，请解决冲突后再处理（原储藏已保留）`,
        conflicts: true,
      };
    }
    throw new Error(
      formatGitOpError(res, `${input.action === "pop" ? "弹出" : "应用"}储藏「${ref}」失败`),
    );
  }
  return {
    message: input.action === "pop" ? `已弹出并应用「${ref}」` : `已应用「${ref}」到工作区`,
  };
}

/** 在指定目录创建独立 Git 工作树（Worktree），支持同时新建分支或复用未检出的本地分支。 */
export async function gitCreateWorktree(
  cwd: string,
  input: GitCreateWorktreeInput,
): Promise<GitActionMessageResult> {
  const root = await ensureGitRepo(cwd);
  const targetPath = assertAbsolute(input.path, "工作树目录");
  if (targetPath === root) {
    throw new Error("工作树目录不能与当前项目目录相同。");
  }
  if (await pathExists(targetPath)) {
    throw new Error("目标目录已存在，请换一个尚不存在的路径。");
  }

  const branch = validateGitBranchName(input.branch);
  const createBranch = input.createBranch !== false;

  if (createBranch) {
    if (!(await commitExists(root, "HEAD"))) {
      throw new Error("当前仓库还没有任何提交，请先完成首次提交后再创建工作树。");
    }
    const formatCheck = await runGit(root, ["check-ref-format", "--branch", branch]);
    if (formatCheck.exitCode !== 0) {
      throw new Error("分支名称不合法，请检查后重试。");
    }
    if (await refExists(root, `refs/heads/${branch}`)) {
      throw new Error(`分支「${branch}」已存在，请换一个名称或改为复用已有分支。`);
    }

    const args = ["worktree", "add"];
    const rawStart = input.startPoint?.trim();
    let resolvedStart: string | undefined;
    if (rawStart) {
      const safeStart = validateSafeRefToken(rawStart, "起始分支或提交");
      let isRemote = false;
      if (safeStart.startsWith("refs/remotes/")) {
        resolvedStart = safeStart;
        isRemote = true;
      } else if (safeStart.startsWith("refs/heads/") || safeStart.startsWith("refs/tags/")) {
        resolvedStart = safeStart;
      } else if (await refExists(root, `refs/heads/${safeStart}`)) {
        resolvedStart = `refs/heads/${safeStart}`;
      } else if (await refExists(root, `refs/remotes/${safeStart}`)) {
        resolvedStart = `refs/remotes/${safeStart}`;
        isRemote = true;
      } else if (await refExists(root, `refs/tags/${safeStart}`)) {
        resolvedStart = `refs/tags/${safeStart}`;
      } else if (/^[0-9a-f]{4,64}$/i.test(safeStart)) {
        resolvedStart = safeStart;
      } else {
        throw new Error(`起始分支或提交「${safeStart}」不存在。`);
      }

      if (!(await commitExists(root, resolvedStart))) {
        throw new Error(`起始引用「${safeStart}」未指向有效提交。`);
      }
      if (isRemote) {
        args.push("--no-track");
      }
    }

    args.push("-b", branch, targetPath);
    if (resolvedStart) {
      args.push(resolvedStart);
    }

    const res = await runGit(root, args);
    if (res.exitCode !== 0) {
      throw new Error(formatGitOpError(res, `创建工作树「${branch}」失败`));
    }
    return {
      message: `已创建工作树「${branch}」`,
      branch,
      path: targetPath,
    };
  }

  const localRef = `refs/heads/${branch}`;
  if (!(await refExists(root, localRef))) {
    throw new Error(`本地分支「${branch}」不存在。`);
  }
  const wtRes = await runGit(root, ["for-each-ref", "--format=%(worktreepath)", localRef]);
  if (wtRes.exitCode === 0 && wtRes.stdout.trim().length > 0) {
    throw new Error(`分支「${branch}」已在当前或其它工作树中检出，请选择其它分支或新建分支。`);
  }

  const res = await runGit(root, ["worktree", "add", targetPath, branch]);
  if (res.exitCode !== 0) {
    throw new Error(formatGitOpError(res, `创建工作树「${branch}」失败`));
  }
  return {
    message: `已创建工作树「${branch}」`,
    branch,
    path: targetPath,
  };
}
