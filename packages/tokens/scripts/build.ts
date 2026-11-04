/**
 * 用法：在 packages/tokens 目录下执行 `pnpm build`
 * 输出到 generated/，提交进仓库。
 */
import { writeFileSync } from "node:fs";
import { buildTokensCss } from "./build-tokens.ts";

const { tokensCss, tailwindCss } = await buildTokensCss();
writeFileSync(new URL("../generated/tokens.css", import.meta.url), tokensCss);
writeFileSync(new URL("../generated/tailwind-theme.css", import.meta.url), tailwindCss);
console.log("已生成 generated/tokens.css、generated/tailwind-theme.css");
