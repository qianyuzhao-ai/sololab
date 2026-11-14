/**
 * 打完包以后查一遍：主进程用到的第三方库，在包里是不是都加载得了。
 *
 * 为什么要查：开发时库是从仓库的 node_modules 里找的，什么都找得到；打包时只带 package.json
 * 里 dependencies 列出来的那些（和它们依赖的）。有的库需要的东西没写在自己的依赖里
 * （比如 @blocknote/react 要 react，却只写成「请使用方自己装」），开发时没事，装好的 App 一启动就崩。
 * 2026-11-14 就这么崩过一次，所以装进「应用程序」之前先在这里拦住。
 *
 * 用法：用打好的 App 自己的程序、以普通 Node 的方式跑这个脚本，参数是包里 app.asar 的路径。
 *   ELECTRON_RUN_AS_NODE=1 SoloLab.app/Contents/MacOS/SoloLab check-packaged.mjs <app.asar>
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const asar = process.argv[2];
if (!asar) {
  console.error("要给 app.asar 的路径");
  process.exit(1);
}
const entry = join(asar, "out", "main", "index.js");
const require = createRequire(entry);

// 主进程打包后的文件里，没被打进去、运行时才去找的库，都是 from "名字" 或 import("名字") 的样子。
const source = readFileSync(entry, "utf8");
const names = new Set();
for (const match of source.matchAll(/(?:from|import)\s*\(?\s*["']([^"'./][^"']*)["']/g)) {
  const name = match[1];
  // Node 自带的和 electron 不用查：electron 只在真正的主进程里才有。
  if (name.startsWith("node:") || name === "electron") continue;
  names.add(name);
}

let failed = false;
for (const name of [...names].sort()) {
  try {
    await import(require.resolve(name));
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed = true;
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    console.error(`  ✗ ${name}：${reason}`);
  }
}
if (failed) {
  console.error(
    "\n有库在打好的包里加载不了。多半是缺依赖：把报错里说找不到的包加进 apps/desktop 的 dependencies。",
  );
  process.exit(1);
}
