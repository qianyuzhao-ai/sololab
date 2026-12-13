/**
 * 1. node-pty 1.1.0 发布包里的 spawn-helper 没有可执行权限，装完以后开终端会报 `posix_spawnp failed`，这里自动补上权限；
 * 2. pnpm 重建 node_modules 并命中本地 store 复用时，偶尔会跳过 electron 自身的 postinstall 导致缺少 `path.txt`，
 *    在非 CI 环境（未设 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`）下自动兜底补跑一次 `electron/install.js`。
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const prebuilds = join(dirname(require.resolve("node-pty/package.json")), "prebuilds");
if (existsSync(prebuilds)) {
  for (const platform of readdirSync(prebuilds)) {
    const helper = join(prebuilds, platform, "spawn-helper");
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
}

if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD !== "1") {
  const electronDir = dirname(require.resolve("electron/package.json"));
  const pathTxt = join(electronDir, "path.txt");
  const installJs = join(electronDir, "install.js");
  if (!existsSync(pathTxt) && existsSync(installJs)) {
    execFileSync(process.execPath, [installJs], { stdio: "inherit" });
  }
}
