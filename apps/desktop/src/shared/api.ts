import type {
  CenterEvent,
  InitializeResponse,
  RequestId,
  RequestOutcome,
  ServerReply,
} from "@sololab/codex-protocol";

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
    /**
     * 下面四个就是 Codex 中心的 CodexCenterPort（packages/codex-protocol/src/center.ts），
     * 界面拿它构造 RemoteCodexClient。真正的 CodexClient 在主进程的 Codex 中心里。
     */
    /** 确保 app-server 在跑、握过手。并且从现在起把中心的事件推给这个页面。 */
    connect(): Promise<InitializeResponse>;
    request(method: string, params: unknown): Promise<RequestOutcome>;
    respond(id: RequestId, reply: ServerReply): Promise<void>;
    /** 中心的事件，一批一批来（通知每 16ms 合并一次）。 */
    onEvents(listener: (events: CenterEvent[]) => void): () => void;
    /** 重启 app-server，比如登录状态变了要让它重新读。 */
    restart(): Promise<void>;
    /** app-server 最近的 stderr，排查问题用。 */
    stderr(): Promise<string[]>;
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
  codexConnect: "codex:connect",
  codexRequest: "codex:request",
  codexRespond: "codex:respond",
  codexEvents: "codex:events",
  codexRestart: "codex:restart",
  codexStderr: "codex:stderr",
  codexPickProject: "codex:pick-project",
  codexPickAttachments: "codex:pick-attachments",
  codexProjectlessThreads: "codex:projectless-threads",
  appOpenExternal: "app:open-external",
  appSetTheme: "app:set-theme",
} as const;
