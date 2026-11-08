/**
 * 下载 codex.json 里固定的 Codex 版本到 .codex-runtime/，校验 npm 的 sha512 后再解压。
 * 已经下载过就跳过。用法：pnpm --filter @sololab/codex-protocol codex:download
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { codexBin, pin, runtimeDir } from "./runtime.ts";

if (existsSync(join(runtimeDir, "bin", "codex"))) {
  console.log(`Codex ${pin.version} 已经在 ${runtimeDir}`);
  process.exit(0);
}

console.log(
  `下载 ${pin.package}（约 ${Math.round(pin.downloadBytes / 1_000_000)} MB，解压后约 340MB）……`,
);
const response = await fetch(pin.tarball);
if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());

const [algorithm, expected] = pin.integrity.split("-", 2);
if (algorithm !== "sha512" || !expected) throw new Error("codex.json 里的 integrity 格式不对");
const actual = createHash("sha512").update(bytes).digest("base64");
if (actual !== expected) throw new Error("校验和对不上，文件可能被改过，已停止");

const work = mkdtempSync(join(tmpdir(), "sololab-codex-"));
try {
  const archive = join(work, "codex.tgz");
  writeFileSync(archive, bytes);
  execFileSync("tar", ["-xzf", archive, "-C", work, `package/vendor/${pin.target}`]);
  mkdirSync(dirname(runtimeDir), { recursive: true });
  rmSync(runtimeDir, { recursive: true, force: true });
  renameSync(join(work, "package", "vendor", pin.target), runtimeDir);
} finally {
  rmSync(work, { recursive: true, force: true });
}

const version = execFileSync(codexBin, ["--version"], { encoding: "utf8" }).trim();
console.log(`已就绪：${version}（${runtimeDir}）`);
