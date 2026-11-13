/**
 * node-pty 1.1.0 发布包里的 spawn-helper 没有可执行权限，装完以后开终端会报 `posix_spawnp failed`。
 * 每次 pnpm install 以后补上权限。node-pty 修好以后可以删掉这个脚本。
 */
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
