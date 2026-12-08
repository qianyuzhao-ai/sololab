import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      setupFiles: ["./test/setup-locale.ts"],
      server: {
        // 官方浏览器包导入 buffer/，需要跟生产构建一样由 Vite 解析。
        deps: { inline: ["@blocknote/xl-docx-exporter"] },
      },
    },
  }),
);
