import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import {
  AudioLines,
  Check,
  Copy,
  FileCode2,
  FoldVertical,
  GitFork,
  Image,
  Link,
  Pencil,
  Sparkles,
  Terminal,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { Markdown } from "../../components/markdown.tsx";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "../../components/ui/attachment.tsx";
import { Bubble, BubbleContent } from "../../components/ui/bubble.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "../../components/ui/code-block.tsx";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "../../components/ui/item.tsx";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "../../components/ui/message.tsx";
import { Separator } from "../../components/ui/separator.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "../../components/ui/trace.tsx";
import { findOpenQuestion } from "../../lib/coding/async-question.ts";
import { baseName } from "../../lib/coding/project-files.ts";

import type { ReplyTiming } from "../../lib/coding/thread-reducer.ts";
import { formatDuration } from "../../lib/tool-labels.ts";
import { ApprovalCard, type PendingApproval } from "./coding-approval.tsx";
import { CodingQuestionnaire } from "./coding-questionnaire.tsx";

type Resend = (input: v2.UserInput[]) => Promise<boolean>;

export function CodingTimeline({
  client,
  items,
  isRunning = false,
  approvals = [],
  startedAt,
  durationMs,
  replyHistory,
  liveReplyTimings,
  onResend,
  resendDisabled,
  answerable,
  onBranch,
}: {
  client?: CodexConnection;
  items: v2.ThreadItem[];
  isRunning?: boolean;
  approvals?: PendingApproval[];
  startedAt?: number | null;
  durationMs?: number | null;
  replyHistory?: Record<string, ReplyTiming>;
  liveReplyTimings?: Record<string, ReplyTiming>;
  onResend?: Resend;
  resendDisabled?: boolean;
  answerable?: boolean;
  /** 从这一轮分支出一个新聊天（带着到这一轮为止的历史）。只在这一轮结束后有。 */
  onBranch?: () => void;
}) {
  const latestMessage = items
    .filter(
      (item) =>
        item.type === "userMessage" ||
        (item.type === "agentMessage" && (item.text || item.questions?.length)),
    )
    .at(-1);
  const firstUserMessage = items.find((item) => item.type === "userMessage");
  // 异步提问后 Codex 通常还会再补一句话，所以选择列表挂在「还能回答的提问」上，不挂在最后一条消息上。
  const openQuestion = findOpenQuestion(items, Boolean(answerable));
  const groups: { activity: boolean; items: [v2.ThreadItem, ...v2.ThreadItem[]] }[] = [];
  for (const item of items) {
    if (
      item.type === "hookPrompt" ||
      (item.type === "agentMessage" && !item.text && !item.questions?.length) ||
      (item.type === "reasoning" && !item.summary.length) ||
      (item.type === "plan" && !item.text)
    ) {
      continue;
    }
    const activity =
      item.type === "agentMessage"
        ? !item.questions?.length &&
          (item.phase === "commentary" ||
            (item.phase == null &&
              latestMessage?.type === "agentMessage" &&
              item !== latestMessage))
        : // 压缩是一条分界线，单独一行，不收进「N 项」里。
          item.type !== "userMessage" && item.type !== "plan" && item.type !== "contextCompaction";
    const previous = groups.at(-1);
    if (activity && previous?.activity) {
      previous.items.push(item);
    } else {
      groups.push({ activity, items: [item] });
    }
  }
  function renderApprovals(item?: v2.ThreadItem) {
    return approvals
      .filter(({ request }) =>
        item
          ? request.itemId === item.id
          : !items.some(
              (entry) =>
                entry.id === request.itemId &&
                (entry.type === "commandExecution" || entry.type === "fileChange"),
            ),
      )
      .map((approval) => (
        <li key={`${typeof approval.id}:${approval.id}`}>
          <ApprovalCard approval={approval} item={item} />
        </li>
      ));
  }

  return (
    <ol aria-label="对话记录" className="flex flex-col gap-4">
      {groups.map(({ activity: isActivity, items: [item, ...rest] }, index) => {
        if (item.type === "userMessage")
          return (
            <UserMessage
              key={item.id}
              client={client}
              content={item.content}
              startedAt={item === firstUserMessage ? startedAt : undefined}
              onResend={onResend}
              resendDisabled={resendDisabled}
            />
          );
        const next = groups[index + 1];
        const beforeReply =
          isActivity && !isRunning && !next?.activity && next?.items[0].type === "agentMessage";
        if (!beforeReply && !rest.length && (!isActivity || item.type !== "agentMessage"))
          return (
            <Fragment key={item.id}>
              <TimelineItem
                item={item}
                timing={{
                  startedAtMs:
                    liveReplyTimings?.[item.id]?.startedAtMs ??
                    replyHistory?.[item.id]?.startedAtMs,
                  completedAtMs:
                    liveReplyTimings?.[item.id]?.completedAtMs ??
                    replyHistory?.[item.id]?.completedAtMs,
                }}
                hideDuration={
                  !isRunning &&
                  item === latestMessage &&
                  durationMs != null &&
                  groups[index - 1]?.activity
                }
                onAnswer={item === openQuestion ? onResend : undefined}
                onBranch={!isRunning && item === latestMessage ? onBranch : undefined}
                answerDisabled={resendDisabled}
              />

              {(item.type === "commandExecution" || item.type === "fileChange") &&
                renderApprovals(item)}
            </Fragment>
          );
        const activity = [item, ...rest];
        const activityItems = activity.map((entry) => (
          <Fragment key={entry.id}>
            <TimelineItem item={entry} progress />
            {(entry.type === "commandExecution" || entry.type === "fileChange") &&
              renderApprovals(entry)}
          </Fragment>
        ));
        if (isRunning) return <Fragment key={item.id}>{activityItems}</Fragment>;
        const failures = activity.filter(
          (entry) =>
            ("status" in entry && entry.status === "failed") ||
            (entry.type === "imageGeneration" && entry.failure),
        ).length;
        const running = activity.some(
          (entry) => "status" in entry && entry.status === "inProgress",
        );
        return (
          <Fragment key={item.id}>
            <Step
              title={
                beforeReply && next?.items[0] === latestMessage && durationMs != null
                  ? `用时 ${formatDuration(durationMs)} - ${activity.length} 项`
                  : `执行过程 · ${activity.length} 项`
              }
              forceOpen={activity.some((entry) =>
                approvals.some(({ request }) => request.itemId === entry.id),
              )}
              status={running ? "inProgress" : undefined}
              detail={failures > 0 && <span className="text-destructive">{failures} 项失败</span>}
            >
              <ol aria-label="执行步骤" className="flex min-w-0 flex-col gap-2">
                {activityItems}
              </ol>
            </Step>
            {beforeReply && (
              <li aria-hidden="true" className="-mt-2">
                <Separator />
              </li>
            )}
          </Fragment>
        );
      })}
      {renderApprovals()}
    </ol>
  );
}

function UserMessage({
  client,
  content,
  startedAt,
  onResend,
  resendDisabled,
}: {
  client?: CodexConnection;
  content: v2.UserInput[];
  startedAt?: number | null;
  onResend?: Resend;
  resendDisabled?: boolean;
}) {
  const [edit, setEdit] = useState<string>();
  const text = content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
  const time = startedAt == null ? undefined : new Date(startedAt * 1000);

  async function resend() {
    if (!onResend || resendDisabled || !edit?.trim()) return;
    const input: v2.UserInput[] = [
      { type: "text", text: edit.trim(), text_elements: [] },
      ...content.filter((part) => part.type !== "text"),
    ];
    if (await onResend(input)) setEdit(undefined);
  }

  return (
    <li>
      <Message align="end" data-selectable>
        <MessageContent className="group/user-message w-fit max-w-4/5 gap-1">
          {edit === undefined ? (
            <Bubble align="end" variant="muted" className="max-w-full">
              <BubbleContent className="rounded-2xl! border-0 [&_p]:whitespace-pre-line">
                {text && <Markdown text={text} />}
                {content.some((part) => part.type !== "text") && (
                  <ul aria-label="已发送的附件" className="flex flex-wrap gap-2">
                    {content.map((part) =>
                      part.type === "text" ? null : (
                        <li
                          key={`${part.type}:${"path" in part ? part.path : "url" in part ? part.url : part.fileId}`}
                          className="min-w-0 max-w-full"
                        >
                          <UserAttachment part={part} client={client} />
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </BubbleContent>
            </Bubble>
          ) : (
            <Textarea
              className="w-96 max-w-full"
              aria-label="编辑消息"
              value={edit}
              disabled={resendDisabled}
              onChange={(event) => setEdit(event.target.value)}
            />
          )}
          <MessageFooter
            className={
              edit === undefined
                ? "gap-1 px-0 [@media(hover:hover)]:opacity-0 group-hover/user-message:opacity-100 group-focus-within/user-message:opacity-100"
                : "gap-1 px-0"
            }
          >
            {edit === undefined ? (
              <>
                {time && (
                  <time dateTime={time.toISOString()} title={time.toLocaleString()}>
                    {time.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </time>
                )}
                <CopyMessageButton text={text} />
                {onResend && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="编辑并重新发送"
                    title="编辑并重新发送"
                    disabled={resendDisabled}
                    onClick={() => setEdit(text)}
                  >
                    <Pencil />
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button variant="ghost" size="xs" onClick={() => setEdit(undefined)}>
                  取消
                </Button>
                <Button
                  size="xs"
                  disabled={resendDisabled || !edit.trim()}
                  onClick={() => void resend()}
                >
                  重新发送
                </Button>
              </>
            )}
          </MessageFooter>
        </MessageContent>
      </Message>
    </li>
  );
}

function CopyMessageButton({ text }: { text: string }) {
  const [copyStatus, setCopyStatus] = useState("");
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="复制内容"
        title={copyStatus || "复制内容"}
        disabled={!text}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopyStatus("已复制");
          } catch {
            setCopyStatus("复制失败");
          }
        }}
      >
        {copyStatus === "已复制" ? <Check /> : <Copy />}
      </Button>
      <span role="status" className="sr-only">
        {copyStatus}
      </span>
    </>
  );
}

function ReplyTime({ completedAtMs }: { completedAtMs: number }) {
  const [now, setNow] = useState(Date.now);
  const elapsedMinutes = Math.max(0, Math.floor((now - completedAtMs) / 60_000));

  useEffect(() => {
    if (elapsedMinutes >= 60) return;
    const delay = Math.max(1, completedAtMs + (elapsedMinutes + 1) * 60_000 - Date.now());
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [completedAtMs, elapsedMinutes]);

  const time = new Date(completedAtMs);
  const label =
    elapsedMinutes === 0
      ? "刚刚"
      : elapsedMinutes < 60
        ? `${elapsedMinutes} 分钟前`
        : time.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  return (
    <time dateTime={time.toISOString()} title={time.toLocaleString("zh-CN")}>
      {label}
    </time>
  );
}

function TimelineItem({
  item,
  progress,
  hideDuration,
  timing,
  onAnswer,
  answerDisabled,
  onBranch,
}: {
  item: v2.ThreadItem;
  progress?: boolean;
  hideDuration?: boolean;
  timing?: ReplyTiming;
  onAnswer?: Resend;
  answerDisabled?: boolean;
  onBranch?: () => void;
}) {
  switch (item.type) {
    case "agentMessage": {
      const { startedAtMs, completedAtMs } = timing ?? {};
      const duration =
        startedAtMs != null && completedAtMs != null && completedAtMs >= startedAtMs
          ? completedAtMs - startedAtMs
          : undefined;
      return item.text || item.questions?.length ? (
        <li>
          <Message data-selectable className="group/agent-message">
            <MessageContent className={progress ? "gap-1 text-foreground" : undefined}>
              {progress && <MessageHeader className="px-0">进度更新</MessageHeader>}
              {/* 带提问时，text 就是把问题和选项排成了列表，跟下面的问题重复，不再显示。 */}
              {item.text && !item.questions?.length && <Markdown text={item.text} />}
              {item.questions?.length && onAnswer ? (
                <CodingQuestionnaire
                  questions={item.questions.map((question, index) => ({
                    id: String(index),
                    header: "",
                    question: question.title,
                    options: question.options?.map((label) => ({ label, description: "" })) ?? null,
                    isOther: false,
                    isSecret: false,
                  }))}
                  disabled={answerDisabled}
                  onSubmit={({ answers }) => {
                    const text =
                      item.questions
                        ?.map(
                          (question, index) =>
                            `${question.title}\n${answers[index]?.answers.join("、") ?? ""}`,
                        )
                        .join("\n\n") ?? "";
                    return onAnswer([{ type: "text", text, text_elements: [] }]);
                  }}
                />
              ) : (
                item.questions?.map((question) => (
                  <Markdown
                    key={question.title}
                    text={[
                      question.title,
                      ...(question.options ?? []).map((option) => `- ${option}`),
                    ].join("\n")}
                  />
                ))
              )}
              {item.text && !progress && (
                <MessageFooter className="gap-2 px-0 [@media(hover:hover)]:opacity-0 group-hover/agent-message:opacity-100 group-focus-within/agent-message:opacity-100">
                  <CopyMessageButton text={item.text} />
                  {onBranch && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="从这里分支到新聊天"
                      title="从这里分支到新聊天"
                      onClick={onBranch}
                    >
                      <GitFork />
                    </Button>
                  )}
                  {!hideDuration && duration !== undefined && (
                    <span>用时 {formatDuration(duration)}</span>
                  )}
                  {completedAtMs != null && <ReplyTime completedAtMs={completedAtMs} />}
                </MessageFooter>
              )}
            </MessageContent>
          </Message>
        </li>
      ) : null;
    }
    case "plan":
      return item.text ? (
        <Step title="计划">
          <Markdown text={item.text} />
        </Step>
      ) : null;
    case "reasoning":
      return item.summary.length ? (
        <Step title="思考摘要">
          <Markdown text={item.summary.join("\n\n")} />
        </Step>
      ) : null;
    case "commandExecution":
      return (
        <Step
          icon={<Terminal />}
          title={item.command}
          status={item.status}
          detail={item.exitCode == null ? undefined : `退出码 ${item.exitCode}`}
        >
          {item.aggregatedOutput ? (
            <Output title="终端输出" text={item.aggregatedOutput} />
          ) : (
            <p>暂无命令输出。</p>
          )}
        </Step>
      );
    case "fileChange":
      return (
        <Step
          icon={<FileCode2 />}
          title={`文件变更 · ${item.changes.length} 个文件`}
          status={item.status}
        >
          {item.changes.map(({ path, diff }) => (
            <Output key={path} title={path} text={diff} />
          ))}
        </Step>
      );
    case "mcpToolCall":
      return (
        <Step title={`MCP · ${item.server} / ${item.tool}`} status={item.status}>
          <Output title="参数" text={JSON.stringify(item.arguments, null, 2)} />
          {item.result && (
            <Output
              title="结果"
              text={JSON.stringify(item.result.structuredContent ?? item.result.content, null, 2)}
            />
          )}
          {item.error && <p>{item.error.message}</p>}
        </Step>
      );
    case "dynamicToolCall":
      return (
        <Step title={item.tool} status={item.status}>
          <Output title="参数" text={JSON.stringify(item.arguments, null, 2)} />
          {item.contentItems?.map((part, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 工具返回的内容片段没有 ID。
            <ToolOutput key={index} part={part} />
          ))}
        </Step>
      );
    case "functionCallOutput":
      return (
        <Step title={`工具输出 · ${item.name}`}>
          {typeof item.output === "string" ? (
            <Output title="结果" text={item.output} />
          ) : (
            item.output.map((part, index) => {
              if (part.type === "encrypted_content") return null;
              if (part.type === "input_text") {
                // biome-ignore lint/suspicious/noArrayIndexKey: 工具返回的内容片段没有 ID。
                return <Output key={index} title="结果" text={part.text} />;
              }
              return (
                <MediaAttachment
                  // biome-ignore lint/suspicious/noArrayIndexKey: 工具返回的内容片段没有 ID。
                  key={index}
                  title={part.type === "input_image" ? "工具返回的图片" : "工具返回的音频"}
                  image={
                    part.type === "input_image" && "image_url" in part ? part.image_url : undefined
                  }
                />
              );
            })
          )}
        </Step>
      );
    case "webSearch": {
      const sources = new Map<string, { title: string; description: string }>();
      for (const result of item.results ?? []) {
        if (!result || typeof result !== "object" || Array.isArray(result)) continue;
        const rawUrl = result.url ?? result.link;
        if (typeof rawUrl !== "string") continue;
        const url = parseSourceUrl(rawUrl);
        if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) continue;
        const title =
          typeof result.title === "string" && result.title.trim() ? result.title : url.hostname;
        const description = result.snippet ?? result.description ?? result.summary;
        sources.set(url.href, {
          title,
          description: typeof description === "string" ? description : url.hostname,
        });
      }
      if (item.action?.type === "openPage" || item.action?.type === "findInPage") {
        const url = item.action.url && parseSourceUrl(item.action.url);
        if (
          url &&
          (url.protocol === "http:" || url.protocol === "https:") &&
          !sources.has(url.href)
        ) {
          sources.set(url.href, { title: url.hostname, description: url.href });
        }
      }
      return (
        <Step
          title={item.query ? `网页搜索 · ${item.query}` : "网页搜索"}
          detail={sources.size ? `${sources.size} 个来源` : undefined}
        >
          {sources.size > 0 && (
            <ItemGroup aria-label="搜索来源">
              {[...sources].map(([url, source]) => (
                <Item key={url} role="listitem" size="sm" variant="outline">
                  <ItemContent>
                    <ItemTitle>
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-primary underline"
                      >
                        {source.title}
                      </a>
                    </ItemTitle>
                    <ItemDescription>{source.description}</ItemDescription>
                  </ItemContent>
                </Item>
              ))}
            </ItemGroup>
          )}
        </Step>
      );
    }
    case "imageView":
      return (
        <Step title="查看图片">
          <MediaAttachment title="本地图片" description={item.path} />
        </Step>
      );
    case "imageGeneration":
      return (
        <Step title="生成图片" status={item.failure ? "failed" : item.status}>
          <MediaAttachment
            title="生成的图片"
            description={item.savedPath}
            image={"result" in item ? item.result : undefined}
          />
          {item.revisedPrompt && <Markdown text={item.revisedPrompt} />}
          {item.failure && <p>已达到图片生成额度。</p>}
        </Step>
      );
    case "collabAgentToolCall":
      return (
        <Step title={`子代理协作 · ${item.tool}`} status={item.status}>
          {item.prompt && <Markdown text={item.prompt} />}
          {item.agentsStates && (
            <Output title="子代理状态" text={JSON.stringify(item.agentsStates, null, 2)} />
          )}
        </Step>
      );
    case "subAgentActivity":
      return <Step title={`子代理 · ${item.agentPath}`} detail={item.kind} />;
    case "enteredReviewMode":
    case "exitedReviewMode":
      return (
        <Step title={item.type === "enteredReviewMode" ? "开始审查" : "结束审查"}>
          {item.review && <Markdown text={item.review} />}
        </Step>
      );
    case "sleep":
      return <Step title="等待" detail={`${item.durationMs / 1000} 秒`} />;
    case "contextCompaction":
      // 一条分界线：线上面的对话已经被 Codex 整理成摘要，后面接着在摘要上聊。
      return (
        <div
          title="上面的对话已整理成摘要，后面的回复基于摘要继续"
          className="my-2 flex items-center gap-3 text-xs text-muted-foreground"
        >
          <span aria-hidden="true" className="h-px flex-1 bg-border" />
          <span className="flex shrink-0 items-center gap-1.5">
            <FoldVertical aria-hidden="true" className="size-3.5" />
            已压缩上下文
          </span>
          <span aria-hidden="true" className="h-px flex-1 bg-border" />
        </div>
      );
    case "hookPrompt":
    case "userMessage":
      return null;
  }
}

function parseSourceUrl(value: string) {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function ToolOutput({ part }: { part: v2.DynamicToolCallOutputContentItem }) {
  if (part.type === "inputText") return <Output title="结果" text={part.text} />;
  if (part.type === "inputImage")
    return <MediaAttachment title="工具返回的图片" image={part.imageUrl} />;
  return <MediaAttachment title="工具返回的音频" />;
}

export function UserAttachment({
  part,
  client,
  imageClassName = "w-24!",
}: {
  part: Exclude<v2.UserInput, { type: "text" }>;
  client?: CodexConnection;
  imageClassName?: string;
}) {
  const path = part.type === "localImage" ? part.path : undefined;
  const [preview, setPreview] = useState<{ path: string; image?: string; error?: boolean }>();
  useEffect(() => {
    if (!path || !client) return;
    let cancelled = false;
    const mime = /\.(jpe?g)$/i.test(path) ? "jpeg" : path.split(".").at(-1)?.toLowerCase();
    void client.request<v2.FsReadFileResponse>("fs/readFile", { path }).then(
      ({ dataBase64 }) => {
        if (!cancelled) setPreview({ path, image: `data:image/${mime};base64,${dataBase64}` });
      },
      () => {
        if (!cancelled) setPreview({ path, error: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [path, client]);

  switch (part.type) {
    case "localImage": {
      const current = preview?.path === part.path ? preview : undefined;
      return (
        <MediaAttachment
          title={current?.error ? "无法预览图片" : "图片"}
          image={current?.image}
          icon={<Image aria-hidden="true" />}
          imageClassName={imageClassName}
          thumbnailOnly
        />
      );
    }
    case "image":
      return (
        <MediaAttachment
          title="图片"
          image={"url" in part ? part.url : undefined}
          icon={<Image aria-hidden="true" />}
          imageClassName={imageClassName}
          thumbnailOnly
        />
      );
    case "skill":
      return (
        <MediaAttachment
          title={part.name}
          description={`技能 · ${part.path}`}
          icon={<Sparkles aria-hidden="true" />}
        />
      );
    case "mention":
      return (
        <MediaAttachment
          title={part.name}
          description={`引用 · ${part.path}`}
          icon={<Link aria-hidden="true" />}
        />
      );
    case "audio":
    case "localAudio":
      return (
        <MediaAttachment
          title={part.type === "localAudio" ? baseName(part.path) : "音频"}
          description={part.type === "localAudio" ? part.path : undefined}
          icon={<AudioLines aria-hidden="true" />}
        />
      );
  }
}

function MediaAttachment({
  title,
  description,
  image,
  icon,
  imageClassName,
  thumbnailOnly = false,
}: {
  title: string;
  description?: string;
  image?: string;
  icon?: ReactNode;
  imageClassName?: string;
  thumbnailOnly?: boolean;
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const preview =
    image && image !== failedImage && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(image);
  return (
    <Attachment
      size="sm"
      className={thumbnailOnly ? "min-w-0" : undefined}
      aria-label={thumbnailOnly ? title : undefined}
    >
      {preview ? (
        <AttachmentMedia variant="image" className={imageClassName}>
          <img src={image} alt={title} loading="lazy" onError={() => setFailedImage(image)} />
        </AttachmentMedia>
      ) : icon ? (
        <AttachmentMedia className={thumbnailOnly ? imageClassName : undefined}>
          {icon}
        </AttachmentMedia>
      ) : null}
      {!thumbnailOnly && (
        <AttachmentContent>
          <AttachmentTitle>{title}</AttachmentTitle>
          {description && (
            <AttachmentDescription title={description}>{description}</AttachmentDescription>
          )}
        </AttachmentContent>
      )}
    </Attachment>
  );
}

function Output({ title, text }: { title: string; text: string }) {
  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle>{title}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={text} aria-label="复制输出" title="复制输出" />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent className="max-h-60 text-xs" wrap data-selectable>
        {text}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function Step({
  title,
  icon,
  detail,
  forceOpen = false,
  status,
  children,
}: {
  title: string;
  icon?: ReactNode;
  detail?: ReactNode;
  forceOpen?: boolean;
  status?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const traceStatus =
    status === "inProgress" ? "running" : status === "failed" ? "error" : undefined;
  const line = (
    <TraceLine status={traceStatus}>
      {icon && <TraceIcon>{icon}</TraceIcon>}
      <TraceTitle title={title}>{title}</TraceTitle>
      {detail && <TraceDescription>{detail}</TraceDescription>}
    </TraceLine>
  );
  return (
    <li>
      <Trace>
        {children ? (
          <TraceCollapsible open={forceOpen || open} onOpenChange={setOpen}>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="flex flex-col gap-2" data-selectable>
              {children}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : (
          line
        )}
      </Trace>
    </li>
  );
}
