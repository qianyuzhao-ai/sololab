/**
 * 固定版本的 Codex：放在哪、装没装、怎么下载。版本只写在 packages/codex-protocol/codex.json。
 *
 * 跟原来 Rust 版（src-tauri/src/codex/runtime.rs）的规矩一样：
 * - 装在 ~/Library/Application Support/app.sololab.desktop/codex/<版本>/，跟 Tauri 版是同一个目录，装过的不用重下；
 * - 开发时用环境变量 SOLOLAB_CODEX_BIN 指到仓库里 .codex-runtime/ 下载好的那份；
 * - 下载地址只认 codex.json 里写死的，校验 sha512 再解压，不接受界面传来的地址；
 * - 启动前跑一次 `codex --version`，版本对不上就不启动。
 */
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import pinJson from "../../../../packages/codex-protocol/codex.json" with { type: "json" };
import type { CodexRuntimeProgress, CodexRuntimeStatus } from "../shared/api.ts";
import type { Launch } from "./codex-bridge.ts";

const run = promisify(execFile);
const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;

type Pin = {
  version: string;
  target: string;
  tarball: string;
  integrity: string;
  downloadBytes: number;
};

export const pin: Pin = pinJson;

export class CodexRuntime {
  #installing: Promise<void> | undefined;

  readonly root: string;

  /** root：放各个版本的目录，比如 ~/Library/Application Support/app.sololab.desktop/codex。 */
  constructor(root: string) {
    this.root = root;
  }

  /** 开发时可以用 SOLOLAB_CODEX_BIN 换成仓库里下载好的那份。 */
  bin(): string {
    return process.env.SOLOLAB_CODEX_BIN || join(this.root, pin.version, "bin", "codex");
  }

  status(): CodexRuntimeStatus {
    return {
      installed: existsSync(this.bin()),
      version: pin.version,
      downloadBytes: pin.downloadBytes,
    };
  }

  /** 检查版本，返回拉起 app-server 的命令。 */
  async launch(): Promise<Launch> {
    const bin = this.bin();
    if (!existsSync(bin)) throw new Error("Codex 还没下载，请先下载固定版本的运行时");
    await checkVersion(bin);
    return { bin, args: ["app-server", "--listen", "stdio://"], env: codexEnv() };
  }

  install(onProgress: (progress: CodexRuntimeProgress) => void): Promise<void> {
    if (this.#installing) return Promise.reject(new Error("Codex 正在安装"));
    this.#installing = this.#install(onProgress).finally(() => {
      this.#installing = undefined;
    });
    return this.#installing;
  }

  async #install(onProgress: (progress: CodexRuntimeProgress) => void): Promise<void> {
    if (existsSync(this.bin())) return;
    if (process.env.SOLOLAB_CODEX_BIN) {
      throw new Error("开发运行时路径不可用，请检查 SOLOLAB_CODEX_BIN。");
    }
    if (process.platform !== "darwin" || process.arch !== "arm64") {
      throw new Error("此版本只提供 Apple 芯片 Mac 的 Codex 运行时。");
    }
    await mkdir(this.root, { recursive: true });
    const archive = join(this.root, `.${randomUUID()}.tgz`);
    const staging = join(this.root, `.${pin.version}.installing`);
    try {
      await download(pin.tarball, archive, onProgress);
      onProgress({ stage: "verifying" });
      await verify(archive, pin.integrity);
      onProgress({ stage: "extracting" });
      await rm(staging, { recursive: true, force: true });
      await mkdir(staging, { recursive: true });
      await run("/usr/bin/tar", [
        "-xzf",
        archive,
        "-C",
        staging,
        "--strip-components",
        "3",
        "--",
        `package/vendor/${pin.target}`,
      ]).catch(() => {
        throw new Error("无法解压 Codex 运行时，请重试。");
      });
      await checkVersion(join(staging, "bin", "codex"));
      await rename(staging, join(this.root, pin.version));
    } finally {
      await rm(archive, { force: true });
      await rm(staging, { recursive: true, force: true });
    }
  }
}

/** 用 Codex 的默认目录 ~/.codex，共用用户的登录、历史和配置，所以去掉 CODEX_HOME。 */
function codexEnv(): NodeJS.ProcessEnv {
  const { CODEX_HOME: _, ...env } = process.env;
  return env;
}

async function checkVersion(bin: string) {
  let stdout: string;
  try {
    ({ stdout } = await run(bin, ["--version"], { env: codexEnv(), timeout: 5000 }));
  } catch (error) {
    throw new Error(`无法执行 Codex：${error instanceof Error ? error.message : error}`);
  }
  if (stdout.trim() !== `codex-cli ${pin.version}`) {
    throw new Error(`Codex 版本不匹配，需要 ${pin.version}`);
  }
}

async function download(
  url: string,
  path: string,
  onProgress: (progress: CodexRuntimeProgress) => void,
) {
  onProgress({ stage: "downloading", bytes: 0 });
  const response = await fetch(url, { signal: AbortSignal.timeout(15 * 60 * 1000) }).catch(() => {
    throw new Error("Codex 下载失败，请检查网络后重试。");
  });
  if (!response.ok || !response.body) throw new Error("Codex 下载失败，请检查网络后重试。");
  let bytes = 0;
  let reported = 0;
  const count = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > MAX_ARCHIVE_BYTES) return callback(new Error("Codex 下载包太大，已停止"));
      // 每 1 MB 报一次进度，不要每个分片都发一次 IPC。
      if (bytes - reported >= 1024 * 1024) {
        reported = bytes;
        onProgress({ stage: "downloading", bytes });
      }
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), count, createWriteStream(path));
  onProgress({ stage: "downloading", bytes });
}

export async function verify(path: string, integrity: string) {
  const [algorithm, expected] = integrity.split("-", 2);
  if (algorithm !== "sha512" || !expected) throw new Error("Codex 校验值格式无效");
  const hash = createHash("sha512");
  await pipeline(createReadStream(path), hash);
  if (hash.digest("base64") !== expected) throw new Error("Codex 下载包校验失败，请重试。");
}
