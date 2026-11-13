/**
 * 预加载脚本：在界面加载前运行，把白名单里的方法挂到 `window.sololab`。
 * 窗口开了 sandbox 和 contextIsolation，界面拿不到 ipcRenderer，只能调这里给的方法。
 */

import type { CenterEvent } from "@sololab/codex-protocol";
import { contextBridge, type IpcRendererEvent, ipcRenderer } from "electron";
import { type CodexRuntimeProgress, channels, type DesktopApi } from "../shared/api.ts";

/**
 * 调主进程。Electron 会把主进程抛的错包成「Error invoking remote method 'xxx': Error: 原因」，
 * 这里只留原因，界面直接显示就行。
 */
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    throw new Error(text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""));
  }
}

/** 订阅主进程推过来的事件，返回取消订阅的函数。 */
function on<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api: DesktopApi = {
  codex: {
    runtimeStatus: () => invoke(channels.codexRuntimeStatus),
    async installRuntime(onProgress) {
      const off = on<CodexRuntimeProgress>(channels.codexInstallProgress, onProgress);
      try {
        await invoke(channels.codexInstallRuntime);
      } finally {
        off();
      }
    },
    connect: () => invoke(channels.codexConnect),
    request: (method, params) => invoke(channels.codexRequest, method, params),
    respond: (id, reply) => invoke(channels.codexRespond, id, reply),
    onEvents: (listener) => on<CenterEvent[]>(channels.codexEvents, listener),
    restart: () => invoke(channels.codexRestart),
    stderr: () => invoke(channels.codexStderr),
    pickProject: () => invoke(channels.codexPickProject),
    pickAttachments: () => invoke(channels.codexPickAttachments),
    listProjectlessThreads: () => invoke(channels.codexProjectlessThreads),
  },
  app: {
    openExternal: (url) => invoke(channels.appOpenExternal, url),
    setTheme: (theme) => invoke(channels.appSetTheme, theme),
  },
};

contextBridge.exposeInMainWorld("sololab", api);
