import type { CodingMention } from "./agent-mentions.ts";

/**
 * 右侧面板之间互相喊话用的小信箱：浏览器要在终端里启动服务、对话里点链接要在浏览器里打开。
 * 收的一方可能还没挂载，先存着，等它订阅时一次交出去。
 */
function mailbox<T>() {
  /** 返回 true 表示收下了；没人收下的留着，等下一个订阅的人。 */
  const listeners = new Set<(message: T) => boolean>();
  let pending: T[] = [];
  const deliver = (message: T) => {
    let handled = false;
    for (const listener of listeners) handled = listener(message) || handled;
    return handled;
  };
  return {
    send(message: T) {
      if (!deliver(message)) pending.push(message);
    },
    subscribe(listener: (message: T) => boolean) {
      listeners.add(listener);
      pending = pending.filter((message) => !listener(message));
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** 在终端面板里新开一个标签，跑一条命令（比如启动开发服务）。 */
export type TerminalRequest = { project: string; title: string; command: string };
export const terminalRequests = mailbox<TerminalRequest>();

/** 在内置浏览器里新开一个标签。 */
export type BrowserRequest = { url: string; project?: string };
export const browserRequests = mailbox<BrowserRequest>();

/** 在文件面板里打开项目里的一个文件，可以带行号。 */
export type FileRequest = { project: string; path: string; line?: number };
export const fileRequests = mailbox<FileRequest>();

/** 把项目里的文件或文件夹加到输入框的附件里（绝对路径）。 */
export type AttachmentRequest = {
  project: string;
  path: string;
  kind: "file" | "folder" | "image";
};
export const attachmentRequests = mailbox<AttachmentRequest>();

/**
 * 往当前会话的输入框里填一段字（比如浏览器的报错），由人看过再发。
 * project 给了就只填给那个项目的会话；不给就填给现在开着的会话（笔记不属于任何项目）。
 */
export type ComposerRequest = {
  project?: string;
  text: string;
  attachments?: { path: string; kind: "file" | "folder" | "image" }[];
};
export const composerRequests = mailbox<ComposerRequest>();

/** 把本地 MCP 或具体笔记挂到当前会话输入框上方的 `@` 标签里。 */
export const mentionRequests = mailbox<CodingMention>();

/** 点击系统通知后切回指定 Coding 对话。 */
export type SessionFocusRequest = { sessionId: string };
export const sessionFocusRequests = mailbox<SessionFocusRequest>();
