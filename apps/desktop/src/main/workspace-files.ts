/**
 * Coding 右侧面板使用的本地文件读写、目录监听、文件模糊搜索与只读 Git 命令。
 *
 * 原来这些能力走 Codex app-server 的私扩展 RPC（fs/*、fuzzyFileSearch、command/exec），
 * 迁到标准 ACP 协议后由 Electron 主进程原生提供，彻底脱离 Codex，同时严格限制只读 Git 白名单与文件大小上限。
 */
import { execFile } from "node:child_process";
import { type FSWatcher, watch as fsWatch } from "node:fs";
import {
  mkdir,
  readdir,
  readFile as readFsFile,
  stat,
  writeFile as writeFsFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type {
  FileDirectoryEntry,
  FileReadResult,
  FileSearchHit,
  FileWatchEvent,
  GitExecResult,
} from "../shared/api.ts";

/** 单文件读写上限（10 MB），覆盖图片附件预览，同时避免超大文件撑爆内存。 */
export const MAX_WORKSPACE_FILE_BYTES = 10 * 1024 * 1024;

const GIT_TIMEOUT_MS = 5000;
const GIT_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_SEARCH_RESULTS = 100;
const MAX_WALK_FILES = 20_000;
const WATCH_DEBOUNCE_MS = 80;

/** 允许通过 gitExec 执行的只读子命令白名单。 */
export const READONLY_GIT_SUBCOMMANDS = new Set([
  "status",
  "rev-parse",
  "merge-base",
  "log",
  "show",
  "diff",
  "grep",
  "ls-files",
]);

/** 即使在只读子命令下也不允许传入的写盘或外部程序执行参数。 */
const BLOCKED_GIT_FLAGS = [
  "--output",
  "--ext-diff",
  "--textconv",
  "--open-files-in-pager",
  "--exec",
];

const IGNORED_WALK_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  "out",
  ".turbo",
  ".cache",
  "storybook-static",
]);

function assertAbsolute(targetPath: string, label = "路径"): string {
  const trimmed = targetPath.trim();
  if (!trimmed || !isAbsolute(trimmed)) {
    throw new Error(`${label}必须是绝对路径`);
  }
  return resolve(trimmed);
}

/** 读取目录下的一层条目（含符号链接目标类型解析）。 */
export async function readDirectory(dirPath: string): Promise<FileDirectoryEntry[]> {
  const target = assertAbsolute(dirPath, "目录路径");
  const entries = await readdir(target, { withFileTypes: true });
  return Promise.all(
    entries.map(async (entry): Promise<FileDirectoryEntry> => {
      if (entry.isSymbolicLink()) {
        try {
          const info = await stat(join(target, entry.name));
          return {
            name: entry.name,
            isDirectory: info.isDirectory(),
            isFile: info.isFile(),
          };
        } catch {
          return { name: entry.name, isDirectory: false, isFile: false };
        }
      }
      return {
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
      };
    }),
  );
}

/** 读取本地文件并以 base64 返回，受 10 MB 大小上限保护。 */
export async function readWorkspaceFile(filePath: string): Promise<FileReadResult> {
  const target = assertAbsolute(filePath, "文件路径");
  const info = await stat(target);
  if (!info.isFile()) {
    throw new Error("目标不是普通文件");
  }
  if (info.size > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error("文件超过 10 MB 上限，无法读取");
  }
  const bytes = await readFsFile(target);
  return {
    dataBase64: bytes.toString("base64"),
    bytes: bytes.byteLength,
  };
}

/** 将 base64 内容写入本地文件，可选自动创建父目录。 */
export async function writeWorkspaceFile(
  filePath: string,
  dataBase64: string,
  options?: { mkdirp?: boolean },
): Promise<void> {
  const target = assertAbsolute(filePath, "文件路径");
  const bytes = Buffer.from(dataBase64, "base64");
  if (bytes.byteLength > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error("写入内容超过 10 MB 上限");
  }
  if (options?.mkdirp) {
    await mkdir(dirname(target), { recursive: true });
  }
  await writeFsFile(target, bytes);
}

/** 递归创建本地目录。 */
export async function createWorkspaceDirectory(dirPath: string): Promise<void> {
  const target = assertAbsolute(dirPath, "目录路径");
  await mkdir(target, { recursive: true });
}

/**
 * 校验并执行只读 git 子命令。
 * - 只允许 READONLY_GIT_SUBCOMMANDS 中的子命令；
 * - 禁止写文件、外部 diff/pager 等高危参数；
 * - 非 0 退出码按结果返回，不抛异常（方便前端判断「不是 git 仓库」）。
 */
export async function gitExec(cwd: string, args: string[]): Promise<GitExecResult> {
  const root = assertAbsolute(cwd, "工作目录");
  if (!Array.isArray(args) || args.length === 0 || args.length > 64) {
    throw new Error("Git 参数不合法");
  }
  for (const arg of args) {
    if (typeof arg !== "string" || arg.length > 4096 || arg.includes("\0")) {
      throw new Error("Git 参数必须是有效字符串");
    }
  }
  const subcommand = args[0] ?? "";
  if (!READONLY_GIT_SUBCOMMANDS.has(subcommand)) {
    throw new Error(`不允许执行非只读 Git 子命令：${subcommand}`);
  }
  for (const arg of args.slice(1)) {
    if (arg === "--") break;
    if (subcommand === "grep" && (arg === "-O" || arg.startsWith("-O"))) {
      throw new Error(`不允许使用 Git 参数：${arg}`);
    }
    for (const blocked of BLOCKED_GIT_FLAGS) {
      if (arg === blocked || arg.startsWith(`${blocked}=`)) {
        throw new Error(`不允许使用 Git 参数：${arg}`);
      }
    }
  }

  return new Promise<GitExecResult>((resolveResult, reject) => {
    execFile(
      "git",
      ["--no-pager", "-c", "core.quotePath=false", ...args],
      {
        cwd: root,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_MAX_BUFFER_BYTES,
        env: {
          ...process.env,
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

function fuzzyScore(relPath: string, fileName: string, queryLower: string): number {
  const nameLower = fileName.toLowerCase();
  const pathLower = relPath.toLowerCase();
  if (nameLower === queryLower) return 1000;
  if (nameLower.startsWith(queryLower)) return 800 - nameLower.length;
  const nameIdx = nameLower.indexOf(queryLower);
  if (nameIdx >= 0) return 600 - nameIdx * 2 - nameLower.length;
  const pathIdx = pathLower.indexOf(queryLower);
  if (pathIdx >= 0) return 400 - pathIdx - pathLower.length;

  // 子序列模糊匹配（优先在文件名内命中）
  const subseq = (haystack: string, needle: string): number => {
    let hi = 0;
    let score = 0;
    let streak = 0;
    for (let ni = 0; ni < needle.length; ni += 1) {
      const ch = needle[ni];
      let found = -1;
      while (hi < haystack.length) {
        if (haystack[hi] === ch) {
          found = hi;
          hi += 1;
          break;
        }
        hi += 1;
      }
      if (found === -1) return -1;
      streak = found > 0 && haystack[found - 1] === needle[ni - 1] ? streak + 1 : 0;
      score += 10 + streak * 4;
    }
    return score - haystack.length * 0.1;
  };

  const nameSub = subseq(nameLower, queryLower);
  if (nameSub >= 0) return 200 + nameSub;
  const pathSub = subseq(pathLower, queryLower);
  if (pathSub >= 0) return 50 + pathSub;
  return -1;
}

async function listCandidateFiles(root: string): Promise<string[]> {
  try {
    const gitRes = await gitExec(root, [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "-z",
    ]);
    if (gitRes.exitCode === 0) {
      return gitRes.stdout.split("\0").filter(Boolean);
    }
  } catch {
    // 非 git 仓库或本机无 git，退回目录遍历。
  }

  const results: string[] = [];
  const queue: string[] = [root];
  while (queue.length > 0 && results.length < MAX_WALK_FILES) {
    const dir = queue.shift();
    if (!dir) break;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= MAX_WALK_FILES) break;
      if (entry.isDirectory()) {
        if (IGNORED_WALK_DIRS.has(entry.name)) continue;
        queue.push(join(dir, entry.name));
      } else if (entry.isFile()) {
        const rel = relative(root, join(dir, entry.name)).split("\\").join("/");
        results.push(rel);
      }
    }
  }
  return results;
}

/** 在项目目录下按文件名/路径模糊搜索（自动忽略 .git 与 .gitignore）。 */
export async function searchWorkspaceFiles(root: string, query: string): Promise<FileSearchHit[]> {
  const target = assertAbsolute(root, "项目路径");
  const candidates = await listCandidateFiles(target);
  const trimmed = query.trim().toLowerCase();

  if (!trimmed) {
    return candidates.slice(0, MAX_SEARCH_RESULTS).map((relPath) => ({
      path: relPath,
      fileName: basename(relPath),
    }));
  }

  const scored: { path: string; fileName: string; score: number }[] = [];
  for (const relPath of candidates) {
    const fileName = basename(relPath);
    const score = fuzzyScore(relPath, fileName, trimmed);
    if (score >= 0) scored.push({ path: relPath, fileName, score });
  }
  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return scored.slice(0, MAX_SEARCH_RESULTS).map(({ path, fileName }) => ({ path, fileName }));
}

function shouldIgnoreWatchRelativePath(relPath: string): boolean {
  const normalized = relPath.split("\\").join("/");
  if (!normalized.startsWith(".git/") && normalized !== ".git") return false;
  // 保留 HEAD / index / refs 变更以便刷新分支与 git 状态，过滤 objects/logs 等噪音。
  return !(
    normalized === ".git/HEAD" ||
    normalized === ".git/index" ||
    normalized.startsWith(".git/refs/")
  );
}

type WatchEntry = {
  watcher: FSWatcher;
  pending: Set<string>;
  timer: NodeJS.Timeout | undefined;
};

/** 管理多个目录监听器，短时间内的多次文件变动按 80ms 合并推送。 */
export class FileWatchers {
  readonly #watchers = new Map<string, WatchEntry>();

  watch(watchId: string, targetPath: string, onEvent: (event: FileWatchEvent) => void): void {
    const id = watchId.trim();
    if (!id) throw new Error("watchId 不能为空");
    const root = assertAbsolute(targetPath, "监听路径");
    this.unwatch(id);

    const entry: WatchEntry = {
      watcher: fsWatch(root, { recursive: true }, (_eventType, filename) => {
        const rel = typeof filename === "string" ? filename : "";
        if (rel && shouldIgnoreWatchRelativePath(rel)) return;
        const absPath = rel ? join(root, rel) : root;
        entry.pending.add(absPath);
        entry.timer ??= setTimeout(() => {
          entry.timer = undefined;
          if (entry.pending.size === 0) return;
          const changedPaths = [...entry.pending];
          entry.pending.clear();
          onEvent({ watchId: id, changedPaths });
        }, WATCH_DEBOUNCE_MS);
      }),
      pending: new Set(),
      timer: undefined,
    };

    entry.watcher.on("error", () => {
      this.unwatch(id);
    });
    this.#watchers.set(id, entry);
  }

  unwatch(watchId: string): void {
    const entry = this.#watchers.get(watchId);
    if (!entry) return;
    this.#watchers.delete(watchId);
    clearTimeout(entry.timer);
    entry.pending.clear();
    entry.watcher.close();
  }

  closeAll(): void {
    for (const id of [...this.#watchers.keys()]) {
      this.unwatch(id);
    }
  }
}
