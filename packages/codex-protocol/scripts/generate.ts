/**
 * 用固定版本的 Codex 生成 app-server 协议的 TypeScript 类型，写到 generated/。
 * 升级 Codex 后跑一遍，再跑 typecheck，协议哪里变了编译器会报出来。
 *
 * 不加 --experimental：标成实验性的方法和字段先不用，它们随时会变。
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { codexBin, generatedDir, pin } from "./runtime.ts";

rmSync(generatedDir, { recursive: true, force: true });
execFileSync(codexBin, ["app-server", "generate-ts", "--out", generatedDir], { stdio: "inherit" });
console.log(`已用 Codex ${pin.version} 生成类型到 ${generatedDir}`);
