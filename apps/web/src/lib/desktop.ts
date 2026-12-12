/**
 * Coding 工作台用到的本机能力，都经 Mac App（Electron）预加载脚本挂的 `window.sololab` 调主进程。
 * 页面里统一调这里的函数，不直接碰 `window.sololab`。
 */
import type {
  AttachmentKind,
  BrowserChatCaptureResult,
  BrowserControlEvent,
  BrowserEmulationInput,
  BrowserEmulationState,
  BrowserEvent,
  BrowserPickedElement,
  BrowserRect,
  DesktopNotificationClickEvent,
  DesktopNotificationInput,
  DesktopNotificationResult,
  FileDirectoryEntry,
  FileReadResult,
  FileSearchHit,
  FileWatchEvent,
  GitActionMessageResult,
  GitBranchActionResult,
  GitBranchesInfo,
  GitChangedFile,
  GitCommitActionInput,
  GitCommitDetail,
  GitCommitInput,
  GitCreateBranchInput,
  GitCreateWorktreeInput,
  GitDeleteBranchInput,
  GitDiscardInput,
  GitExecResult,
  GitFetchInput,
  GitFileDiffResult,
  GitFileDiffTarget,
  GitLogQuery,
  GitLogResult,
  GitMergeInput,
  GitOperationContinueInput,
  GitPullInput,
  GitPushInput,
  GitRebaseInput,
  GitRenameBranchInput,
  GitRepoOverview,
  GitStageInput,
  GitStashActionInput,
  GitSwitchBranchInput,
  GitTagActionInput,
  GitUnstageInput,
  GitUpdateBranchInput,
  LocalePreference,
  TerminalEvent,
} from "@sololab/desktop/api";
import { desktop } from "./platform.ts";
import type { Preferences } from "./preferences.ts";

// ---- Agent 项目与附件 ----

export function pickProject(): Promise<string | null> {
  return desktop().agent.pickProject();
}

/** 选一个文件夹，取消时是 null。 */
export function pickFolder(title: string): Promise<string | null> {
  return desktop().agent.pickFolder(title);
}

export function pickAttachments(): Promise<[path: string, kind: AttachmentKind][]> {
  return desktop().agent.pickAttachments();
}

export function droppedAttachments(files: File[]): Promise<[path: string, kind: AttachmentKind][]> {
  return desktop().agent.droppedAttachments(files);
}

export function pastedAttachments(files: File[]): Promise<[path: string, kind: AttachmentKind][]> {
  return desktop().agent.pastedAttachments(files);
}

export function pasteClipboardImages(): Promise<[path: string, kind: AttachmentKind][]> {
  return desktop().agent.pasteClipboardImages();
}

// ---- 窗口和系统 ----

/** 用系统浏览器打开链接。 */
export function openExternal(url: string): Promise<void> {
  return desktop().app.openExternal(url);
}

/** 让窗口外观（红绿灯、标题栏）跟界面的深浅色一致。 */
export function syncWindowTheme(theme: Preferences["theme"]): Promise<void> {
  return desktop().app?.setTheme?.(theme) ?? Promise.resolve();
}

/** 把语言偏好同步给主进程，用于刷新原生顶部菜单栏、托盘提示与系统弹窗。 */
export function syncWindowLocale(locale: LocalePreference): Promise<void> {
  return desktop().app?.setLocale?.(locale) ?? Promise.resolve();
}

/** 请求主进程发起原生桌面通知。 */
export function showDesktopNotification(
  input: DesktopNotificationInput,
): Promise<DesktopNotificationResult> {
  return desktop().notifications.show(input);
}

/** 主动收起指定 tag 或关联会话的系统通知。 */
export function dismissDesktopNotification(target: {
  tag?: string;
  sessionId?: string;
}): Promise<void> {
  return desktop().notifications.dismiss(target);
}

/** 打开 macOS 系统通知设置。 */
export function openDesktopNotificationSettings(): Promise<void> {
  return desktop().notifications.openSettings();
}

/** 监听用户点击系统通知事件。 */
export function onDesktopNotificationClick(
  listener: (event: DesktopNotificationClickEvent) => void,
): () => void {
  return desktop().notifications.onClick(listener);
}

// ---- 终端 ----

export type { TerminalEvent };

export function terminalStart(
  id: string,
  cwd: string,
  cols: number,
  rows: number,
  onEvent: (event: TerminalEvent) => void,
): Promise<void> {
  return desktop().terminal.start(id, cwd, cols, rows, onEvent);
}

export function terminalWrite(id: string, data: string | Uint8Array): Promise<void> {
  return desktop().terminal.write(id, data);
}

export function terminalResize(id: string, cols: number, rows: number): Promise<void> {
  return desktop().terminal.resize(id, cols, rows);
}

export function terminalStop(id: string): Promise<void> {
  return desktop().terminal.stop(id);
}

// ---- 内置浏览器 ----

export function browserOpen(
  id: string,
  url: string,
  rect: BrowserRect,
  onEvent: (event: BrowserEvent) => void,
): Promise<void> {
  return desktop().browser.open(id, url, rect, onEvent);
}

export function browserSetBounds(id: string, rect: BrowserRect): Promise<void> {
  return desktop().browser.setBounds(id, rect);
}

export function browserSetVisible(id: string, visible: boolean): Promise<void> {
  return desktop().browser.setVisible(id, visible);
}

export function browserCaptureSnapshot(id: string): Promise<string | null> {
  return desktop().browser.captureSnapshot(id);
}

export function browserNavigate(id: string, url: string): Promise<void> {
  return desktop().browser.navigate(id, url);
}

export function browserGo(id: string, delta: -1 | 1): Promise<void> {
  return desktop().browser.go(id, delta);
}

export function browserReload(id: string, ignoreCache?: boolean): Promise<void> {
  return desktop().browser.reload(id, ignoreCache);
}

export function browserStop(id: string): Promise<void> {
  return desktop().browser.stop(id);
}

export function browserSetZoom(id: string, factor: number): Promise<number> {
  return desktop().browser.setZoom(id, factor);
}

export function browserSetEmulation(
  id: string,
  input: BrowserEmulationInput,
): Promise<BrowserEmulationState> {
  return desktop().browser.setEmulation(id, input);
}

export function browserToggleDevTools(id: string): Promise<boolean> {
  return desktop().browser.toggleDevTools(id);
}

export function browserPickElement(id: string): Promise<BrowserPickedElement | null> {
  return desktop().browser.pickElement(id);
}

export function browserCancelPickElement(id: string): Promise<void> {
  return desktop().browser.cancelPickElement(id);
}

export function browserCaptureForChat(id: string): Promise<BrowserChatCaptureResult> {
  return desktop().browser.captureForChat(id);
}

export function browserClose(id: string): Promise<void> {
  return desktop().browser.close(id);
}

/** 清掉内置浏览器的 cookie 和网站数据；传 origin 时仅清理对应站点，否则清理整个浏览器分区。 */
export function browserClearData(origin?: string): Promise<void> {
  return desktop().browser.clearData(origin);
}

/** 本机这个端口有没有服务在听。查不了就当没有。 */
export function portOpen(port: number): Promise<boolean> {
  return desktop()
    .browser.portOpen(port)
    .catch(() => false);
}

export function openInChrome(url: string): Promise<void> {
  return desktop().browser.openInChrome(url);
}

export function onBrowserControl(listener: (event: BrowserControlEvent) => void): () => void {
  return desktop().browser.onControl(listener);
}

// ---- 文件 ----

export function fileOpenWithApps(): Promise<string[]> {
  return desktop().files.openWithApps();
}

export function fileOpenWith(path: string, app: string | null): Promise<void> {
  return desktop().files.openWith(path, app);
}

export function fileReveal(path: string): Promise<void> {
  return desktop().files.reveal(path);
}

export function readDirectory(path: string): Promise<FileDirectoryEntry[]> {
  return desktop().files.readDirectory(path);
}

export function readWorkspaceFile(path: string): Promise<FileReadResult> {
  return desktop().files.readFile(path);
}

export function writeWorkspaceFile(
  path: string,
  dataBase64: string,
  options?: { mkdirp?: boolean },
): Promise<void> {
  return desktop().files.writeFile(path, dataBase64, options);
}

export function createWorkspaceDirectory(path: string): Promise<void> {
  return desktop().files.createDirectory(path);
}

export function watchWorkspaceFiles(watchId: string, path: string): Promise<void> {
  return desktop().files.watch(watchId, path);
}

export function unwatchWorkspaceFiles(watchId: string): Promise<void> {
  return desktop().files.unwatch(watchId);
}

export function onWorkspaceFilesChanged(listener: (event: FileWatchEvent) => void): () => void {
  return desktop().files.onChanged(listener);
}

export function searchWorkspaceFiles(root: string, query: string): Promise<FileSearchHit[]> {
  return desktop().files.searchFiles(root, query);
}

export function gitExec(cwd: string, args: string[]): Promise<GitExecResult> {
  return desktop().files.gitExec(cwd, args);
}

export function gitListBranches(cwd: string): Promise<GitBranchesInfo> {
  return desktop().files.gitListBranches(cwd);
}

export function gitSwitchBranch(
  cwd: string,
  input: GitSwitchBranchInput,
): Promise<GitBranchActionResult> {
  return desktop().files.gitSwitchBranch(cwd, input);
}

export function gitCreateBranch(
  cwd: string,
  input: GitCreateBranchInput,
): Promise<GitBranchActionResult> {
  return desktop().files.gitCreateBranch(cwd, input);
}

export function gitOverview(cwd: string): Promise<GitRepoOverview> {
  return desktop().files.gitOverview(cwd);
}

export function gitLog(cwd: string, query?: GitLogQuery): Promise<GitLogResult> {
  return desktop().files.gitLog(cwd, query);
}

export function gitCommitDetail(cwd: string, sha: string): Promise<GitCommitDetail> {
  return desktop().files.gitCommitDetail(cwd, sha);
}

export function gitUncommittedFiles(cwd: string): Promise<GitChangedFile[]> {
  return desktop().files.gitUncommittedFiles(cwd);
}

export function gitFileDiff(cwd: string, target: GitFileDiffTarget): Promise<GitFileDiffResult> {
  return desktop().files.gitFileDiff(cwd, target);
}

export function gitFetch(cwd: string, input?: GitFetchInput): Promise<GitActionMessageResult> {
  return desktop().files.gitFetch(cwd, input);
}

export function gitPull(cwd: string, input?: GitPullInput): Promise<GitActionMessageResult> {
  return desktop().files.gitPull(cwd, input);
}

export function gitPush(cwd: string, input?: GitPushInput): Promise<GitActionMessageResult> {
  return desktop().files.gitPush(cwd, input);
}

export function gitUpdateBranch(
  cwd: string,
  input: GitUpdateBranchInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitUpdateBranch(cwd, input);
}

export function gitDeleteBranch(
  cwd: string,
  input: GitDeleteBranchInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitDeleteBranch(cwd, input);
}

export function gitRenameBranch(
  cwd: string,
  input: GitRenameBranchInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitRenameBranch(cwd, input);
}

export function gitMerge(cwd: string, input: GitMergeInput): Promise<GitActionMessageResult> {
  return desktop().files.gitMerge(cwd, input);
}

export function gitRebase(cwd: string, input: GitRebaseInput): Promise<GitActionMessageResult> {
  return desktop().files.gitRebase(cwd, input);
}

export function gitOperation(
  cwd: string,
  input: GitOperationContinueInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitOperation(cwd, input);
}

export function gitStage(cwd: string, input: GitStageInput): Promise<GitActionMessageResult> {
  return desktop().files.gitStage(cwd, input);
}

export function gitUnstage(cwd: string, input: GitUnstageInput): Promise<GitActionMessageResult> {
  return desktop().files.gitUnstage(cwd, input);
}

export function gitDiscard(cwd: string, input: GitDiscardInput): Promise<GitActionMessageResult> {
  return desktop().files.gitDiscard(cwd, input);
}

export function gitCommit(cwd: string, input: GitCommitInput): Promise<GitActionMessageResult> {
  return desktop().files.gitCommit(cwd, input);
}

export function gitCommitAction(
  cwd: string,
  input: GitCommitActionInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitCommitAction(cwd, input);
}

export function gitTagAction(
  cwd: string,
  input: GitTagActionInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitTagAction(cwd, input);
}

export function gitStashAction(
  cwd: string,
  input: GitStashActionInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitStashAction(cwd, input);
}

export function gitCreateWorktree(
  cwd: string,
  input: GitCreateWorktreeInput,
): Promise<GitActionMessageResult> {
  return desktop().files.gitCreateWorktree(cwd, input);
}
