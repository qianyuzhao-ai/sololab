/**
 * 从 Finder、Dock 打开的 App 只有系统默认的 PATH（/usr/bin:/bin:/usr/sbin:/sbin），
 * 没有 Homebrew、nvm、pnpm、~/.local/bin 这些。ACP Agent 和终端跑命令时就会找不到可执行文件。
 *
 * 启动时跑一次用户的登录 shell，读出它的 PATH，并进主进程的环境变量。
 * 之后拉起的 ACP Agent 和终端都继承这个 PATH。从终端里 `pnpm dev:desktop` 启动时本来就有，就不读了。
 */
import { execFile } from "node:child_process";

const MARKER = "__SOLOLAB_PATH__";
const TIMEOUT_MS = 5000;
// 用 printenv 读 PATH，不直接拼 `$PATH${MARKER}`：
// 在 zsh/bash/sh 里 `$PATH__SOLOLAB_PATH__` 会被当成一个未定义的变量名，结果永远读不到；
// 同时 `printenv PATH` 在 fish 等非 POSIX shell 里也能直接输出冒号分隔的 PATH。
const PRINT_PATH_COMMAND = `printf '%s' '${MARKER}'; printenv PATH; printf '%s' '${MARKER}'`;

export type ReadShellPathOptions = {
  shell?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
};

/** 从 shell 的输出里取出 PATH。.zshrc 之类可能会先打印别的东西，所以用标记隔开。 */
export function parseShellPath(output: string): string | undefined {
  const start = output.indexOf(MARKER);
  if (start === -1) return undefined;
  const end = output.indexOf(MARKER, start + MARKER.length);
  if (end === -1) return undefined;
  const path = output.slice(start + MARKER.length, end).trim();
  return path || undefined;
}

/** 合并：登录 shell 的在前，原来的在后，去重。 */
export function mergePath(shellPath: string, current: string | undefined): string {
  const seen = new Set<string>();
  return [...shellPath.split(":"), ...(current ?? "").split(":")]
    .filter((entry) => entry && !seen.has(entry) && seen.add(entry))
    .join(":");
}

function runShellPathCommand(
  shell: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    const child = execFile(shell, args, { timeout: timeoutMs, env }, (_error, stdout) =>
      resolve(parseShellPath(stdout ?? "")),
    );
    // 立刻关掉 stdin，避免 .zshrc 里有交互式提示把启动一直卡到超时。
    child.stdin?.end();
  });
}

/**
 * 跑一次用户的登录 shell，读出它的 PATH。
 * 先用交互登录 shell（-ilc），覆盖 .zprofile 和 .zshrc（nvm / brew / pnpm 常配在这里）；
 * 拿不到（比如交互初始化报错或超时）再退回非交互登录 shell（-lc）兜底。
 */
export async function readShellPath(
  options: ReadShellPathOptions = {},
): Promise<string | undefined> {
  const env = options.env ?? process.env;
  const shell = options.shell || env.SHELL || "/bin/zsh";
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;

  const interactivePath = await runShellPathCommand(
    shell,
    ["-ilc", PRINT_PATH_COMMAND],
    env,
    timeoutMs,
  );
  if (interactivePath) return interactivePath;

  return runShellPathCommand(shell, ["-lc", PRINT_PATH_COMMAND], env, timeoutMs);
}

/** 读不到（shell 报错、超时）就保持原样，不影响启动。 */
export async function loadShellPath(options: ReadShellPathOptions = {}): Promise<void> {
  const path = await readShellPath(options);
  if (path) process.env.PATH = mergePath(path, process.env.PATH);
}
