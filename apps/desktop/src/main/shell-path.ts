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

/** 读不到（shell 报错、超时）就保持原样，不影响启动。 */
export async function loadShellPath(): Promise<void> {
  const shell = process.env.SHELL || "/bin/zsh";
  const output = await new Promise<string>((resolve) => {
    execFile(
      shell,
      ["-ilc", `printf '%s' "${MARKER}$PATH${MARKER}"`],
      { timeout: TIMEOUT_MS, env: process.env },
      (_error, stdout) => resolve(stdout ?? ""),
    );
  });
  const path = parseShellPath(output);
  if (path) process.env.PATH = mergePath(path, process.env.PATH);
}
