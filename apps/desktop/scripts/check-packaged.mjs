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
import { readFileSync, realpathSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/**
 * 从主进程打包后的代码里，挑出运行时才加载的外部库名。
 * 用 TypeScript 把代码解析成语法树（AST，就是按代码结构拆开的树形结构），
 * 只认真正的 import / export 语句，不拿正则硬扫，免得把普通字符串或注释误当成模块名。
 */
export function extractExternalModules(source) {
  const sourceFile = ts.createSourceFile(
    "index.js",
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JS,
  );
  const names = new Set();

  function record(spec) {
    if (!spec || spec.startsWith(".") || spec.startsWith("/")) return;
    // Node 自带的和 electron 不用查：electron 只在真正的主进程里才有。
    if (spec.startsWith("node:") || isBuiltin(spec) || spec === "electron") return;
    names.add(spec);
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      record(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      record(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      record(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return [...names].sort();
}

async function main() {
  const asar = process.argv[2];
  if (!asar) {
    console.error("要给 app.asar 的路径");
    process.exit(1);
  }
  const entry = join(resolve(asar), "out", "main", "index.js");
  const require = createRequire(entry);

  const source = readFileSync(entry, "utf8");
  const names = extractExternalModules(source);

  let failed = false;
  for (const name of names) {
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
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  await main();
}
