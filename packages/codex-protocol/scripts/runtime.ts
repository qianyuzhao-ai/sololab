/**
 * 固定版本的 Codex 放在哪。版本号只写在 codex.json 一处。
 *
 * 本地开发时下载到仓库根目录的 .codex-runtime/（不提交），
 * 目录名带版本号，升级时新旧版本并存，不会互相覆盖。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type CodexPin = {
  version: string;
  target: string;
  package: string;
  tarball: string;
  integrity: string;
  downloadBytes: number;
};

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");

export const pin: CodexPin = JSON.parse(readFileSync(join(packageDir, "codex.json"), "utf8"));

/** 解压后的目录，结构跟 npm 包里的 vendor/<target>/ 一样：bin/、codex-path/、codex-resources/。 */
export const runtimeDir = join(packageDir, "..", "..", ".codex-runtime", pin.version, pin.target);

/** 可以用环境变量 CODEX_BIN 换成别的 codex，比如排查问题时用本机装的版本。 */
export const codexBin = process.env.CODEX_BIN ?? join(runtimeDir, "bin", "codex");

export const generatedDir = join(packageDir, "generated");
