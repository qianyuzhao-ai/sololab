/**
 * pnpm dev:electron 用：先要有 apps/web 的 Vite 在 5173 跑着（根目录的 dev:electron 会一起起）。
 * 跟 dev.mjs 一样，让 App 用仓库里 .codex-runtime/ 下载好的固定版本 Codex。
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../../../", import.meta.url);
const { version, target } = JSON.parse(
  readFileSync(new URL("packages/codex-protocol/codex.json", root), "utf8"),
);
const codexBin = fileURLToPath(new URL(`.codex-runtime/${version}/${target}/bin/codex`, root));

const child = spawn("electron-vite", ["dev", ...process.argv.slice(2)], {
  env: {
    ...process.env,
    SOLOLAB_RENDERER_URL: process.env.SOLOLAB_RENDERER_URL ?? "http://localhost:5173",
    SOLOLAB_CODEX_BIN: process.env.SOLOLAB_CODEX_BIN ?? codexBin,
  },
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
});
