/**
 * 用法：在 packages/tokens 目录下执行 `pnpm build`
 * 输出到 generated/，以及 iOS 工程的 Assets.xcassets（颜色），都提交进仓库。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildIosColors, IOS_ASSETS_DIR } from "./build-ios-colors.ts";
import { buildTokensCss } from "./build-tokens.ts";

const { tokensCss, tailwindCss } = await buildTokensCss();
writeFileSync(new URL("../generated/tokens.css", import.meta.url), tokensCss);
writeFileSync(new URL("../generated/tailwind-theme.css", import.meta.url), tailwindCss);
console.log("已生成 generated/tokens.css、generated/tailwind-theme.css");

const iosColors = buildIosColors();
for (const [relative, content] of iosColors) {
  const file = new URL(relative, IOS_ASSETS_DIR);
  mkdirSync(dirname(file.pathname), { recursive: true });
  writeFileSync(file, content);
}
console.log(`已生成 iOS 颜色 ${iosColors.size} 个文件（apps/ios/SoloLab/Assets.xcassets）`);
