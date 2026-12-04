/**
 * 校验 apps/desktop 与 apps/web 的 package.json 版本号一致。
 * 可选传 `--tag <tagName>`（如 v2.0.0），同时校验 tag 与两处 package.json 版本一致。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

function readVersion(relativePath) {
  const pkg = JSON.parse(readFileSync(join(root, relativePath), "utf8"));
  if (typeof pkg.version !== "string" || !pkg.version.trim()) {
    throw new Error(`${relativePath} 缺少有效的 version 字段`);
  }
  return pkg.version.trim();
}

function parseTagArg(argv) {
  const idx = argv.indexOf("--tag");
  if (idx === -1) return undefined;
  const raw = argv[idx + 1]?.trim();
  if (!raw) {
    throw new Error("使用 --tag 时必须提供 tag 名称，例如 --tag v2.0.0");
  }
  return raw;
}

const desktopVersion = readVersion("apps/desktop/package.json");
const webVersion = readVersion("apps/web/package.json");

if (desktopVersion !== webVersion) {
  console.error(`✗ 版本号不一致：apps/desktop (${desktopVersion}) !== apps/web (${webVersion})`);
  process.exit(1);
}

const tag = parseTagArg(process.argv.slice(2));
if (tag) {
  const tagVersion = tag.startsWith("v") ? tag.slice(1) : tag;
  if (tagVersion !== desktopVersion) {
    console.error(
      `✗ Git Tag (${tag}) 对应的版本 ${tagVersion} 与 package.json (${desktopVersion}) 不一致`,
    );
    process.exit(1);
  }
  console.log(`✓ 版本号一致：${desktopVersion}（tag: ${tag}）`);
} else {
  console.log(`✓ 版本号一致：${desktopVersion}`);
}
