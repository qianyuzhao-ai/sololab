import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import webPkg from "../web/package.json" with { type: "json" };

const webSrcDir = fileURLToPath(new URL("../web/src", import.meta.url));
const webPublicDir = fileURLToPath(new URL("../web/public", import.meta.url));
const labSrcDir = fileURLToPath(new URL("./src", import.meta.url));
const repoRootDir = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 复用主应用的静态资源（如图标 SVG）
  publicDir: webPublicDir,
  resolve: {
    alias: {
      // 直接复刻 apps/web 的 @/ 别名，这样引入的真实业务组件内部引用也能原样解析
      "@": webSrcDir,
      "@lab": labSrcDir,
    },
    // 确保实验台和 apps/web 共用同一份 React 实例，避免跨目录引用时出现 Hooks 报错
    dedupe: ["react", "react-dom"],
  },
  define: {
    __APP_VERSION__: JSON.stringify(`${webPkg.version}-ui-lab`),
    "process.env.IS_PREACT": JSON.stringify("false"),
  },
  server: {
    // 独立端口，避免跟 pnpm dev / pnpm dev:desktop（5173）撞端口
    port: 5174,
    strictPort: true,
    fs: {
      allow: [repoRootDir],
    },
  },
});
