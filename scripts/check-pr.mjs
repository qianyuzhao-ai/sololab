/**
 * PR 前本地全量检查：在推送到 GitHub 之前先跑一遍本地可做的检查与测试，减少远端 CI 压力。
 * 顺序：版本号一致性 → Biome 检查 → 类型检查 → 全量单元测试 → 前端与桌面端构建。
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const steps = [
  ["校验版本号一致", "pnpm", ["version:check"]],
  ["代码与格式检查（Biome）", "pnpm", ["lint"]],
  ["类型检查", "pnpm", ["typecheck"]],
  ["单元测试", "pnpm", ["test"]],
  ["构建网页与桌面端", "pnpm", ["build"]],
];

const startedAt = Date.now();
for (const [title, command, args] of steps) {
  console.log(`\n▶ ${title}`);
  execFileSync(command, args, { cwd: root, stdio: "inherit" });
}

const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(`\n✓ PR 前本地检查全部通过（用时 ${seconds}s）`);
