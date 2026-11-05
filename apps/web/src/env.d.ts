/// <reference types="vite/client" />

/** 构建时由 vite.config.ts 注入，等于 apps/web/package.json 里的 version。 */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** 服务端地址。只有 Mac App 打包时设（见 package.json 的 build:desktop），网页版留空走同源。 */
  readonly VITE_API_BASE?: string;
}
