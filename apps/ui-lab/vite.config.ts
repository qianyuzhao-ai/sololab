import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import webPkg from "../web/package.json" with { type: "json" };

const webSrcDir = fileURLToPath(new URL("../web/src", import.meta.url));
const webPublicDir = fileURLToPath(new URL("../web/public", import.meta.url));
const labSrcDir = fileURLToPath(new URL("./src", import.meta.url));
const overridesDir = fileURLToPath(new URL("./src/overrides", import.meta.url));
const repoRootDir = fileURLToPath(new URL("../..", import.meta.url));

const VIRTUAL_META_ID = "virtual:ui-lab-meta";
const RESOLVED_VIRTUAL_META_ID = `\0${VIRTUAL_META_ID}`;

function listOverrideFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const result: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === ".gitkeep" || name === ".DS_Store") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      result.push(...listOverrideFiles(full, base));
    } else if (st.isFile()) {
      result.push(relative(base, full).split(sep).join("/"));
    }
  }
  return result.sort();
}

function splitIdAndQuery(id: string): { cleanId: string; query: string } {
  const idx = id.indexOf("?");
  if (idx === -1) return { cleanId: id, query: "" };
  return { cleanId: id.slice(0, idx), query: id.slice(idx) };
}

function isInsideDir(filePath: string, dir: string): boolean {
  const rel = relative(dir, filePath);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep);
}

/**
 * 同名影子覆写插件：
 * - 默认加载 apps/web/src 下的真实整站代码；
 * - 只要 apps/ui-lab/src/overrides/<相同相对路径> 下放了文件，自动优先加载该覆写副本；
 * - 覆写文件内部的相对路径导入若在 overrides/ 下不存在，自动回退到 apps/web/src 对应目录解析；
 * - 支持在浏览器悬浮胶囊里一键热切换「覆写版 / 现网原版（Baseline）」做原地对比。
 */
function shadowOverridesPlugin(): Plugin {
  let overridesEnabled = true;

  return {
    name: "sololab-ui-lab-shadow-overrides",
    enforce: "pre",
    resolveId: async function (source, importer, options) {
      if (source === VIRTUAL_META_ID) {
        return RESOLVED_VIRTUAL_META_ID;
      }
      if (source.startsWith("\0")) return null;

      const cleanImporter = importer ? splitIdAndQuery(importer).cleanId : undefined;

      // 1. 当覆写文件内部发起导入时：
      // - 相对路径优先找 overrides/ 同级，没有就回退到 apps/web/src 对应目录；
      // - 裸包名（如 sonner、react-resizable-panels 等仅装在 apps/web 的依赖）找不到时回退到 apps/web/src 视角解析
      if (cleanImporter && isInsideDir(cleanImporter, overridesDir)) {
        if (source.startsWith("./") || source.startsWith("../")) {
          if (overridesEnabled) {
            const inOverrides = await this.resolve(source, cleanImporter, {
              ...options,
              skipSelf: true,
            });
            if (inOverrides && existsSync(splitIdAndQuery(inOverrides.id).cleanId)) {
              return inOverrides;
            }
          }
          const relImporter = relative(overridesDir, cleanImporter);
          const mappedWebImporter = join(webSrcDir, relImporter);
          const inWeb = await this.resolve(source, mappedWebImporter, {
            ...options,
            skipSelf: true,
          });
          if (!inWeb) return null;
          if (!overridesEnabled) return inWeb;

          const { cleanId, query } = splitIdAndQuery(inWeb.id);
          if (isInsideDir(cleanId, webSrcDir)) {
            const candidate = join(overridesDir, relative(webSrcDir, cleanId));
            if (existsSync(candidate) && statSync(candidate).isFile()) {
              return `${candidate}${query}`;
            }
          }
          return inWeb;
        }

        const direct = await this.resolve(source, cleanImporter, {
          ...options,
          skipSelf: true,
        });
        if (direct) return direct;
        const mappedWebImporter = join(webSrcDir, relative(overridesDir, cleanImporter));
        return this.resolve(source, mappedWebImporter, { ...options, skipSelf: true });
      }

      if (!overridesEnabled) return null;

      // 2. 常规导入：若解析落到 apps/web/src/<rel>，且 overrides/<rel> 存在同名文件，则劫持到 overrides
      const resolved = await this.resolve(source, importer, {
        ...options,
        skipSelf: true,
      });
      if (!resolved || resolved.external) return null;

      const { cleanId, query } = splitIdAndQuery(resolved.id);
      if (!isInsideDir(cleanId, webSrcDir)) return null;

      const rel = relative(webSrcDir, cleanId);
      const candidate = join(overridesDir, rel);
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return `${candidate}${query}`;
      }
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_META_ID) return null;
      const files = listOverrideFiles(overridesDir);
      return `export const overridesEnabled = ${JSON.stringify(overridesEnabled)};
export const overrideFiles = ${JSON.stringify(files)};`;
    },
    configureServer(server) {
      server.watcher.add(overridesDir);
      const reloadForOverrideChange = (filePath: string) => {
        if (!isInsideDir(filePath, overridesDir)) return;
        server.moduleGraph.invalidateAll();
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", reloadForOverrideChange);
      server.watcher.on("unlink", reloadForOverrideChange);

      server.middlewares.use("/__ui_lab/toggle-overrides", (req, res, next) => {
        if (req.method !== "POST") {
          next();
          return;
        }
        overridesEnabled = !overridesEnabled;
        server.moduleGraph.invalidateAll();
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            overridesEnabled,
            overrideFiles: listOverrideFiles(overridesDir),
          }),
        );
      });
    },
  };
}

export default defineConfig({
  plugins: [shadowOverridesPlugin(), react(), tailwindcss()],
  publicDir: webPublicDir,
  resolve: {
    alias: {
      "@": webSrcDir,
      "@lab": labSrcDir,
    },
    dedupe: ["react", "react-dom", "@tanstack/react-query", "@tanstack/react-router"],
  },
  define: {
    __APP_VERSION__: JSON.stringify(`${webPkg.version}-ui-lab`),
    "process.env.IS_PREACT": JSON.stringify("false"),
  },
  server: {
    port: 5174,
    strictPort: true,
    fs: {
      allow: [repoRootDir],
    },
  },
});
