/**
 * 预加载脚本挂在 `window.sololab` 上的接口。界面只能通过它用本机能力，碰不到 Node。
 *
 * 只放类型，主进程、预加载脚本和界面（apps/web）共用这一份。
 * 加新接口时，三处要一起改：这里的类型、preload/index.ts、main 里对应的 ipcMain.handle。
 */

/** 固定版本的 Codex 在本机装没装。 */
export type CodexRuntimeStatus = { installed: boolean; version: string; downloadBytes: number };

export type CodexRuntimeProgress =
  | { stage: "downloading"; bytes: number }
  | { stage: "verifying" | "extracting" };

export type AttachmentKind = "folder" | "file" | "image";

export type ThemeSource = "system" | "light" | "dark";

export interface DesktopApi {
  codex: {
    runtimeStatus(): Promise<CodexRuntimeStatus>;
    /** 下载、校验、解压固定版本的 Codex。进度通过回调报给界面。 */
    installRuntime(onProgress: (progress: CodexRuntimeProgress) => void): Promise<void>;
    /** 拉起 app-server。已经在跑就什么都不做。 */
    start(): Promise<void>;
    /** 往 app-server 写一行 JSON。必须是单行，不超过 8 MB。 */
    send(message: string): Promise<void>;
    stop(): Promise<void>;
    /** app-server 最近的 stderr，排查问题用。 */
    stderr(): Promise<string[]>;
    onMessage(listener: (line: string) => void): () => void;
    onClosed(listener: (reason: string) => void): () => void;
    pickProject(): Promise<string | null>;
    pickAttachments(): Promise<[path: string, kind: AttachmentKind][]>;
    /** Codex 桌面端记的「不属于任何项目」的会话 id。 */
    listProjectlessThreads(): Promise<string[]>;
  };
  app: {
    /** 用系统浏览器打开链接，只接受 http 和 https。 */
    openExternal(url: string): Promise<void>;
    /** 让窗口外观（红绿灯等）跟界面的深浅色一致。 */
    setTheme(theme: ThemeSource): Promise<void>;
  };
}

/** IPC 频道名。只在主进程和预加载脚本里用。 */
export const channels = {
  codexRuntimeStatus: "codex:runtime-status",
  codexInstallRuntime: "codex:install-runtime",
  codexInstallProgress: "codex:install-progress",
  codexStart: "codex:start",
  codexSend: "codex:send",
  codexStop: "codex:stop",
  codexStderr: "codex:stderr",
  codexMessage: "codex:message",
  codexClosed: "codex:closed",
  codexPickProject: "codex:pick-project",
  codexPickAttachments: "codex:pick-attachments",
  codexProjectlessThreads: "codex:projectless-threads",
  appOpenExternal: "app:open-external",
  appSetTheme: "app:set-theme",
} as const;
