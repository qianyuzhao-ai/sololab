/**
 * Coding 工作台使用的 Git 分支管理：列出、切换与新建分支。
 *
 * 单独放在这个模块里，不放宽 workspace-files.ts 里 gitExec 的只读白名单。
 * 所有写操作只走受控参数，分支名经过严格校验后再传给 git，防参数注入。
 */
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import type { AgentProjectGitMeta } from "../shared/agent.ts";
import type {
  GitBranchActionResult,
  GitBranchEntry,
  GitBranchesInfo,
  GitCreateBranchInput,
  GitExecResult,
  GitRemoteBranchEntry,
  GitSwitchBranchInput,
} from "../shared/api.ts";

const GIT_TIMEOUT_MS = 10_000;
const GIT_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_BRANCH_NAME_LENGTH = 255;

// 用来切分 git for-each-ref 的字段，避免分支名或路径里出现 Tab 时错位。
const FIELD_SEP = "\x1f";
const FOR_EACH_REF_FORMAT = [
  "%(refname)",
  "%(HEAD)",
  "%(symref)",
  "%(upstream:short)",
  "%(committerdate:unix)",
  "%(worktreepath)",
].join("%1f");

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
          reject(new Error("Git 命令执行超时"));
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

/**
 * 校验并规范化本地分支名。
 * 规则对齐 git-check-ref-format，同时明确拒绝以「-」开头，避免被当成命令参数。
 */
export function validateGitBranchName(raw: string): string {
  const name = raw.trim();
  if (!name) {
    throw new Error("请输入分支名称。");
  }
  if (name.length > MAX_BRANCH_NAME_LENGTH) {
    throw new Error("分支名称过长，请控制在 255 个字符以内。");
  }
  if (name.startsWith("-")) {
    throw new Error("分支名称不能以「-」开头。");
  }
  if (name === "HEAD" || name === "@") {
    throw new Error("不能使用保留名称作为分支名。");
  }
  if (name.startsWith("/") || name.endsWith("/")) {
    throw new Error("分支名称不能以「/」开头或结尾。");
  }
  if (name.startsWith(".") || name.endsWith(".")) {
    throw new Error("分支名称不能以「.」开头或结尾。");
  }
  if (name.includes("//")) {
    throw new Error("分支名称不能包含连续的「/」。");
  }
  if (name.includes("..")) {
    throw new Error("分支名称不能包含「..」。");
  }
  if (name.includes("@{")) {
    throw new Error("分支名称不能包含「@{」。");
  }
  if (hasControlOrForbiddenChars(name)) {
    throw new Error("分支名称不能包含空格或 ~ ^ : ? * [ \\ 等特殊字符。");
  }
  for (const segment of name.split("/")) {
    if (!segment || segment.startsWith(".") || segment.endsWith(".lock")) {
      throw new Error("分支名称的路径分段不能以「.」开头或以「.lock」结尾。");
    }
  }
  return name;
}

function validateRemoteBranchRef(raw: string): string {
  const ref = raw.trim();
  if (!ref) {
    throw new Error("请选择远端分支。");
  }
  if (ref.length > MAX_BRANCH_NAME_LENGTH * 2) {
    throw new Error("远端分支名称过长。");
  }
  if (ref.startsWith("-")) {
    throw new Error("远端分支名称不能以「-」开头。");
  }
  if (
    ref.includes("..") ||
    ref.includes("//") ||
    ref.includes("@{") ||
    hasControlOrForbiddenChars(ref)
  ) {
    throw new Error("远端分支名称不合法。");
  }
  return ref;
}

/** 把 Git 常见错误翻译成简短、可行动的中文提示。 */
export function formatGitBranchError(
  stderr: string,
  ctx: { action: "switch" | "create"; branch: string },
): string {
  const lower = stderr.toLowerCase();
  if (lower.includes("already exists")) {
    return `分支「${ctx.branch}」已存在，请换一个名称。`;
  }
  if (lower.includes("already used by worktree") || lower.includes("already checked out at")) {
    return `分支「${ctx.branch}」已在其他 worktree 中检出，无法在此切换。`;
  }
  if (lower.includes("local changes to the following files would be overwritten")) {
    return "当前工作区有未提交的改动，与目标分支冲突，请先提交或暂存后再切换。";
  }
  if (lower.includes("untracked working tree files would be overwritten")) {
    return "当前工作区有未跟踪的文件会被目标分支覆盖，请先处理后再切换。";
  }
  if (
    lower.includes("needs merge") ||
    lower.includes("resolve your current index") ||
    lower.includes("unmerged")
  ) {
    return "当前仓库存在未解决的合并冲突，请先处理后再切换分支。";
  }
  if (lower.includes("not a valid branch name")) {
    return "分支名称不合法，请检查后重试。";
  }

  const firstLine = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
    ?.replace(/^(?:fatal|error):\s*/i, "");
  const prefix = ctx.action === "create" ? "新建分支失败" : "切换分支失败";
  return firstLine ? `${prefix}：${firstLine}` : `${prefix}，请稍后重试。`;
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

function extractLocalNameFromRemoteRef(ref: string, remoteNames: readonly string[]): string {
  for (const remote of remoteNames) {
    if (ref.startsWith(`${remote}/`)) {
      return ref.slice(remote.length + 1);
    }
  }
  const slashIndex = ref.indexOf("/");
  return slashIndex > 0 ? ref.slice(slashIndex + 1) : "";
}

async function refExists(cwd: string, fullRef: string): Promise<boolean> {
  const res = await runGit(cwd, ["show-ref", "--verify", "--quiet", fullRef]);
  return res.exitCode === 0;
}

/** 列出当前项目的本地与远端分支；非 Git 目录返回 `isGitRepo: false`。 */
export async function gitListBranches(cwd: string): Promise<GitBranchesInfo> {
  const root = assertAbsolute(cwd, "工作目录");
  if (!(await isExistingDirectory(root))) {
    return {
      isGitRepo: false,
      current: null,
      detached: false,
      unborn: false,
      branches: [],
      remoteBranches: [],
    };
  }
  const repoCheck = await runGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (repoCheck.exitCode !== 0 || repoCheck.stdout.trim() !== "true") {
    return {
      isGitRepo: false,
      current: null,
      detached: false,
      unborn: false,
      branches: [],
      remoteBranches: [],
    };
  }

  const headSym = await runGit(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  let current: string | null = headSym.exitCode === 0 ? headSym.stdout.trim() || null : null;
  let detached = false;
  let detachedCommit: string | undefined;

  if (!current) {
    // HEAD 不是符号引用时，如果有提交就是游离 HEAD；连提交都没有则是空仓库异常状态。
    const rev = await runGit(root, ["rev-parse", "--short", "HEAD"]);
    if (rev.exitCode === 0) {
      detached = true;
      detachedCommit = rev.stdout.trim() || undefined;
    }
  }

  const [refsRes, remoteNames] = await Promise.all([
    runGit(root, [
      "for-each-ref",
      "--sort=-committerdate",
      `--format=${FOR_EACH_REF_FORMAT}`,
      "refs/heads",
      "refs/remotes",
    ]),
    listRemoteNames(root),
  ]);

  const localBranches: GitBranchEntry[] = [];
  const rawRemotes: GitRemoteBranchEntry[] = [];

  if (refsRes.exitCode === 0) {
    for (const line of refsRes.stdout.split(/\r?\n/)) {
      if (!line) continue;
      const [
        refname = "",
        headFlag = "",
        symref = "",
        upstreamRaw = "",
        dateRaw = "",
        worktreeRaw = "",
      ] = line.split(FIELD_SEP);

      const parsedDate = Number(dateRaw);
      const committerDate = Number.isFinite(parsedDate) && parsedDate > 0 ? parsedDate : undefined;

      if (refname.startsWith("refs/heads/")) {
        const name = refname.slice("refs/heads/".length);
        if (!name) continue;
        const isCurrent = headFlag === "*";
        if (isCurrent && !current && !detached) {
          current = name;
        }
        const upstream = upstreamRaw.trim() || undefined;
        const checkedOutElsewhere = !isCurrent && worktreeRaw.trim().length > 0;
        localBranches.push({
          name,
          current: isCurrent,
          ...(checkedOutElsewhere ? { checkedOutElsewhere: true } : {}),
          ...(upstream ? { upstream } : {}),
          ...(committerDate !== undefined ? { committerDate } : {}),
        });
      } else if (refname.startsWith("refs/remotes/")) {
        if (symref.trim().length > 0) continue;
        const ref = refname.slice("refs/remotes/".length);
        if (!ref || ref.endsWith("/HEAD")) continue;
        const localName = extractLocalNameFromRemoteRef(ref, remoteNames);
        if (!localName || localName === "HEAD") continue;
        rawRemotes.push({
          ref,
          name: localName,
          ...(committerDate !== undefined ? { committerDate } : {}),
        });
      }
    }
  }

  let unborn = false;
  if (!detached && current && !localBranches.some((entry) => entry.name === current)) {
    unborn = true;
    localBranches.unshift({ name: current, current: true });
  }

  // 把当前分支固定放在第一位，其余保留最近提交时间倒序。
  localBranches.sort((a, b) => Number(b.current) - Number(a.current));

  const localNameSet = new Set(localBranches.map((entry) => entry.name));
  const seenRemoteRefs = new Set<string>();
  const remoteBranches: GitRemoteBranchEntry[] = [];
  for (const remote of rawRemotes) {
    if (localNameSet.has(remote.name) || seenRemoteRefs.has(remote.ref)) continue;
    seenRemoteRefs.add(remote.ref);
    remoteBranches.push(remote);
  }

  return {
    isGitRepo: true,
    current,
    detached,
    ...(detachedCommit ? { detachedCommit } : {}),
    unborn,
    branches: localBranches,
    remoteBranches,
  };
}

/** 切换到本地分支，或基于远端分支自动建本地跟踪分支后切过去。 */
export async function gitSwitchBranch(
  cwd: string,
  input: GitSwitchBranchInput,
): Promise<GitBranchActionResult> {
  const root = await ensureGitRepo(cwd);

  if (input.kind === "remote") {
    const ref = validateRemoteBranchRef(input.ref);
    if (!(await refExists(root, `refs/remotes/${ref}`))) {
      throw new Error(`远端分支「${ref}」不存在。`);
    }
    const remoteNames = await listRemoteNames(root);
    const localName = validateGitBranchName(extractLocalNameFromRemoteRef(ref, remoteNames));
    const hasLocal = await refExists(root, `refs/heads/${localName}`);
    const res = hasLocal
      ? await runGit(root, ["switch", "--no-guess", localName])
      : await runGit(root, ["switch", "-c", localName, "--track", `refs/remotes/${ref}`]);

    if (res.exitCode !== 0) {
      throw new Error(formatGitBranchError(res.stderr, { action: "switch", branch: localName }));
    }
    return { branch: localName };
  }

  const name = validateGitBranchName(input.name);
  const headSym = await runGit(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (headSym.exitCode === 0 && headSym.stdout.trim() === name) {
    return { branch: name };
  }
  if (!(await refExists(root, `refs/heads/${name}`))) {
    throw new Error(`本地分支「${name}」不存在。`);
  }

  const res = await runGit(root, ["switch", "--no-guess", name]);
  if (res.exitCode !== 0) {
    throw new Error(formatGitBranchError(res.stderr, { action: "switch", branch: name }));
  }
  return { branch: name };
}

async function resolveStartPoint(
  root: string,
  rawStartPoint: string,
): Promise<{ resolved: string; isRemoteRef: boolean; remoteShort?: string }> {
  const ref = rawStartPoint.trim();
  if (
    !ref ||
    ref.length > 512 ||
    ref.startsWith("-") ||
    ref.includes("..") ||
    ref.includes("//") ||
    ref.includes("@{") ||
    hasControlOrForbiddenChars(ref)
  ) {
    throw new Error("起始分支或提交引用不合法。");
  }

  let resolved = ref;
  let isRemoteRef = false;
  let remoteShort: string | undefined;

  if (ref.startsWith("refs/heads/") || ref.startsWith("refs/tags/")) {
    if (!(await refExists(root, ref))) {
      throw new Error(`起始引用「${ref}」不存在。`);
    }
  } else if (ref.startsWith("refs/remotes/")) {
    if (!(await refExists(root, ref))) {
      throw new Error(`起始远端分支「${ref}」不存在。`);
    }
    isRemoteRef = true;
    const remoteNames = await listRemoteNames(root);
    remoteShort = extractLocalNameFromRemoteRef(ref.slice("refs/remotes/".length), remoteNames);
  } else if (await refExists(root, `refs/heads/${ref}`)) {
    resolved = `refs/heads/${ref}`;
  } else if (await refExists(root, `refs/remotes/${ref}`)) {
    resolved = `refs/remotes/${ref}`;
    isRemoteRef = true;
    const remoteNames = await listRemoteNames(root);
    remoteShort = extractLocalNameFromRemoteRef(ref, remoteNames);
  } else if (await refExists(root, `refs/tags/${ref}`)) {
    resolved = `refs/tags/${ref}`;
  } else if (!/^[0-9a-f]{4,64}$/i.test(ref)) {
    throw new Error(`起始引用「${ref}」不存在。`);
  }

  const commitCheck = await runGit(root, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${resolved}^{commit}`,
  ]);
  if (commitCheck.exitCode !== 0) {
    throw new Error(`起始引用「${ref}」不存在或未指向有效提交。`);
  }
  return { resolved, isRemoteRef, remoteShort };
}

/** 新建本地分支，默认立即切换到该分支；也支持仅在指定起点创建而不切换。 */
export async function gitCreateBranch(
  cwd: string,
  input: GitCreateBranchInput,
): Promise<GitBranchActionResult> {
  const root = await ensureGitRepo(cwd);
  const name = validateGitBranchName(input.name);
  const checkout = input.checkout !== false;

  // 再用 git 自带的 --branch 规则复核一次，覆盖更多边缘格式。
  const formatCheck = await runGit(root, ["check-ref-format", "--branch", name]);
  if (formatCheck.exitCode !== 0) {
    throw new Error("分支名称不合法，请检查后重试。");
  }

  if (await refExists(root, `refs/heads/${name}`)) {
    throw new Error(`分支「${name}」已存在，请换一个名称。`);
  }

  const rawStartPoint = input.startPoint?.trim();
  let res: GitExecResult;
  if (rawStartPoint) {
    const start = await resolveStartPoint(root, rawStartPoint);
    // 基于远端分支新建一个不同名本地分支时加上 --no-track，避免误把新分支推到原上游（比如 origin/main）。
    const noTrack = start.isRemoteRef && start.remoteShort !== name;
    res = checkout
      ? await runGit(root, [
          "switch",
          ...(noTrack ? ["--no-track"] : []),
          "-c",
          name,
          start.resolved,
        ])
      : await runGit(root, ["branch", ...(noTrack ? ["--no-track"] : []), name, start.resolved]);
  } else {
    const hasHeadCommit = await runGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    if (!checkout && hasHeadCommit.exitCode !== 0) {
      throw new Error("当前仓库还没有任何提交，请勾选创建后切换，或先完成首次提交。");
    }
    // 刚 git init 还没有任何提交时，git switch -c 在部分 Git 版本下会报 invalid reference，用 checkout -b 更稳。
    res = checkout
      ? hasHeadCommit.exitCode !== 0
        ? await runGit(root, ["checkout", "-b", name])
        : await runGit(root, ["switch", "-c", name])
      : await runGit(root, ["branch", name]);
  }

  if (res.exitCode !== 0) {
    throw new Error(formatGitBranchError(res.stderr, { action: "create", branch: name }));
  }
  return { branch: name };
}

function emptyGitMeta(path: string): AgentProjectGitMeta {
  return {
    path,
    repoRoot: null,
    repoName: null,
    branch: null,
    isWorktree: false,
  };
}

async function resolveProjectGitMeta(rawPath: string): Promise<AgentProjectGitMeta> {
  const trimmed = rawPath.trim();
  if (!trimmed || !isAbsolute(trimmed)) return emptyGitMeta(rawPath);
  const dir = resolve(trimmed);
  if (!(await isExistingDirectory(dir))) {
    return emptyGitMeta(dir);
  }
  try {
    let topLevel = "";
    let commonDirRaw = "";
    let branch: string | null = null;
    const combined = await runGit(
      dir,
      ["rev-parse", "--show-toplevel", "--git-common-dir", "--abbrev-ref", "HEAD"],
      3_000,
    );
    if (combined.exitCode === 0) {
      const lines = combined.stdout.trim().split(/\r?\n/);
      topLevel = lines[0]?.trim() ?? "";
      commonDirRaw = lines[1]?.trim() ?? "";
      branch = lines[2]?.trim() || null;
    } else {
      // 刚 git init 尚无任何提交时，HEAD 解析会失败；拆分查询以保留仓库根目录和初始分支名。
      const repoRes = await runGit(
        dir,
        ["rev-parse", "--show-toplevel", "--git-common-dir"],
        3_000,
      );
      if (repoRes.exitCode !== 0) {
        return emptyGitMeta(dir);
      }
      const lines = repoRes.stdout.trim().split(/\r?\n/);
      topLevel = lines[0]?.trim() ?? "";
      commonDirRaw = lines[1]?.trim() ?? "";
      const symRes = await runGit(dir, ["symbolic-ref", "--short", "HEAD"], 3_000);
      if (symRes.exitCode === 0) {
        branch = symRes.stdout.trim() || null;
      }
    }
    if (!topLevel) return emptyGitMeta(dir);
    const resolvedTop = resolve(dir, topLevel);
    const resolvedCommon = commonDirRaw ? resolve(dir, commonDirRaw) : "";
    const repoRoot =
      resolvedCommon && basename(resolvedCommon) === ".git" ? dirname(resolvedCommon) : resolvedTop;
    const isWorktree = resolve(resolvedTop) !== resolve(repoRoot);
    if (branch === "HEAD") {
      const shaRes = await runGit(dir, ["rev-parse", "--short", "HEAD"], 3_000);
      if (shaRes.exitCode === 0 && shaRes.stdout.trim()) {
        branch = shaRes.stdout.trim();
      }
    }
    return {
      path: dir,
      repoRoot,
      repoName: basename(repoRoot) || repoRoot,
      branch,
      isWorktree,
    };
  } catch {
    return emptyGitMeta(dir);
  }
}

/** 轻量批量查询多个项目目录的 Git 仓库根、分支名与 worktree 状态（永不抛错）。 */
export async function getProjectsGitMeta(
  paths: readonly string[],
): Promise<Record<string, AgentProjectGitMeta>> {
  const uniquePaths = Array.from(
    new Set(paths.map((item) => item.trim()).filter((item) => item.length > 0 && isAbsolute(item))),
  ).map((item) => resolve(item));
  const result: Record<string, AgentProjectGitMeta> = {};
  const concurrency = 6;
  let index = 0;

  async function worker() {
    while (index < uniquePaths.length) {
      const current = uniquePaths[index];
      index += 1;
      if (!current) continue;
      result[current] = await resolveProjectGitMeta(current);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, uniquePaths.length) }, worker));
  return result;
}
