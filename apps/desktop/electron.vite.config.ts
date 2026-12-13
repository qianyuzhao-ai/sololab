import { defineConfig } from "electron-vite";

/**
 * 只构建主进程和预加载脚本。界面是 apps/web：开发时 Electron 直接加载它的 Vite 地址，
 * 打包时（第 6 块）再把它的构建产物放进来。
 */
export default defineConfig({
  main: {
    build: {
      rollupOptions: { input: "src/main/index.ts" },
      // 工作区里的包是 TS 源码，Electron 运行时加载不了，要打进主进程的包里。
      externalizeDeps: {
        exclude: [
          "@sololab/agent-protocol",
          "@sololab/remote-protocol",
          "@agentclientprotocol/sdk",
        ],
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: "src/preload/index.ts",
        // 开了 sandbox 的窗口，预加载脚本只能是 CommonJS。
        output: { format: "cjs", entryFileNames: "[name].cjs" },
      },
    },
  },
});
