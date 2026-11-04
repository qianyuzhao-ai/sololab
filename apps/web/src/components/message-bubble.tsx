import type { ChatErrorCode, ChatMessage } from "@sololab/protocol";
import { useState } from "react";
import { IconButton } from "./icon-button.tsx";
import { CopyIcon, RetryIcon } from "./icons.tsx";
import { Markdown } from "./markdown.tsx";

const ERROR_TEXT: Record<ChatErrorCode, string> = {
  unauthorized: "Key 不对或没有权限",
  rate_limited: "请求太频繁，稍等再试",
  provider_error: "模型服务出错了",
  unreachable: "连不上模型服务",
  no_model: "这个 agent 还没配好模型",
  busy: "上一条回复还没完成",
  internal: "回复的时候出错了",
};

export interface MessageBubbleProps {
  message: ChatMessage;
  /** 出错、停止或者是最后一条回复时，显示「重新生成」。 */
  onRegenerate?: () => void;
}

/**
 * 一条消息。用户靠右、紫色气泡、纯文字；agent 靠左、surface 气泡、Markdown。
 * 生成中末尾有紫色光标；出错时下面一行红字加重试；悬停时出现复制 / 重新生成。
 */
export function MessageBubble({ message, onRegenerate }: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const user = message.role === "user";
  const streaming = message.status === "streaming";

  if (user) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[520px] whitespace-pre-wrap break-words rounded-bubble bg-accent px-5 py-3 text-on-accent">
          {message.text}
        </div>
      </div>
    );
  }

  async function copy() {
    await navigator.clipboard.writeText(message.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="group flex flex-col items-start gap-1.5">
      {message.text && (
        <div className="max-w-[600px] rounded-bubble bg-surface px-5 py-3">
          <Markdown text={message.text} />
          {streaming && (
            <span
              aria-hidden="true"
              className="ml-0.5 inline-block h-[1.1em] w-2 translate-y-[0.2em] animate-pulse rounded-sm bg-accent"
            />
          )}
        </div>
      )}
      {streaming && !message.text && (
        <div className="rounded-bubble bg-surface px-5 py-3 text-fg-muted">
          <span className="animate-pulse">正在思考…</span>
        </div>
      )}

      {message.status === "error" && (
        <div className="flex items-center gap-2 pl-2 text-footnote" role="alert">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-status-failed" />
          <span className="text-status-failed">
            {message.error
              ? `${ERROR_TEXT[message.error.code]}：${message.error.detail}`
              : "出错了"}
          </span>
          {onRegenerate && (
            <button type="button" onClick={onRegenerate} className="text-accent hover:underline">
              重试
            </button>
          )}
        </div>
      )}
      {message.status === "stopped" && (
        <span className="pl-2 text-caption text-fg-muted">已停止</span>
      )}

      {message.status !== "streaming" && message.status !== "error" && (
        <div className="flex gap-0.5 pl-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
          {message.text && (
            <IconButton size="s" label={copied ? "已复制" : "复制"} onClick={copy}>
              <CopyIcon width={16} height={16} />
            </IconButton>
          )}
          {onRegenerate && (
            <IconButton size="s" label="重新生成" onClick={onRegenerate}>
              <RetryIcon width={16} height={16} />
            </IconButton>
          )}
        </div>
      )}
    </div>
  );
}
