import {
  type ChatErrorCode,
  type ChatMessage,
  messageText,
  type ToolPart,
} from "@sololab/protocol";
import { Copy, RotateCw } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Markdown } from "./markdown.tsx";
import { ToolCallCard } from "./tool-call-card.tsx";
import { Bubble, BubbleContent } from "./ui/bubble.tsx";
import { Button } from "./ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "./ui/context-menu.tsx";
import { Message, MessageContent } from "./ui/message.tsx";

const ERROR_TEXT: Record<ChatErrorCode, string> = {
  unauthorized: "Key 不对或没有权限",
  rate_limited: "请求太频繁，稍等再试",
  provider_error: "模型服务出错了",
  unreachable: "连不上模型服务",
  no_model: "这个 agent 还没配好模型",
  busy: "上一条回复还没完成",
  budget_exceeded: "预算限制",
  internal: "回复的时候出错了",
};

export interface MessageBubbleProps {
  message: ChatMessage;
  /** 出错、停止或者是最后一条回复时，右键菜单里有「重新生成」，出错时还有一个「重试」。 */
  onRegenerate?: () => void;
  /** 某些工具片段想换个样子显示（比如 delegate 显示成任务卡片）。返回 null 就用默认的工具卡片。 */
  renderTool?: (part: ToolPart) => ReactNode | null;
}

/**
 * 一条消息。用户靠右、紫色气泡、纯文字；agent 靠左，按片段的顺序排：正文是 muted 气泡（Markdown），
 * 工具调用是一张卡片（ToolCallCard）。思考过程现在不显示。
 * 生成中最后一段正文末尾有紫色光标；出错时下面一行红字加重试。
 * 复制、重新生成不在气泡下面放按钮，收进右键菜单：右键点气泡触发（BubbleMenu）。
 */
export function MessageBubble({ message, onRegenerate, renderTool }: MessageBubbleProps) {
  const user = message.role === "user";
  const streaming = message.status === "streaming";
  const text = messageText(message);
  // 要显示的片段：思考过程和空文字不显示。
  const visible = message.parts.filter(
    (p) => p.type === "tool" || (p.type === "text" && p.text.length > 0),
  );
  const last = visible.at(-1);

  if (user) {
    return (
      <Message align="end" className="text-base" data-selectable>
        <MessageContent className="items-end">
          <BubbleMenu text={text}>
            <Bubble align="end" className="max-w-130">
              <BubbleContent className="whitespace-pre-wrap rounded-bubble! border-0 px-5 py-3 text-base leading-normal">
                {text}
              </BubbleContent>
            </Bubble>
          </BubbleMenu>
        </MessageContent>
      </Message>
    );
  }

  return (
    <Message className="text-base" data-selectable>
      <MessageContent className="items-start gap-1.5">
        {visible.map((p, i) =>
          p.type === "tool" ? (
            <div key={p.toolCallId} className="w-full">
              {renderTool?.(p) ?? <ToolCallCard part={p} />}
            </div>
          ) : p.type === "text" ? (
            // 片段只会追加、不会挪位置，用下标当 key 没问题。
            // biome-ignore lint/suspicious/noArrayIndexKey: 片段只追加不重排
            <BubbleMenu key={i} text={text} onRegenerate={streaming ? undefined : onRegenerate}>
              <Bubble variant="muted" className="max-w-150">
                <BubbleContent className="rounded-bubble! border-0 px-5 py-3 text-base leading-normal">
                  <Markdown text={p.text} />
                  {streaming && p === last && (
                    <span
                      aria-hidden="true"
                      className="ml-0.5 inline-block h-[1.1em] w-2 translate-y-[0.2em] motion-safe:animate-pulse rounded-sm bg-primary"
                    />
                  )}
                </BubbleContent>
              </Bubble>
            </BubbleMenu>
          ) : null,
        )}
        {streaming && (visible.length === 0 || last?.type === "tool") && (
          <Bubble variant="muted" className="max-w-full">
            <BubbleContent className="rounded-bubble! border-0 px-5 py-3 text-muted-foreground">
              <span className="motion-safe:animate-pulse">正在思考…</span>
            </BubbleContent>
          </Bubble>
        )}

        {message.status === "error" && (
          <div className="flex items-center gap-2 pl-2 text-sm" role="alert">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-status-failed" />
            <span className="text-status-failed">
              {message.error
                ? `${ERROR_TEXT[message.error.code]}：${message.error.detail}`
                : "出错了"}
            </span>
            {onRegenerate && (
              <Button type="button" variant="link" onClick={onRegenerate} className="h-auto p-0">
                重试
              </Button>
            )}
          </div>
        )}
        {message.status === "stopped" && (
          <span className="pl-2 text-xs text-muted-foreground">已停止</span>
        )}
      </MessageContent>
    </Message>
  );
}

/**
 * 气泡的右键菜单：复制、重新生成。
 * 右键前先选了一段字，就只复制选中的部分（自定义菜单盖住了系统菜单，不能让用户丢掉「选中再复制」的习惯）。
 * 没选就复制整条消息。重新生成只在能重新生成的时候出现。
 */
function BubbleMenu({
  text,
  onRegenerate,
  children,
}: {
  text: string;
  onRegenerate?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState("");

  return (
    <ContextMenu>
      {/* 菜单的 Trigger 默认会加 select-none，消息的字要能选中，这里改回 select-text */}
      <ContextMenuTrigger asChild className="select-text">
        {/* 在捕获阶段读选中的文字：菜单打开时焦点会挪走，晚了选区可能就没了 */}
        <div
          ref={ref}
          className="max-w-full"
          onContextMenuCapture={() => {
            const sel = window.getSelection();
            const inside = sel?.anchorNode && ref.current?.contains(sel.anchorNode);
            setSelection(inside ? (sel?.toString() ?? "") : "");
          }}
        >
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        <ContextMenuItem
          disabled={!text && !selection}
          onSelect={() => void navigator.clipboard.writeText(selection || text)}
        >
          <Copy />
          {selection ? "复制选中内容" : "复制"}
        </ContextMenuItem>
        {onRegenerate && (
          <ContextMenuItem onSelect={onRegenerate}>
            <RotateCw />
            重新生成
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
