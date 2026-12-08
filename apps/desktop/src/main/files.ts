/**
 * Coding 文件树右键菜单里要交给 macOS 的事：在 Finder 中显示、用别的应用打开。
 * 跟原来 Tauri 版的 Rust 代码（已删，在 git 历史里能找到）一样，用系统的 `open` 命令，应用只能从下面的固定列表里选。
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { mt } from "./i18n/index.ts";

/** 「打开方式」里列的应用：只列本机装了的。名字就是 `open -a` 认的应用名。 */
const KNOWN_APPS: [name: string, bundles: string[]][] = [
  ["Visual Studio Code", ["/Applications/Visual Studio Code.app"]],
  ["Cursor", ["/Applications/Cursor.app"]],
  ["Zed", ["/Applications/Zed.app"]],
  ["Sublime Text", ["/Applications/Sublime Text.app"]],
  ["Xcode", ["/Applications/Xcode.app"]],
  ["TextEdit", ["/System/Applications/TextEdit.app", "/Applications/TextEdit.app"]],
];

function existing(path: string): string {
  if (!isAbsolute(path) || !existsSync(path)) throw new Error(mt("files.notFound"));
  return path;
}

function open(args: string[]): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile("/usr/bin/open", args, (error) =>
      error ? reject(new Error(mt("files.openFailed"))) : resolve(),
    ),
  );
}

/** 本机装了的「打开方式」应用。 */
export function openWithApps(): string[] {
  return KNOWN_APPS.filter(([, bundles]) => bundles.some((bundle) => existsSync(bundle))).map(
    ([name]) => name,
  );
}

/** 用指定应用打开；不给应用就用系统默认的。应用只能是上面列表里的。 */
export function openWith(path: string, app: string | null): Promise<void> {
  const target = existing(path);
  if (app === null) return open([target]);
  if (!KNOWN_APPS.some(([name]) => name === app)) throw new Error(mt("files.unsupportedApp"));
  return open(["-a", app, target]);
}

/** 在 Finder 里选中这个文件或文件夹。 */
export function reveal(path: string): Promise<void> {
  return open(["-R", existing(path)]);
}
