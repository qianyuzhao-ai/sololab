import { spawn } from "node:child_process";
import { join } from "node:path";
import { runtimeDir } from "../../../packages/codex-protocol/scripts/runtime.ts";

const child = spawn(
  "tauri",
  ["dev", "--config", "src-tauri/tauri.local.conf.json", ...process.argv.slice(2)],
  {
    env: {
      ...process.env,
      SOLOLAB_CODEX_BIN: process.env.SOLOLAB_CODEX_BIN ?? join(runtimeDir, "bin", "codex"),
    },
    stdio: "inherit",
  },
);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
});
