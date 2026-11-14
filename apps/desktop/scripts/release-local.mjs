/**
 * pnpm release:local：本机发布（docs/release.md 的 A 部分）。
 *
 * 1. 构建界面（apps/web）、主进程和预加载脚本；
 * 2. electron-builder 打包成 SoloLab.app 并签名（只出 App，不出 dmg，不公证）；
 *    然后检查签名，再检查主进程用到的库在包里都加载得了（scripts/check-packaged.mjs）；
 * 3. 退出正在跑的 SoloLab，换掉 /Applications/SoloLab.app，重新打开。
 *
 * 第 3 步交给一个脱离当前终端的后台进程做：你很可能就是在 SoloLab 自己的终端里跑这个命令，
 * SoloLab 一退出，它的终端（连同这个脚本）就没了。后台进程不受影响，日志写在
 * ~/Library/Logs/SoloLab/release-local.log。
 *
 * 加 --no-install 只打包、不安装。
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = fileURLToPath(new URL("..", import.meta.url));
const root = join(desktop, "..", "..");
const built = join(desktop, "release", "mac-arm64", "SoloLab.app");
const installed = "/Applications/SoloLab.app";
const install = !process.argv.includes("--no-install");

function run(title, command, args, cwd) {
  console.log(`\n▶ ${title}`);
  execFileSync(command, args, { cwd, stdio: "inherit" });
}

run("构建界面", "pnpm", ["--filter", "@sololab/web", "build"], root);
run("构建主进程和预加载脚本", "pnpm", ["build"], desktop);
run(
  "打包并签名",
  "pnpm",
  ["exec", "electron-builder", "--config", "electron-builder.json", "--mac", "--dir"],
  desktop,
);
run("检查签名", "codesign", ["--verify", "--deep", "--strict", built], desktop);
// 用打好的 App 自己的程序跑：主进程用到的库在包里都加载得了，才往下装。
console.log("\n▶ 检查主进程的依赖都打进去了");
execFileSync(
  join(built, "Contents", "MacOS", "SoloLab"),
  [
    join(desktop, "scripts", "check-packaged.mjs"),
    join(built, "Contents", "Resources", "app.asar"),
  ],
  { cwd: desktop, stdio: "inherit", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
);

if (!existsSync(built)) {
  console.error(`没找到打包结果：${built}`);
  process.exit(1);
}
if (!install) {
  console.log(`\n✓ 打包好了：${built}`);
  process.exit(0);
}

// 后台进程：等 SoloLab 退出 → 换掉旧的 → 重新打开。
const logDir = join(homedir(), "Library", "Logs", "SoloLab");
mkdirSync(logDir, { recursive: true });
const log = join(logDir, "release-local.log");
const script = `
set -u
echo "==== $(date '+%Y-%m-%d %H:%M:%S') 安装 SoloLab"
if pgrep -f "${installed}/Contents/MacOS/SoloLab" >/dev/null; then
  echo "退出正在运行的 SoloLab"
  osascript -e 'tell application id "app.sololab.desktop" to quit' || true
  for i in $(seq 1 60); do
    pgrep -f "${installed}/Contents/MacOS/SoloLab" >/dev/null || break
    sleep 0.5
  done
  if pgrep -f "${installed}/Contents/MacOS/SoloLab" >/dev/null; then
    echo "SoloLab 30 秒内没有退出，放弃安装。新版本还在 ${built}"
    exit 1
  fi
fi
rm -rf "${installed}"
ditto "${built}" "${installed}"
echo "已安装到 ${installed}"
open "${installed}"
echo "已重新打开"
`;
const out = openSync(log, "a");
const child = spawn("/bin/sh", ["-c", script], {
  detached: true,
  stdio: ["ignore", out, out],
});
child.unref();
console.log(`\n✓ 打包好了。正在后台退出旧版、安装、重新打开（日志：${log}）`);
