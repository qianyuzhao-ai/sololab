/**
 * pnpm dev:desktop 用：先要有 apps/web 的 Vite 在 5173 跑着（根目录的 dev:desktop 会一起起）。
 */
import { spawn } from "node:child_process";

const child = spawn("electron-vite", ["dev", ...process.argv.slice(2)], {
  env: {
    ...process.env,
    SOLOLAB_RENDERER_URL: process.env.SOLOLAB_RENDERER_URL ?? "http://localhost:5173",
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
