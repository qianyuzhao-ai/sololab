/**
 * Coding 工作台的终端：一个标签一个 pty（伪终端，让 shell 以为自己连着真的终端窗口）。
 *
 * 跟原来 Tauri 版的 Rust 代码（已删，在 git 历史里能找到）一样：
 * - 跑用户自己的 shell，当登录 shell 启动，能读到 ~/.zprofile 里的 PATH；
 * - 工作目录必须是绝对路径、而且存在；
 * - 关标签、退出 App 时把 shell 和它启动的进程一起关掉。
 */
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { type IPty, spawn } from "node-pty";
import type { TerminalEvent } from "../shared/api.ts";
import { mt } from "./i18n/index.ts";

const ID = /^[A-Za-z0-9-]{1,64}$/;

export class Terminals {
  readonly #sessions = new Map<string, IPty>();
  #shuttingDown = false;

  start(
    id: string,
    cwd: string,
    cols: number,
    rows: number,
    onEvent: (event: TerminalEvent) => void,
  ): void {
    if (this.#shuttingDown) throw new Error(mt("terminal.shuttingDown"));
    if (!ID.test(id)) throw new Error(mt("terminal.invalidId"));
    if (this.#sessions.has(id)) throw new Error(mt("terminal.alreadyExists"));
    checkSize(cols, rows);
    if (!isAbsolute(cwd) || !isDirectory(cwd)) throw new Error(mt("terminal.invalidCwd"));

    const shell = process.env.SHELL || "/bin/zsh";
    const pty = spawn(shell, ["-l"], {
      name: "xterm-256color",
      cols,
      rows,
      cwd,
      env: { ...process.env, TERM: "xterm-256color" } as Record<string, string>,
    });
    this.#sessions.set(id, pty);
    pty.onData((data) => onEvent({ type: "output", data }));
    pty.onExit(({ exitCode }) => {
      // 已经被 stop 掉的不再报退出。
      if (this.#sessions.get(id) !== pty) return;
      this.#sessions.delete(id);
      onEvent({ type: "closed", code: exitCode });
    });
  }

  write(id: string, data: string | Uint8Array): void {
    const pty = this.#sessions.get(id);
    if (!pty) throw new Error(mt("terminal.closed"));
    pty.write(typeof data === "string" ? data : Buffer.from(data));
  }

  resize(id: string, cols: number, rows: number): void {
    const pty = this.#sessions.get(id);
    if (!pty) throw new Error(mt("terminal.closed"));
    checkSize(cols, rows);
    pty.resize(cols, rows);
  }

  stop(id: string): void {
    const pty = this.#sessions.get(id);
    if (!pty) return;
    this.#sessions.delete(id);
    killTree(pty);
  }

  /** App 退出时调用：全部关掉，之后不能再开。 */
  stopAll(): void {
    this.#shuttingDown = true;
    for (const id of [...this.#sessions.keys()]) this.stop(id);
  }
}

function checkSize(cols: number, rows: number) {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) {
    throw new Error(mt("terminal.invalidSize"));
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** shell 是自己进程组的组长，给整组发 SIGHUP，跟关掉终端窗口一样；它启动的程序（比如 dev server）也会一起退。 */
function killTree(pty: IPty) {
  try {
    process.kill(-pty.pid, "SIGHUP");
  } catch {
    // 整组已经没了。
  }
  try {
    pty.kill("SIGHUP");
  } catch {
    // 已经退了。
  }
}
