/**
 * 启用仓库自带的 .githooks（零第三方依赖），由 pnpm install（prepare）或 pnpm hooks:install 自动调用。
 * CI 环境或没有 .git 目录时自动跳过。
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ci = process.env.CI?.trim();
if (ci && ci.toLowerCase() !== "false") {
  process.exit(0);
}

const root = fileURLToPath(new URL("..", import.meta.url));
if (!existsSync(join(root, ".git"))) {
  process.exit(0);
}

const prePush = join(root, ".githooks", "pre-push");
if (existsSync(prePush)) {
  chmodSync(prePush, 0o755);
}

try {
  const current = execFileSync("git", ["config", "--local", "--get", "core.hooksPath"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  if (current === ".githooks") {
    process.exit(0);
  }
} catch {
  // 未设置过 core.hooksPath，继续配置
}

execFileSync("git", ["config", "--local", "core.hooksPath", ".githooks"], {
  cwd: root,
  stdio: "inherit",
});
console.log("✓ 已启用仓库 Git Hook（core.hooksPath = .githooks）");
