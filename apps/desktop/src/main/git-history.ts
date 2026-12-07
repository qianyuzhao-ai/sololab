/**
 * Coding 右侧 Git 面板使用的只读历史与单文件 Diff 查询。
 *
 * 单独放在这个模块里，保持 workspace-files.ts 里 gitExec 的紧凑白名单不放宽，
 * 同时对分支名、提交哈希与文件相对路径做严格校验，所有命令只走受控只读参数。
 */
import { execFile } from "node:child_process";
import { access, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type {
  GitChangedFile,
  GitChangedFileStatus,
  GitCommitDetail,
  GitFileDiffResult,
  GitFileDiffTarget,
  GitLogCommit,
  GitLogQuery,
  GitLogResult,
  GitOperationState,
  GitRefEntry,
  GitRepoOverview,
  GitStashEntry,
} from "../shared/api.ts";

const GIT_TIMEOUT_MS = 10_000;
const GIT_LOG_TIMEOUT_MS = 15_000;
const GIT_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const GIT_SEARCH_BUFFER_BYTES = 16 * 1024 * 1024;
const GIT_DIFF_MAX_BUFFER_BYTES = 8 * 1024 * 1024;
const MAX_UNTRACKED_DIFF_BYTES = 2 * 1024 * 1024;
const DEFAULT_LOG_LIMIT = 150;
const MAX_LOG_LIMIT = 500;
const SEARCH_SCAN_LIMIT = 3000;

// 控制字符分隔记录与字段，避免提交说明、文件名或作者名带换行/Tab 时切错。
const RECORD_SEP = "\x1e";
const FIELD_SEP = "\x1f";
const FOR_EACH_REF_FORMAT = [
  "%(refname)",
  "%(HEAD)",
  "%(symref)",
  "%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end)",
  "%(upstream:short)",
  "%(creatordate:unix)",
  "%(upstream:track)",
  "%(worktreepath)",
].join("%1f");
const LOG_FORMAT = "%x1e%H%x1f%h%x1f%P%x1f%s%x1f%an%x1f%ae%x1f%ct";
const SHOW_HEADER_FORMAT = "%H%x1f%h%x1f%P%x1f%s%x1f%b%x1f%an%x1f%ae%x1f%ct";

type InternalGitResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  maxBufferExceeded?: boolean;
};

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
  options: { timeoutMs?: number; maxBuffer?: number } = {},
): Promise<InternalGitResult> {
  return new Promise<InternalGitResult>((resolveResult, reject) => {
    execFile(
      "git",
      ["--no-pager", "-c", "core.quotePath=false", ...args],
      {
        cwd,
        timeout: options.timeoutMs ?? GIT_TIMEOUT_MS,
        maxBuffer: options.maxBuffer ?? GIT_MAX_BUFFER_BYTES,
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
        const err = error as NodeJS.ErrnoException & {
          code?: number | string;
          killed?: boolean;
        };
        if (err.code === "ENOENT") {
          reject(new Error("本机未找到 git 命令"));
          return;
        }
        if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          resolveResult({
            exitCode: -1,
            stdout: stdout ?? "",
            stderr: stderr ?? "",
            maxBufferExceeded: true,
          });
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

function hasControlOrForbiddenRefChars(value: string): boolean {
  if (/[\s~^:?*[\\]/.test(value)) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function validateSha(raw: string): string {
  const sha = raw.trim();
  if (!/^[0-9a-f]{4,64}$/i.test(sha)) {
    throw new Error("无效的提交哈希。");
  }
  return sha;
}

function validateRefFilter(raw?: string): string {
  const ref = raw?.trim();
  if (!ref || ref === "all") return "all";
  if (ref === "HEAD") return "HEAD";
  if (
    ref.length > 512 ||
    ref.startsWith("-") ||
    ref.startsWith("/") ||
    ref.endsWith("/") ||
    ref.includes("//") ||
    ref.includes("..") ||
    ref.includes("@{") ||
    hasControlOrForbiddenRefChars(ref)
  ) {
    throw new Error("无效的分支或标签引用。");
  }
  return ref;
}

function validateRelativeRepoPath(raw: string, label = "文件路径"): string {
  if (typeof raw !== "string") {
    throw new Error(`${label}必须是字符串。`);
  }
  const normalized = raw.trim();
  if (!normalized || normalized.includes("\0") || normalized.startsWith("/")) {
    throw new Error(`${label}不合法。`);
  }
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === "..")) {
    throw new Error(`${label}不能包含上级目录跳转。`);
  }
  return raw;
}

function isEmptyLogError(stderr: string): boolean {
  const lower = stderr.toLowerCase();
  return (
    lower.includes("does not have any commits yet") ||
    lower.includes("bad default revision") ||
    lower.includes("your current branch")
  );
}

function formatGitCommandError(stderr: string, fallback: string): string {
  const line = stderr
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find(Boolean)
    ?.replace(/^(?:fatal|error):\s*/i, "");
  return line ? `${fallback}：${line}` : `${fallback}。`;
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

function splitRemoteNameAndShort(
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

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function isUnmergedPair(x: string, y: string): boolean {
  return x === "U" || y === "U" || (x === "D" && y === "D") || (x === "A" && y === "A");
}

function parseUpstreamTrack(trackRaw: string): {
  ahead?: number;
  behind?: number;
  upstreamGone?: boolean;
} {
  const track = trackRaw.trim();
  if (!track) return {};
  if (track === "[gone]") return { upstreamGone: true };
  const aheadMatch = /\bahead\s+(\d+)\b/.exec(track);
  const behindMatch = /\bbehind\s+(\d+)\b/.exec(track);
  const ahead = aheadMatch ? Number(aheadMatch[1]) : 0;
  const behind = behindMatch ? Number(behindMatch[1]) : 0;
  return {
    ...(ahead > 0 ? { ahead } : {}),
    ...(behind > 0 ? { behind } : {}),
    ...(track.includes("gone") ? { upstreamGone: true } : {}),
  };
}

function countPorcelainStats(stdout: string): { total: number; conflicts: number } {
  if (!stdout) return { total: 0, conflicts: 0 };
  const tokens = stdout.split("\0");
  let total = 0;
  let conflicts = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    if (!entry || entry.length < 4) continue;
    total += 1;
    const x = entry[0] ?? " ";
    const y = entry[1] ?? " ";
    if (isUnmergedPair(x, y)) {
      conflicts += 1;
    }
    // -z 模式下重命名/复制记录后面紧跟一条旧路径，跳过它避免算成两个文件。
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      i += 1;
    }
  }
  return { total, conflicts };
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

function parseStashList(stdout: string): GitStashEntry[] {
  if (!stdout.trim()) return [];
  const entries: GitStashEntry[] = [];
  const lines = stdout.split(/\r?\n/);
  for (const line of lines) {
    if (!line) continue;
    const [ref = "", sha = "", message = "", tsRaw = "0"] = line.split(FIELD_SEP);
    if (!ref) continue;
    const indexMatch = /\{(\d+)\}/.exec(ref);
    const index = indexMatch ? Number(indexMatch[1]) : entries.length;
    const timestamp = Number(tsRaw) || 0;
    entries.push({
      index,
      ref,
      sha,
      message,
      timestamp,
    });
  }
  return entries;
}

/** 读取仓库分支、标签、HEAD、储藏与工作区未提交数量总览。 */
export async function gitOverview(cwd: string): Promise<GitRepoOverview> {
  const root = assertAbsolute(cwd, "工作目录");
  if (!(await isExistingDirectory(root))) {
    return {
      isGitRepo: false,
      unborn: false,
      detached: false,
      currentBranch: null,
      headSha: null,
      localBranches: [],
      remoteBranches: [],
      tags: [],
      uncommittedCount: 0,
    };
  }

  const repoCheck = await runGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (repoCheck.exitCode !== 0 || repoCheck.stdout.trim() !== "true") {
    return {
      isGitRepo: false,
      unborn: false,
      detached: false,
      currentBranch: null,
      headSha: null,
      localBranches: [],
      remoteBranches: [],
      tags: [],
      uncommittedCount: 0,
    };
  }

  const [
    headSymRes,
    headRevRes,
    headShortRes,
    remoteNames,
    refsRes,
    statusRes,
    operationState,
    stashRes,
  ] = await Promise.all([
    runGit(root, ["symbolic-ref", "--short", "-q", "HEAD"]),
    runGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"]),
    runGit(root, ["rev-parse", "--short", "HEAD"]),
    listRemoteNames(root),
    runGit(root, [
      "for-each-ref",
      "--sort=-creatordate",
      `--format=${FOR_EACH_REF_FORMAT}`,
      "refs/heads",
      "refs/remotes",
      "refs/tags",
    ]),
    runGit(root, ["status", "--porcelain=v1", "-z", "-uall"]),
    detectOperationState(root),
    runGit(root, ["stash", "list", `--format=%gd%x1f%H%x1f%gs%x1f%ct`]),
  ]);

  const headSha = headRevRes.exitCode === 0 ? headRevRes.stdout.trim() || null : null;
  const unborn = headSha === null;
  const currentBranch = headSymRes.exitCode === 0 ? headSymRes.stdout.trim() || null : null;
  const detached = !unborn && currentBranch === null;
  const headShort =
    !unborn && headShortRes.exitCode === 0 ? headShortRes.stdout.trim() || undefined : undefined;

  const localBranches: GitRefEntry[] = [];
  const remoteBranches: GitRefEntry[] = [];
  const tags: GitRefEntry[] = [];

  if (refsRes.exitCode === 0) {
    for (const line of refsRes.stdout.split(/\r?\n/)) {
      if (!line) continue;
      const [
        fullRef = "",
        headFlag = "",
        symref = "",
        sha = "",
        upstreamRaw = "",
        dateRaw = "",
        trackRaw = "",
        worktreeRaw = "",
      ] = line.split(FIELD_SEP);

      const parsedDate = Number(dateRaw);
      const date = Number.isFinite(parsedDate) && parsedDate > 0 ? parsedDate : undefined;

      if (fullRef.startsWith("refs/heads/")) {
        const name = fullRef.slice("refs/heads/".length);
        if (!name) continue;
        const isCurrent = headFlag === "*";
        const upstream = upstreamRaw.trim() || undefined;
        const track = parseUpstreamTrack(trackRaw);
        const checkedOutElsewhere = !isCurrent && worktreeRaw.trim().length > 0;
        localBranches.push({
          fullRef,
          name,
          kind: "local",
          sha,
          ...(isCurrent ? { current: true } : {}),
          ...(upstream ? { upstream } : {}),
          ...(track.ahead !== undefined ? { ahead: track.ahead } : {}),
          ...(track.behind !== undefined ? { behind: track.behind } : {}),
          ...(track.upstreamGone ? { upstreamGone: true } : {}),
          ...(checkedOutElsewhere ? { checkedOutElsewhere: true } : {}),
          ...(date !== undefined ? { date } : {}),
        });
      } else if (fullRef.startsWith("refs/remotes/")) {
        if (symref.trim().length > 0 || fullRef.endsWith("/HEAD")) continue;
        const name = fullRef.slice("refs/remotes/".length);
        if (!name) continue;
        const { remote, shortName } = splitRemoteNameAndShort(name, remoteNames);
        if (!shortName || shortName === "HEAD") continue;
        remoteBranches.push({
          fullRef,
          name,
          kind: "remote",
          ...(remote ? { remote } : {}),
          shortName,
          sha,
          ...(date !== undefined ? { date } : {}),
        });
      } else if (fullRef.startsWith("refs/tags/")) {
        const name = fullRef.slice("refs/tags/".length);
        if (!name) continue;
        tags.push({
          fullRef,
          name,
          kind: "tag",
          sha,
          ...(date !== undefined ? { date } : {}),
        });
      }
    }
  }

  // 刚 git init 还没有提交时，也把初始分支放进列表方便展示当前分支名。
  if (unborn && currentBranch && !localBranches.some((entry) => entry.name === currentBranch)) {
    localBranches.unshift({
      fullRef: `refs/heads/${currentBranch}`,
      name: currentBranch,
      kind: "local",
      sha: "",
      current: true,
    });
  }

  // 把当前分支放到本地分支最上面，其余维持最近提交时间倒序。
  localBranches.sort((a, b) => Number(Boolean(b.current)) - Number(Boolean(a.current)));

  const statusStats =
    statusRes.exitCode === 0 ? countPorcelainStats(statusRes.stdout) : { total: 0, conflicts: 0 };
  const stashes = stashRes.exitCode === 0 ? parseStashList(stashRes.stdout) : [];

  return {
    isGitRepo: true,
    unborn,
    detached,
    currentBranch,
    headSha,
    ...(headShort ? { headShort } : {}),
    localBranches,
    remoteBranches,
    tags,
    uncommittedCount: statusStats.total,
    remotes: remoteNames,
    stashes,
    ...(operationState ? { operationState } : {}),
    conflictCount: statusStats.conflicts,
  };
}

function parseLogCommits(stdout: string): GitLogCommit[] {
  if (!stdout) return [];
  const commits: GitLogCommit[] = [];
  for (const rawRecord of stdout.split(RECORD_SEP)) {
    const trimmed = rawRecord.replace(/^\r?\n+|\r?\n+$/g, "");
    if (!trimmed) continue;
    const [
      sha = "",
      shortSha = "",
      parentsRaw = "",
      subject = "",
      authorName = "",
      authorEmail = "",
      tsRaw = "0",
    ] = trimmed.split(FIELD_SEP);
    if (!sha) continue;
    const parents = parentsRaw.trim() ? parentsRaw.trim().split(/\s+/).filter(Boolean) : [];
    const parsedTs = Number(tsRaw);
    commits.push({
      sha,
      shortSha,
      parents,
      subject,
      authorName,
      authorEmail,
      timestamp: Number.isFinite(parsedTs) ? parsedTs : 0,
    });
  }
  return commits;
}

/** 读取带父子关系的提交记录，支持按分支/标签筛选、搜索与分页。 */
export async function gitLog(cwd: string, query: GitLogQuery = {}): Promise<GitLogResult> {
  const root = await ensureGitRepo(cwd);
  const ref = validateRefFilter(query.ref);
  const refArg = ref === "all" ? "--all" : ref;
  const rawLimit = typeof query.limit === "number" ? Math.trunc(query.limit) : DEFAULT_LOG_LIMIT;
  const limit = Math.max(1, Math.min(MAX_LOG_LIMIT, rawLimit));
  const rawSkip = typeof query.skip === "number" ? Math.trunc(query.skip) : 0;
  const skip = Math.max(0, rawSkip);
  const search = query.search?.trim() ?? "";

  if (!search) {
    const res = await runGit(
      root,
      [
        "log",
        refArg,
        "--date-order",
        `-n${limit + 1}`,
        `--skip=${skip}`,
        `--format=${LOG_FORMAT}`,
        "--",
      ],
      { timeoutMs: GIT_LOG_TIMEOUT_MS, maxBuffer: GIT_SEARCH_BUFFER_BYTES },
    );
    if (res.exitCode !== 0) {
      if (isEmptyLogError(res.stderr)) {
        return { commits: [], hasMore: false };
      }
      throw new Error(formatGitCommandError(res.stderr, "无法读取提交记录"));
    }
    const parsed = parseLogCommits(res.stdout);
    const hasMore = parsed.length > limit;
    return {
      commits: hasMore ? parsed.slice(0, limit) : parsed,
      hasMore,
    };
  }

  const res = await runGit(
    root,
    ["log", refArg, "--date-order", `-n${SEARCH_SCAN_LIMIT}`, `--format=${LOG_FORMAT}`, "--"],
    { timeoutMs: GIT_LOG_TIMEOUT_MS, maxBuffer: GIT_SEARCH_BUFFER_BYTES },
  );
  if (res.exitCode !== 0) {
    if (isEmptyLogError(res.stderr)) {
      return { commits: [], hasMore: false };
    }
    throw new Error(formatGitCommandError(res.stderr, "无法搜索提交记录"));
  }

  const q = search.toLowerCase();
  const parsed = parseLogCommits(res.stdout);
  let matched = parsed.filter(
    (commit) =>
      commit.sha.toLowerCase().startsWith(q) ||
      commit.shortSha.toLowerCase().startsWith(q) ||
      commit.subject.toLowerCase().includes(q) ||
      commit.authorName.toLowerCase().includes(q) ||
      commit.authorEmail.toLowerCase().includes(q),
  );

  // 搜索词像一个更早的老哈希时，如果最近 3000 条没扫到，补查一次精确哈希。
  if (matched.length === 0 && /^[0-9a-f]{4,40}$/i.test(search)) {
    const exact = await runGit(root, ["log", "-n1", `--format=${LOG_FORMAT}`, search, "--"]);
    if (exact.exitCode === 0) {
      const candidates = parseLogCommits(exact.stdout);
      const hit = candidates[0];
      if (hit) {
        if (ref === "all") {
          matched = [hit];
        } else {
          const ancestor = await runGit(root, ["merge-base", "--is-ancestor", hit.sha, ref]);
          if (ancestor.exitCode === 0) {
            matched = [hit];
          }
        }
      }
    }
  }

  const sliced = matched.slice(skip, skip + limit);
  return {
    commits: sliced,
    hasMore: matched.length > skip + limit,
  };
}

function mapChangedStatus(rawStatus: string): GitChangedFileStatus {
  const letter = rawStatus[0]?.toUpperCase();
  switch (letter) {
    case "A":
      return "A";
    case "D":
      return "D";
    case "R":
      return "R";
    case "C":
      return "C";
    case "T":
      return "T";
    case "U":
      return "U";
    default:
      return "M";
  }
}

type NameStatusEntry = {
  path: string;
  oldPath?: string;
  status: GitChangedFileStatus;
};

function parseNameStatusZ(stdout: string): NameStatusEntry[] {
  if (!stdout) return [];
  const tokens = stdout.split("\0");
  const entries: NameStatusEntry[] = [];
  for (let i = 0; i < tokens.length; ) {
    const statusToken = tokens[i++];
    if (!statusToken) continue;
    const status = mapChangedStatus(statusToken);
    if (status === "R" || status === "C") {
      const oldPath = tokens[i++] ?? "";
      const newPath = tokens[i++] ?? "";
      if (newPath) {
        entries.push({ path: newPath, ...(oldPath ? { oldPath } : {}), status });
      }
    } else {
      const filePath = tokens[i++] ?? "";
      if (filePath) {
        entries.push({ path: filePath, status });
      }
    }
  }
  return entries;
}

type NumstatEntry = {
  additions: number;
  deletions: number;
  binary: boolean;
};

function parseNumstatZ(stdout: string): Map<string, NumstatEntry> {
  const stats = new Map<string, NumstatEntry>();
  if (!stdout) return stats;
  const tokens = stdout.split("\0");
  for (let i = 0; i < tokens.length; ) {
    const token = tokens[i++];
    if (!token) continue;
    const tab1 = token.indexOf("\t");
    if (tab1 < 0) continue;
    const tab2 = token.indexOf("\t", tab1 + 1);
    if (tab2 < 0) continue;
    const addStr = token.slice(0, tab1);
    const delStr = token.slice(tab1 + 1, tab2);
    const rest = token.slice(tab2 + 1);
    const binary = addStr === "-" && delStr === "-";
    const statEntry: NumstatEntry = {
      additions: binary ? 0 : Number(addStr) || 0,
      deletions: binary ? 0 : Number(delStr) || 0,
      binary,
    };
    if (rest === "") {
      // -z -M 遇到重命名/复制时，第 2 个 Tab 后为空，紧接的两段分别是旧路径和新路径。
      const _oldPath = tokens[i++] ?? "";
      const newPath = tokens[i++] ?? "";
      if (newPath) stats.set(newPath, statEntry);
    } else {
      stats.set(rest, statEntry);
    }
  }
  return stats;
}

/** 读取单次提交的完整元信息、所属分支和改动文件清单。 */
export async function gitCommitDetail(cwd: string, rawSha: string): Promise<GitCommitDetail> {
  const root = await ensureGitRepo(cwd);
  const sha = validateSha(rawSha);

  const [headerRes, nameStatusRes, numstatRes, branchesRes] = await Promise.all([
    runGit(root, ["show", "-s", `--format=${SHOW_HEADER_FORMAT}`, sha, "--"]),
    runGit(root, [
      "show",
      "--format=",
      "--diff-merges=first-parent",
      "--name-status",
      "-z",
      "-M",
      sha,
      "--",
    ]),
    runGit(root, [
      "show",
      "--format=",
      "--diff-merges=first-parent",
      "--numstat",
      "-z",
      "-M",
      sha,
      "--",
    ]),
    runGit(root, ["branch", "-a", "--contains", sha, "--format=%(refname:short)"]),
  ]);

  if (headerRes.exitCode !== 0 || !headerRes.stdout.trim()) {
    throw new Error("找不到指定的提交记录。");
  }

  const [
    fullSha = "",
    shortSha = "",
    parentsRaw = "",
    subject = "",
    bodyRaw = "",
    authorName = "",
    authorEmail = "",
    tsRaw = "0",
  ] = headerRes.stdout.split(FIELD_SEP);

  const parents = parentsRaw.trim() ? parentsRaw.trim().split(/\s+/).filter(Boolean) : [];
  const timestamp = Number(tsRaw.trim()) || 0;
  const body = bodyRaw.trimEnd();

  const nameEntries = nameStatusRes.exitCode === 0 ? parseNameStatusZ(nameStatusRes.stdout) : [];
  const numstatMap = numstatRes.exitCode === 0 ? parseNumstatZ(numstatRes.stdout) : new Map();

  const files: GitChangedFile[] = nameEntries.map((entry) => {
    const statInfo = numstatMap.get(entry.path);
    return {
      path: entry.path,
      ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
      status: entry.status,
      additions: statInfo?.additions ?? 0,
      deletions: statInfo?.deletions ?? 0,
      binary: statInfo?.binary ?? false,
    };
  });

  const branches =
    branchesRes.exitCode === 0
      ? branchesRes.stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(
            (branch) =>
              Boolean(branch) &&
              branch !== "HEAD" &&
              !branch.endsWith("/HEAD") &&
              !branch.startsWith("("),
          )
      : [];

  return {
    sha: fullSha.trim(),
    shortSha: shortSha.trim(),
    parents,
    subject,
    body,
    authorName,
    authorEmail,
    timestamp,
    branches,
    files,
  };
}

function mapPorcelainStatus(x: string, y: string): GitChangedFileStatus {
  if (x === "?" && y === "?") return "U";
  if (x === "R" || y === "R") return "R";
  if (x === "C" || y === "C") return "C";
  if (x === "A") return "A";
  if (x === "D" || y === "D") return "D";
  if (x === "T" || y === "T") return "T";
  return "M";
}

/** 列出当前工作区所有未提交改动的文件（拆分已暂存、未暂存与冲突状态及各自增删行数）。 */
export async function gitUncommittedFiles(cwd: string): Promise<GitChangedFile[]> {
  const root = await ensureGitRepo(cwd);
  const [statusRes, headCheck, stagedNumstatRes, unstagedNumstatRes] = await Promise.all([
    runGit(root, ["status", "--porcelain=v1", "-z", "-uall"]),
    runGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"]),
    runGit(root, ["diff", "--cached", "--numstat", "-z", "-M", "--"]),
    runGit(root, ["diff", "--numstat", "-z", "-M", "--"]),
  ]);

  if (statusRes.exitCode !== 0) {
    throw new Error(formatGitCommandError(statusRes.stderr, "无法读取未提交改动"));
  }

  const numstatArgs =
    headCheck.exitCode === 0
      ? ["diff", "--numstat", "-z", "-M", "HEAD", "--"]
      : ["diff", "--cached", "--numstat", "-z", "-M", "--"];
  const numstatRes = await runGit(root, numstatArgs);
  const numstatMap = numstatRes.exitCode === 0 ? parseNumstatZ(numstatRes.stdout) : new Map();
  const stagedNumstatMap =
    stagedNumstatRes.exitCode === 0 ? parseNumstatZ(stagedNumstatRes.stdout) : new Map();
  const unstagedNumstatMap =
    unstagedNumstatRes.exitCode === 0 ? parseNumstatZ(unstagedNumstatRes.stdout) : new Map();

  const tokens = statusRes.stdout.split("\0");
  const files: GitChangedFile[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const record = tokens[i];
    if (!record || record.length < 4) continue;
    const x = record[0] ?? " ";
    const y = record[1] ?? " ";
    const filePath = record.slice(3);
    if (!filePath) continue;

    let oldPath: string | undefined;
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      oldPath = tokens[i + 1] || undefined;
      i += 1;
    }

    const status = mapPorcelainStatus(x, y);
    const statInfo = numstatMap.get(filePath);
    const stagedStat = stagedNumstatMap.get(filePath);
    const unstagedStat = unstagedNumstatMap.get(filePath);
    const conflicted = isUnmergedPair(x, y);
    const staged = !conflicted && x !== " " && x !== "?";
    const unstaged = conflicted || y !== " " || x === "?";

    files.push({
      path: filePath,
      ...(oldPath ? { oldPath } : {}),
      status,
      additions: statInfo?.additions ?? 0,
      deletions: statInfo?.deletions ?? 0,
      binary: statInfo?.binary ?? false,
      indexStatus: x,
      worktreeStatus: y,
      staged,
      unstaged,
      conflicted,
      ...(stagedStat
        ? {
            stagedAdditions: stagedStat.additions,
            stagedDeletions: stagedStat.deletions,
          }
        : {}),
      ...(unstagedStat
        ? {
            unstagedAdditions: unstagedStat.additions,
            unstagedDeletions: unstagedStat.deletions,
          }
        : {}),
    });
  }
  return files;
}

function isBinaryPatchOutput(stdout: string): boolean {
  return /^Binary files /m.test(stdout) || /^GIT binary patch$/m.test(stdout);
}

/** 读取单次提交或未提交工作区中某一个文件的完整 Diff。 */
export async function gitFileDiff(
  cwd: string,
  target: GitFileDiffTarget,
): Promise<GitFileDiffResult> {
  const root = await ensureGitRepo(cwd);
  const path = validateRelativeRepoPath(target.path, "文件路径");
  const oldPath =
    target.oldPath !== undefined
      ? validateRelativeRepoPath(target.oldPath, "原文件路径")
      : undefined;

  const options = [
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    ...(target.ignoreWhitespace ? ["-w"] : []),
  ];
  // 重命名文件要把新旧路径一起传给 git，否则会当成删旧增新两份独立改动。
  const pathspecs = oldPath && oldPath !== path ? [oldPath, path] : [path];

  if (target.kind === "commit") {
    const sha = validateSha(target.sha);
    const res = await runGit(
      root,
      [
        "show",
        "--format=",
        "--diff-merges=first-parent",
        "-M",
        ...options,
        sha,
        "--",
        ...pathspecs,
      ],
      { maxBuffer: GIT_DIFF_MAX_BUFFER_BYTES },
    );
    if (res.maxBufferExceeded) {
      return {
        path,
        ...(oldPath ? { oldPath } : {}),
        patch: "",
        binary: false,
        tooLarge: true,
      };
    }
    if (res.exitCode !== 0) {
      throw new Error(formatGitCommandError(res.stderr, "无法读取文件改动"));
    }
    return {
      path,
      ...(oldPath ? { oldPath } : {}),
      patch: res.stdout,
      binary: isBinaryPatchOutput(res.stdout),
    };
  }

  const scope = target.scope ?? "all";

  if (target.status === "U" && scope !== "staged") {
    return readWorkingTreeFileAsAdd(root, path);
  }

  let args: string[];
  if (scope === "staged") {
    args = ["diff", "--cached", "-M", ...options, "--", ...pathspecs];
  } else if (scope === "unstaged") {
    args = ["diff", "-M", ...options, "--", ...pathspecs];
  } else {
    const headCheck = await runGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    args =
      headCheck.exitCode === 0
        ? ["diff", "-M", ...options, "HEAD", "--", ...pathspecs]
        : ["diff", "--cached", "-M", ...options, "--", ...pathspecs];
  }

  let res = await runGit(root, args, { maxBuffer: GIT_DIFF_MAX_BUFFER_BYTES });
  if (res.maxBufferExceeded) {
    return {
      path,
      ...(oldPath ? { oldPath } : {}),
      patch: "",
      binary: false,
      tooLarge: true,
    };
  }
  if (res.exitCode !== 0) {
    throw new Error(formatGitCommandError(res.stderr, "无法读取文件改动"));
  }

  // 合并冲突文件 git diff 会输出 diff --cc 或 * Unmerged path；切到标准 unified diff（对比 ours）或工作区全文显示冲突标记。
  if (
    scope !== "staged" &&
    (/^\* Unmerged path /m.test(res.stdout) || /^diff --cc /m.test(res.stdout))
  ) {
    const oursRes = await runGit(root, ["diff", "-2", "-M", ...options, "--", ...pathspecs], {
      maxBuffer: GIT_DIFF_MAX_BUFFER_BYTES,
    });
    if (oursRes.exitCode === 0 && /^@@ /m.test(oursRes.stdout)) {
      res = oursRes;
    } else {
      return readWorkingTreeFileAsAdd(root, path);
    }
  }

  return {
    path,
    ...(oldPath ? { oldPath } : {}),
    patch: res.stdout,
    binary: isBinaryPatchOutput(res.stdout),
  };
}

async function readWorkingTreeFileAsAdd(root: string, path: string): Promise<GitFileDiffResult> {
  const candidate = resolve(root, path);
  const rel = relative(root, candidate);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("文件路径超出仓库目录范围。");
  }
  const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(candidate)]);
  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
    throw new Error("文件路径超出仓库目录范围。");
  }
  const info = await stat(realTarget);
  if (!info.isFile()) {
    return { path, patch: "", binary: false };
  }
  if (info.size > MAX_UNTRACKED_DIFF_BYTES) {
    return { path, patch: "", binary: false, tooLarge: true };
  }
  const bytes = await readFile(realTarget);
  if (bytes.subarray(0, 8192).includes(0)) {
    return { path, patch: "", binary: true };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return {
      path,
      patch: text,
      rawKind: "add",
      binary: false,
    };
  } catch {
    return { path, patch: "", binary: true };
  }
}
