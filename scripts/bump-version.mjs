/**
 * 一键同步升级 apps/desktop 与 apps/web 的版本号。
 *
 * 用法：
 *   pnpm version:bump patch
 *   pnpm version:bump minor
 *   pnpm version:bump major
 *   pnpm version:bump 2.0.1          # 或 v2.0.1 / 2.1.0-beta.1
 *   pnpm version:bump patch --dry-run
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PACKAGE_FILES = ["apps/desktop/package.json", "apps/web/package.json"];

function readPackage(relativePath) {
  const fullPath = join(root, relativePath);
  const pkg = JSON.parse(readFileSync(fullPath, "utf8"));
  if (typeof pkg.version !== "string" || !pkg.version.trim()) {
    throw new Error(`${relativePath} 缺少有效的 version 字段`);
  }
  return { fullPath, pkg, version: pkg.version.trim() };
}

function resolveNextVersion(current, targetArg) {
  if (targetArg === "patch" || targetArg === "minor" || targetArg === "major") {
    const core = current.split("-", 1)[0];
    const parts = core.split(".").map((n) => Number.parseInt(n, 10));
    if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n) || n < 0)) {
      throw new Error(`当前版本号 ${current} 不是标准的 x.y.z 格式，请直接指定目标版本号`);
    }
    const [maj, min, pat] = parts;
    if (targetArg === "major") return `${maj + 1}.0.0`;
    if (targetArg === "minor") return `${maj}.${min + 1}.0`;
    return `${maj}.${min}.${pat + 1}`;
  }

  const normalized = targetArg.startsWith("v") ? targetArg.slice(1) : targetArg;
  if (!SEMVER_RE.test(normalized)) {
    throw new Error(
      `不支持的版本参数：${targetArg}。请使用 patch / minor / major 或合法版本号（如 2.0.1）`,
    );
  }
  return normalized;
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const positional = args.filter((arg) => arg !== "--dry-run");

if (positional.length !== 1) {
  console.error("用法：pnpm version:bump <patch|minor|major|x.y.z> [--dry-run]");
  process.exit(1);
}

const targetArg = positional[0].trim();
const packages = PACKAGE_FILES.map((file) => readPackage(file));
const currentVersions = new Set(packages.map((item) => item.version));

if (currentVersions.size !== 1) {
  console.error(
    `✗ 当前版本号不一致：${packages.map((p) => `${p.pkg.name}=${p.version}`).join(", ")}。请先手工对齐后再升级。`,
  );
  process.exit(1);
}

const currentVersion = packages[0].version;
const nextVersion = resolveNextVersion(currentVersion, targetArg);

if (nextVersion === currentVersion) {
  console.error(`✗ 目标版本号与当前版本相同（${currentVersion}），未做修改。`);
  process.exit(1);
}

if (dryRun) {
  console.log(`[dry-run] 将同步更新版本：${currentVersion} → ${nextVersion}`);
  for (const file of PACKAGE_FILES) {
    console.log(`  - ${file}`);
  }
  process.exit(0);
}

for (const item of packages) {
  item.pkg.version = nextVersion;
  writeFileSync(item.fullPath, `${JSON.stringify(item.pkg, null, 2)}\n`, "utf8");
}

console.log(`✓ 版本号已同步升级：${currentVersion} → ${nextVersion}`);
for (const file of PACKAGE_FILES) {
  console.log(`  - ${file}`);
}
console.log("");
console.log("下一步发版提醒：");
console.log("  1. 提交改动并通过 PR 合入 main；");
console.log(
  `  2. 切到最新 main 后执行：git tag v${nextVersion} && git push origin v${nextVersion}`,
);
