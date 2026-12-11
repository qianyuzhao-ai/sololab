import {
  type AgentPromptInput,
  type ContentBlock,
  type PendingPermission,
  type RequestPermissionOutcome,
  stripInjectedMemoryText,
  stripInjectedSkillsText,
  type ToolCallContent,
  type ToolKind,
} from "@sololab/desktop/api";
import {
  AudioLines,
  Brain,
  Check,
  Copy,
  FileCode2,
  FileSearch,
  FoldVertical,
  Globe,
  Image,
  Link,
  Pencil,
  Terminal,
  Wrench,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { ImagePreviewDialog } from "../../components/image-preview-dialog.tsx";
import { InlineImage } from "../../components/inline-image.tsx";
import { Markdown } from "../../components/markdown.tsx";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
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
import {
  extractInjectedMentions,
  formatMentionsPromptBlock,
  mentionKey,
  stripInjectedMentionsText,
} from "../../lib/coding/agent-mentions.ts";
import {
  extractLocalAttachments,
  formatLocalAttachmentsPromptBlock,
  stripLocalAttachmentsText,
} from "../../lib/coding/local-attachments.ts";
import {
  extractToolCallSupplementaryImages,
  isSafeImageSrc,
  type ResolvedMediaImage,
  resolveContentBlockImage,
} from "../../lib/coding/media.ts";
import { extractTurnPlan } from "../../lib/coding/plan.ts";
import {
  type CodingQuestion,
  extractQuestionsFromToolCall,
  findOpenQuestionId,
  formatQuestionAnswers,
  isFallbackQuestionMessage,
  parseQuestionAnswersFromText,
} from "../../lib/coding/question.ts";
import type {
  AcpSubagentSnapshot,
  AgentSessionState,
  AgentTimelineItem,
  AgentToolCallItem,
} from "../../lib/coding/session-reducer.ts";
import {
  extractTurnSubagents,
  isSubagentSpawnToolCall,
  subagentDisplayName,
} from "../../lib/coding/subagent.ts";
import { readWorkspaceFile } from "../../lib/desktop.ts";
import { t, useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { formatDuration } from "../../lib/tool-labels.ts";
import { ApprovalCard } from "./coding-approval.tsx";
import { CodingAttachmentCard } from "./coding-attachment-card.tsx";
import { MentionVisualIcon, mentionDisplayMeta } from "./coding-mention-card.tsx";
import { CodingPlanCard, CodingPlanStepToggle } from "./coding-plan-card.tsx";
import { CodingQuestionnaire, CodingQuestionSummary } from "./coding-questionnaire.tsx";
import { CodingSubagentsCard } from "./coding-subagents-card.tsx";

type Resend = (input: AgentPromptInput[]) => Promise<boolean>;

/**
 * 判断一条模型正文是否属于执行过程中的阶段性「进度更新」：
 * - 后面已经出现更新的模型正文；
 * - 或者后面紧跟着新的思考/工具调用等执行过程（例如运行中后台任务唤醒续跑）。
 * 注意：紧跟结构化问卷卡片（非 activity 分组）的引导正文不属于进度更新。
 */
export function isAgentMessageProgress({
  isLatestMessage,
  hasFollowingActivity,
}: {
  isLatestMessage: boolean;
  hasFollowingActivity: boolean;
}): boolean {
  return !isLatestMessage || hasFollowingActivity;
}

/**
 * 判断模型正文下方是否展示操作栏（复制按钮、耗时与回复时间）：
 * 仅在整轮回复已结束且不是中间「进度更新」时展示，避免执行过程中的阶段回复露出复制按钮。
 */
export function shouldShowAgentMessageFooter({
  hasText,
  isProgress,
  isRunning,
}: {
  hasText: boolean;
  isProgress: boolean;
  isRunning: boolean;
}): boolean {
  return hasText && !isProgress && !isRunning;
}

export function CodingTimeline({
  items,
  isRunning = false,
  approvals = [],
  onRespondPermission,
  startedAtMs,
  completedAtMs,
  onResend,
  resendDisabled,
  answerable = false,
  nextTurnUserText,
  subagentSnapshots,
  childSessions,
  onCancelSubagent,
  projectPath,
}: {
  items: AgentTimelineItem[];
  isRunning?: boolean;
  approvals?: PendingPermission[];
  onRespondPermission?: (requestId: string, outcome: RequestPermissionOutcome) => Promise<void>;
  startedAtMs?: number;
  completedAtMs?: number;
  onResend?: Resend;
  resendDisabled?: boolean;
  /** 是否允许交互回答本轮的结构化提问（通常仅最新且已结束的一轮为 true）。 */
  answerable?: boolean;
  /** 下一轮用户发出的纯文本消息，用于从历史记录回显已提交问卷的答案。 */
  nextTurnUserText?: string;
  /** 父会话收到的 ACP 原生子智能体快照。 */
  subagentSnapshots?: Readonly<Record<string, AcpSubagentSnapshot>>;
  /** 与当前会话关联的子智能体会话状态（用于展示实时子步骤）。 */
  childSessions?: Readonly<Record<string, AgentSessionState>>;
  /** 停止支持取消的 ACP 原生子智能体会话。 */
  onCancelSubagent?: (sessionId: string) => Promise<void> | void;
  /** 当前会话关联的项目根目录，用于解析相对路径本地图片。 */
  projectPath?: string;
}) {
  const { t } = useT();
  const durationMs =
    startedAtMs != null && completedAtMs != null && completedAtMs >= startedAtMs
      ? completedAtMs - startedAtMs
      : undefined;

  const [liveNowMs, setLiveNowMs] = useState(Date.now);
  useEffect(() => {
    if (!isRunning) return;
    setLiveNowMs(Date.now());
    const timer = setInterval(() => setLiveNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  const questionsByItemId = new Map<string, CodingQuestion[]>();
  const suppressedFallbackIds = new Set<string>();
  let recentQuestions: CodingQuestion[] | undefined;
  for (const item of items) {
    if (item.type === "toolCall") {
      const parsed = extractQuestionsFromToolCall(item);
      if (parsed) {
        questionsByItemId.set(item.id, parsed);
        recentQuestions = parsed;
      }
    } else if (item.type === "agentMessage") {
      if (
        recentQuestions &&
        item.blocks.every((block) => block.type === "text") &&
        isFallbackQuestionMessage(item.text, recentQuestions)
      ) {
        suppressedFallbackIds.add(item.id);
        recentQuestions = undefined;
      }
    } else if (item.type === "userMessage") {
      recentQuestions = undefined;
    }
  }

  const [submittedAnswersByItemId, setSubmittedAnswersByItemId] = useState<
    Readonly<Record<string, Record<string, string[]>>>
  >({});
  const [planExpanded, setPlanExpanded] = useState(false);
  const rawOpenQuestionId = findOpenQuestionId(items, Boolean(answerable && onResend));
  const rawRunningQuestionId = isRunning ? findOpenQuestionId(items, true) : undefined;
  const openQuestionId =
    rawOpenQuestionId && !submittedAnswersByItemId[rawOpenQuestionId]
      ? rawOpenQuestionId
      : undefined;
  const runningQuestionId =
    rawRunningQuestionId && !submittedAnswersByItemId[rawRunningQuestionId]
      ? rawRunningQuestionId
      : undefined;

  const latestMessage = items
    .filter(
      (item) =>
        !suppressedFallbackIds.has(item.id) &&
        (item.type === "userMessage" ||
          (item.type === "agentMessage" &&
            (item.text.trim() || item.blocks.some((b) => b.type !== "text")))),
    )
    .at(-1);
  const firstUserMessage = items.find((item) => item.type === "userMessage");

  const turnPlan = extractTurnPlan(items);
  const consumedPlanIds = turnPlan?.consumedItemIds;

  const turnSubagents = extractTurnSubagents(items, {
    isRunning,
    subagentSnapshots,
    childSessions,
  });
  const consumedSubagentIds = turnSubagents.consumedItemIds;

  const groups: { activity: boolean; items: [AgentTimelineItem, ...AgentTimelineItem[]] }[] = [];
  for (const item of items) {
    if (
      consumedPlanIds?.has(item.id) ||
      consumedSubagentIds.has(item.id) ||
      suppressedFallbackIds.has(item.id) ||
      (item.type === "agentMessage" &&
        !item.text.trim() &&
        !item.blocks.some((b) => b.type !== "text")) ||
      (item.type === "thought" && !item.text.trim()) ||
      (item.type === "plan" && !item.entries.length)
    ) {
      continue;
    }
    const isQuestionTool = item.type === "toolCall" && questionsByItemId.has(item.id);
    // 回复进行中保留阶段性正文作为分隔，只把夹在回复之前的思考和工具调用归为过程组；
    // 整轮结束后再连同中间「进度更新」一起收进最终回复前的统一折叠项。
    const activity =
      item.type === "agentMessage"
        ? !isRunning && latestMessage?.type === "agentMessage" && item !== latestMessage
        : !isQuestionTool &&
          item.type !== "userMessage" &&
          item.type !== "plan" &&
          item.type !== "compaction" &&
          item.type !== "notice";
    const previous = groups.at(-1);
    if (activity && previous?.activity) {
      previous.items.push(item);
    } else {
      groups.push({ activity, items: [item] });
    }
  }

  function renderApprovals(toolCall?: AgentToolCallItem) {
    if (!onRespondPermission || !approvals.length) return null;
    const matched = approvals.filter((permission) =>
      toolCall
        ? permission.toolCall.toolCallId === toolCall.toolCallId
        : !items.some(
            (entry) =>
              !consumedPlanIds?.has(entry.id) &&
              !consumedSubagentIds.has(entry.id) &&
              entry.type === "toolCall" &&
              entry.toolCallId === permission.toolCall.toolCallId,
          ),
    );
    return matched.map((permission) => (
      <li key={permission.requestId}>
        <ApprovalCard permission={permission} onRespond={onRespondPermission} />
      </li>
    ));
  }

  // 运行中的任务队列固定放在本轮回复最顶部（用户消息之后、执行过程与思维链之前）；
  // 轮次结束后默认收起，合并进汇总行右侧的「○ N/N steps」独立切换胶囊，点击可随时重新展开。
  const runningPlanNode =
    isRunning && turnPlan ? (
      <li key="turn-plan-running">
        <CodingPlanCard plan={turnPlan.plan} isRunning />
      </li>
    ) : null;
  const completedPlanToggle =
    !isRunning && turnPlan ? (
      <CodingPlanStepToggle
        plan={turnPlan.plan}
        expanded={planExpanded}
        onToggle={() => setPlanExpanded((current) => !current)}
      />
    ) : null;
  const completedPlanPanel =
    !isRunning && turnPlan && planExpanded ? (
      <CodingPlanCard plan={turnPlan.plan} isRunning={false} className="mt-2.5" />
    ) : null;
  const subagentsNode =
    turnSubagents.subagents.length > 0 ? (
      <li key="turn-subagents">
        <CodingSubagentsCard
          subagents={turnSubagents.subagents}
          onCancelSubagent={onCancelSubagent}
          baseDir={projectPath}
        />
      </li>
    ) : null;
  const leadingUserGroupIndex = groups.findIndex((group) => group.items[0].type === "userMessage");
  const firstActivityGroupIndex = groups.findIndex((group) => group.activity);
  let lastActivityGroupIndex = -1;
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (groups[i]?.activity) {
      lastActivityGroupIndex = i;
      break;
    }
  }
  const subagentsAnchorIndex =
    lastActivityGroupIndex >= 0
      ? lastActivityGroupIndex
      : isRunning
        ? groups.length - 1
        : leadingUserGroupIndex;
  // 若已结束轮次有任务队列但没有执行过程折叠行，则把任务队列切换行挂在用户消息下方（或列表顶部）。
  const standaloneCompletedPlanNode =
    !isRunning && turnPlan && lastActivityGroupIndex < 0 ? (
      <li key="turn-plan-completed" className="min-w-0">
        {completedPlanToggle}
        {completedPlanPanel}
      </li>
    ) : null;

  function resolveSubmittedQuestionAnswers(
    itemId: string,
    questions: readonly CodingQuestion[] | undefined,
  ): Readonly<Record<string, readonly string[]>> | undefined {
    if (!questions?.length) return undefined;
    const direct = submittedAnswersByItemId[itemId];
    if (direct) return direct;
    const itemIndex = items.findIndex((entry) => entry.id === itemId);
    if (itemIndex >= 0) {
      for (let i = itemIndex + 1; i < items.length; i += 1) {
        const later = items[i];
        if (later?.type !== "userMessage") continue;
        const text = later.blocks
          .filter((b): b is Extract<AgentPromptInput, { type: "text" }> => b.type === "text")
          .map((b) => b.text)
          .join("\n");
        const parsed = parseQuestionAnswersFromText(questions, text);
        if (parsed) return parsed;
      }
    }
    return parseQuestionAnswersFromText(questions, nextTurnUserText);
  }

  return (
    <ol aria-label={t("coding.timeline.listAria")} className="flex flex-col gap-5">
      {leadingUserGroupIndex < 0 && runningPlanNode}
      {leadingUserGroupIndex < 0 && standaloneCompletedPlanNode}
      {subagentsAnchorIndex < 0 && subagentsNode}
      {groups.map(({ activity: isActivity, items: [item, ...rest] }, index) => {
        if (item.type === "userMessage") {
          return (
            <Fragment key={item.id}>
              <UserMessage
                blocks={item.blocks}
                startedAtMs={item === firstUserMessage ? startedAtMs : undefined}
                onResend={onResend}
                resendDisabled={resendDisabled}
                projectPath={projectPath}
              />
              {index === leadingUserGroupIndex && runningPlanNode}
              {index === leadingUserGroupIndex && standaloneCompletedPlanNode}
              {index === subagentsAnchorIndex && subagentsNode}
            </Fragment>
          );
        }
        const next = groups[index + 1];
        const nextIsQuestion =
          next?.items[0].type === "toolCall" && questionsByItemId.has(next.items[0].id);
        const beforeReply =
          isActivity &&
          !isRunning &&
          !next?.activity &&
          (next?.items[0].type === "agentMessage" || nextIsQuestion);
        const hasFollowingReply =
          isActivity &&
          groups.slice(index + 1).some((group) => {
            const first = group.items[0];
            return (
              first.type === "agentMessage" ||
              (first.type === "toolCall" && questionsByItemId.has(first.id))
            );
          });
        if (!isActivity) {
          const itemQuestions = questionsByItemId.get(item.id);
          const isInteractiveQuestion =
            item.id === openQuestionId || (isRunning && item.id === runningQuestionId);
          const hasFollowingActivity = groups.slice(index + 1).some((group) => group.activity);
          const isProgressMessage =
            item.type === "agentMessage" &&
            isAgentMessageProgress({
              isLatestMessage: latestMessage?.type === "agentMessage" && item === latestMessage,
              hasFollowingActivity,
            });
          return (
            <Fragment key={item.id}>
              <TimelineItem
                item={item}
                progress={isProgressMessage}
                hideFooter={isRunning}
                projectPath={projectPath}
                questions={itemQuestions}
                questionAnswers={
                  !isInteractiveQuestion
                    ? resolveSubmittedQuestionAnswers(item.id, itemQuestions)
                    : undefined
                }
                interactiveQuestion={isInteractiveQuestion}
                onAnswer={
                  item.id === openQuestionId && onResend && itemQuestions
                    ? async (answers) => {
                        const ok = await onResend([
                          { type: "text", text: formatQuestionAnswers(itemQuestions, answers) },
                        ]);
                        if (ok) {
                          setSubmittedAnswersByItemId((current) => ({
                            ...current,
                            [item.id]: answers,
                          }));
                        }
                        return ok;
                      }
                    : undefined
                }
                answerDisabled={isRunning || resendDisabled}
                hideDuration={
                  !isRunning &&
                  item === latestMessage &&
                  Boolean(groups[index - 1]?.activity) &&
                  (durationMs !== undefined ||
                    activityDurationMs(groups[index - 1]?.items ?? []) !== undefined)
                }
              />
              {item.type === "toolCall" && renderApprovals(item)}
              {index === subagentsAnchorIndex && subagentsNode}
            </Fragment>
          );
        }
        const activity = [item, ...rest];
        const activityItems = activity.map((entry) => (
          <TimelineItem key={entry.id} item={entry} progress projectPath={projectPath} />
        ));
        const runningTool = [...activity]
          .reverse()
          .find(
            (entry): entry is AgentToolCallItem =>
              entry.type === "toolCall" &&
              (entry.status === "in_progress" || entry.status === "pending"),
          );
        // 回复进行中且下方尚未出现新回复时，这一段是正在推进的最新执行过程：
        // 单行固定按「执行过程 · 耗时 · x 项 · 正在执行的内容」展示，末尾过长自动省略。
        const isActiveSegment = isRunning && !hasFollowingReply;
        const activeLabel = isActiveSegment
          ? activeActivityLabel(activity, runningTool)
          : undefined;
        const isMainTurnSummary =
          !isRunning &&
          ((beforeReply && (next?.items[0] === latestMessage || nextIsQuestion)) ||
            (!hasFollowingReply && index === groups.length - 1));
        const activeStartMs = isActiveSegment
          ? ((index === firstActivityGroupIndex ? startedAtMs : undefined) ??
            activityStartMs(activity) ??
            startedAtMs)
          : undefined;
        const groupDurationMs = isMainTurnSummary
          ? (durationMs ?? activityDurationMs(activity))
          : !isActiveSegment
            ? activityDurationMs(activity)
            : undefined;
        const durationText = isActiveSegment
          ? activeStartMs != null
            ? formatLiveElapsed(Math.max(0, liveNowMs - activeStartMs))
            : undefined
          : groupDurationMs !== undefined
            ? formatDuration(groupDurationMs)
            : undefined;
        const attachCompletedPlan =
          !isRunning && Boolean(turnPlan) && index === lastActivityGroupIndex;
        const baseTitle = attachCompletedPlan
          ? durationText
            ? t("coding.timeline.workedFor", { duration: durationText })
            : t("coding.timeline.activity")
          : [
              t("coding.timeline.activity"),
              durationText,
              t("coding.timeline.activityItems", { count: activity.length }),
            ]
              .filter(Boolean)
              .join(" · ");
        const closedTitle = activeLabel ? `${baseTitle} · ${activeLabel}` : baseTitle;
        return (
          <Fragment key={item.id}>
            <Step
              title={closedTitle}
              openTitle={activeLabel ? baseTitle : undefined}
              status={isActiveSegment || runningTool ? "in_progress" : undefined}
              extraTrigger={attachCompletedPlan ? completedPlanToggle : undefined}
              afterTrigger={attachCompletedPlan ? completedPlanPanel : undefined}
            >
              <ol
                aria-label={t("coding.timeline.stepsAria")}
                className="flex min-w-0 flex-col gap-2"
              >
                {activityItems}
              </ol>
            </Step>
            {activity.map((entry) => (entry.type === "toolCall" ? renderApprovals(entry) : null))}
            {index === subagentsAnchorIndex && subagentsNode}
            {beforeReply && !attachCompletedPlan && (
              <li aria-hidden="true" className="-mt-2.5">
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
  blocks,
  startedAtMs,
  onResend,
  resendDisabled,
  projectPath,
}: {
  blocks: AgentPromptInput[];
  startedAtMs?: number;
  onResend?: Resend;
  resendDisabled?: boolean;
  projectPath?: string;
}) {
  const { t, locale } = useT();
  const intlLocale = locale === "en" ? "en-US" : "zh-CN";
  const [edit, setEdit] = useState<string>();
  const rawText = blocks
    .filter((part): part is Extract<AgentPromptInput, { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join("\n");
  const mentions = extractInjectedMentions(rawText);
  const cleanedBase = stripInjectedMentionsText(
    stripInjectedSkillsText(stripInjectedMemoryText(rawText)),
  );
  const localAttachments = extractLocalAttachments(cleanedBase);
  const text = stripLocalAttachmentsText(cleanedBase);
  const nonText = blocks.filter((part) => part.type !== "text");
  if (!text && nonText.length === 0 && mentions.length === 0 && localAttachments.length === 0) {
    return null;
  }
  const time = startedAtMs == null ? undefined : new Date(startedAtMs);

  async function resend() {
    if (!onResend || resendDisabled || !edit?.trim()) return;
    const input: AgentPromptInput[] = [
      { type: "text", text: edit.trim() },
      ...(mentions.length > 0
        ? [{ type: "text" as const, text: formatMentionsPromptBlock(mentions) }]
        : []),
      ...(localAttachments.length > 0
        ? [{ type: "text" as const, text: formatLocalAttachmentsPromptBlock(localAttachments) }]
        : []),
      ...nonText,
    ];
    if (await onResend(input)) setEdit(undefined);
  }

  return (
    <li>
      <Message align="end" data-selectable className="text-base">
        <MessageContent className="group/user-message w-fit max-w-4/5 gap-1.5">
          {edit === undefined ? (
            <Bubble align="end" variant="muted" className="max-w-full">
              <BubbleContent className="rounded-2xl! border-0 px-4 py-2.5 text-base [&_p]:whitespace-pre-line">
                {text && <Markdown text={text} baseDir={projectPath} />}
                {(mentions.length > 0 || localAttachments.length > 0 || nonText.length > 0) && (
                  <ul
                    aria-label={t("coding.timeline.sentAttachmentsAria")}
                    className="mt-2 flex flex-wrap items-end gap-2 first:mt-0"
                  >
                    {mentions.map((mention) => {
                      const meta = mentionDisplayMeta(mention);
                      return (
                        <li key={mentionKey(mention)} className="min-w-0 max-w-full">
                          <MediaAttachment
                            title={meta.title}
                            description={meta.description}
                            icon={<MentionVisualIcon mention={mention} />}
                          />
                        </li>
                      );
                    })}
                    {localAttachments.map((attachment) => (
                      <li key={`localAttachment:${attachment.path}`} className="min-w-0 max-w-full">
                        <CodingAttachmentCard
                          name={attachment.name}
                          path={attachment.path}
                          kind={attachment.kind}
                        />
                      </li>
                    ))}
                    {nonText.map((part, index) => (
                      <li key={attachmentKey(part, index)} className="min-w-0 max-w-full">
                        <UserAttachment part={part} />
                      </li>
                    ))}
                  </ul>
                )}
              </BubbleContent>
            </Bubble>
          ) : (
            <Textarea
              className="w-96 max-w-full"
              aria-label={t("coding.timeline.editMessageAria")}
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
                  <time dateTime={time.toISOString()} title={time.toLocaleString(intlLocale)}>
                    {time.toLocaleTimeString(intlLocale, { hour: "numeric", minute: "2-digit" })}
                  </time>
                )}
                <CopyMessageButton text={text} />
                {onResend && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("coding.timeline.editAndResend")}
                    title={t("coding.timeline.editAndResend")}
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
                  {t("common.cancel")}
                </Button>
                <Button
                  size="xs"
                  disabled={resendDisabled || !edit.trim()}
                  onClick={() => void resend()}
                >
                  {t("coding.timeline.resend")}
                </Button>
              </>
            )}
          </MessageFooter>
        </MessageContent>
      </Message>
    </li>
  );
}

function attachmentKey(part: Exclude<AgentPromptInput, { type: "text" }>, index: number): string {
  switch (part.type) {
    case "localImage":
      return `localImage:${part.path}`;
    case "image":
      return `image:${part.uri ?? index}`;
    case "resource_link":
      return `resource_link:${part.uri}`;
    case "resource":
      return `resource:${part.resource.uri}`;
    case "audio":
      return `audio:${index}`;
  }
}

function CopyMessageButton({ text }: { text: string }) {
  const { t } = useT();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyStatus =
    copyState === "copied"
      ? t("coding.timeline.copied")
      : copyState === "failed"
        ? t("coding.timeline.copyFailed")
        : "";
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t("coding.timeline.copyContent")}
        title={copyStatus || t("coding.timeline.copyContent")}
        disabled={!text}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopyState("copied");
          } catch {
            setCopyState("failed");
          }
        }}
      >
        {copyState === "copied" ? <Check /> : <Copy />}
      </Button>
      <span role="status" className="sr-only">
        {copyStatus}
      </span>
    </>
  );
}

function ReplyTime({ completedAtMs }: { completedAtMs: number }) {
  const { t, locale } = useT();
  const intlLocale = locale === "en" ? "en-US" : "zh-CN";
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
      ? t("coding.timeline.justNow")
      : elapsedMinutes < 60
        ? t("coding.timeline.minutesAgo", { count: elapsedMinutes })
        : time.toLocaleTimeString(intlLocale, { hour: "2-digit", minute: "2-digit" });
  return (
    <time dateTime={time.toISOString()} title={time.toLocaleString(intlLocale)}>
      {label}
    </time>
  );
}

function activityStartMs(activity: readonly AgentTimelineItem[]): number | undefined {
  let minStart: number | undefined;
  for (const item of activity) {
    if (item.type !== "thought" && item.type !== "toolCall" && item.type !== "agentMessage") {
      continue;
    }
    const start = item.startedAtMs ?? item.completedAtMs;
    if (start != null && (minStart === undefined || start < minStart)) minStart = start;
  }
  return minStart;
}

function formatLiveElapsed(ms: number): string {
  const seconds = Math.max(1, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return t("coding.tool.durationMinSec", {
    minutes: Math.floor(seconds / 60),
    seconds: seconds % 60,
  });
}

function activityDurationMs(activity: readonly AgentTimelineItem[]): number | undefined {
  let minStart: number | undefined;
  let maxEnd: number | undefined;
  let hasClosedSpan = false;
  for (const item of activity) {
    if (item.type !== "thought" && item.type !== "toolCall" && item.type !== "agentMessage") {
      continue;
    }
    if (item.startedAtMs != null && item.completedAtMs != null) {
      hasClosedSpan = true;
    }
    const start = item.startedAtMs ?? item.completedAtMs;
    const end = item.completedAtMs ?? item.startedAtMs;
    if (start != null && (minStart === undefined || start < minStart)) minStart = start;
    if (end != null && (maxEnd === undefined || end > maxEnd)) maxEnd = end;
  }
  if (minStart === undefined || maxEnd === undefined || maxEnd < minStart) return undefined;
  if (maxEnd === minStart && !hasClosedSpan) return undefined;
  return maxEnd - minStart;
}

function activeActivityLabel(
  activity: readonly AgentTimelineItem[],
  runningTool?: AgentToolCallItem,
): string | undefined {
  if (runningTool) {
    if (isSubagentSpawnToolCall(runningTool)) {
      return t("coding.timeline.subagentActivity", { name: subagentDisplayName(runningTool) });
    }
    if (runningTool.title) return runningTool.title;
  }
  const last = activity.at(-1);
  if (!last) return undefined;
  if (last.type === "thought") return t("coding.subagent.thinking");
  if (last.type === "toolCall") {
    return isSubagentSpawnToolCall(last)
      ? t("coding.timeline.subagentActivity", { name: subagentDisplayName(last) })
      : last.title;
  }
  return undefined;
}

function summarizeThought(text: string): string {
  for (const rawLine of text.split(/\r?\n/)) {
    const cleaned = rawLine
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*+>]\s+/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/[*_`~]/g, "")
      .trim();
    if (cleaned) return cleaned;
  }
  return "";
}

function toolIcon(kind: ToolKind | undefined): ReactNode {
  switch (kind) {
    case "execute":
      return <Terminal />;
    case "edit":
    case "delete":
    case "move":
      return <FileCode2 />;
    case "read":
    case "search":
      return <FileSearch />;
    case "fetch":
      return <Globe />;
    case "think":
      return <Brain />;
    default:
      return <Wrench />;
  }
}

function formatJsonPreview(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") return value.trim() ? value : undefined;
  try {
    const text = JSON.stringify(value, null, 2);
    return text && text !== "{}" && text !== "[]" ? text : undefined;
  } catch {
    return undefined;
  }
}

function ResolvedImageView({
  image,
  silentOnError = false,
}: {
  image: ResolvedMediaImage;
  silentOnError?: boolean;
}) {
  const { t } = useT();
  const defaultTitle = t("coding.timeline.image");
  const caption = image.title && image.title !== defaultTitle ? image.title : undefined;
  return (
    <InlineImage
      src={image.kind === "src" ? image.src : undefined}
      localPath={image.kind === "local" ? image.path : undefined}
      mimeType={image.kind === "local" ? image.mimeType : undefined}
      alt={image.title}
      caption={caption}
      description={image.description}
      silentOnError={silentOnError}
    />
  );
}

function renderToolContent(entry: ToolCallContent, index: number, projectPath?: string): ReactNode {
  if (entry.type === "diff") {
    const lines: string[] = [];
    if (entry.oldText != null) {
      for (const line of entry.oldText.split("\n")) lines.push(`- ${line}`);
    }
    for (const line of entry.newText.split("\n")) lines.push(`+ ${line}`);
    return (
      <Output key={`diff-${entry.path}-${index}`} title={entry.path} text={lines.join("\n")} />
    );
  }
  if (entry.type === "content") {
    return renderContentBlock(entry.content, index, projectPath);
  }
  if (entry.type === "terminal") {
    return (
      <p key={`term-${entry.terminalId}-${index}`} className="text-xs text-muted-foreground">
        {t("coding.timeline.terminalOutput", { id: entry.terminalId })}
      </p>
    );
  }
  if (entry.type === "session") {
    return (
      <p key={`session-${entry.sessionId}-${index}`} className="text-xs text-muted-foreground">
        {t("coding.timeline.linkedSession", { id: entry.sessionId })}
      </p>
    );
  }
  return null;
}

/** 渲染工具调用 content 列表：相邻的图片块合并成流式画廊横排展示，文本/diff 仍保持纵向顺序。 */
function renderToolContentList(
  entries: readonly ToolCallContent[],
  projectPath?: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let imageBatch: { key: string; image: ResolvedMediaImage }[] = [];

  function flushImageBatch(anchorIndex: number) {
    if (imageBatch.length === 0) return;
    const batch = imageBatch;
    imageBatch = [];
    nodes.push(
      <div key={`tool-images-${anchorIndex}`} className="flex flex-wrap items-start gap-2">
        {batch.map((entry) => (
          <ResolvedImageView key={entry.key} image={entry.image} />
        ))}
      </div>,
    );
  }

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry) continue;
    const resolvedImage =
      entry.type === "content"
        ? resolveContentBlockImage(entry.content, {
            baseDir: projectPath,
            fallbackTitle: t("coding.timeline.image"),
          })
        : undefined;
    if (resolvedImage) {
      imageBatch.push({ key: `img-${index}`, image: resolvedImage });
      continue;
    }
    flushImageBatch(index);
    const rendered = renderToolContent(entry, index, projectPath);
    if (rendered !== null) nodes.push(rendered);
  }
  flushImageBatch(entries.length);
  return nodes;
}

function renderContentBlock(block: ContentBlock, index: number, projectPath?: string): ReactNode {
  if (block.type === "text") {
    return block.text ? (
      <Output key={`text-${index}`} title={t("coding.timeline.output")} text={block.text} />
    ) : null;
  }
  const resolvedImage = resolveContentBlockImage(block, {
    baseDir: projectPath,
    fallbackTitle: t("coding.timeline.image"),
  });
  if (resolvedImage) {
    return <ResolvedImageView key={`img-${index}`} image={resolvedImage} />;
  }
  if (block.type === "image") {
    return (
      <MediaAttachment
        key={`img-${index}`}
        title={t("coding.timeline.image")}
        icon={<Image aria-hidden="true" />}
      />
    );
  }
  if (block.type === "resource_link") {
    return (
      <MediaAttachment
        key={`link-${block.uri}-${index}`}
        title={block.name}
        description={block.uri}
        icon={<Link aria-hidden="true" />}
      />
    );
  }
  if (block.type === "resource") {
    return "text" in block.resource ? (
      <Output
        key={`res-${block.resource.uri}-${index}`}
        title={block.resource.uri}
        text={block.resource.text}
      />
    ) : (
      <MediaAttachment
        key={`res-${block.resource.uri}-${index}`}
        title={block.resource.uri}
        icon={<Link aria-hidden="true" />}
      />
    );
  }
  return (
    <MediaAttachment
      key={`audio-${index}`}
      title={t("coding.timeline.audio")}
      icon={<AudioLines aria-hidden="true" />}
    />
  );
}

function TimelineItem({
  item,
  progress,
  hideFooter,
  hideDuration,
  projectPath,
  questions,
  questionAnswers,
  interactiveQuestion,
  onAnswer,
  answerDisabled,
}: {
  item: AgentTimelineItem;
  progress?: boolean;
  hideFooter?: boolean;
  hideDuration?: boolean;
  projectPath?: string;
  questions?: CodingQuestion[];
  questionAnswers?: Readonly<Record<string, readonly string[]>>;
  interactiveQuestion?: boolean;
  onAnswer?: (answers: Record<string, string[]>) => Promise<boolean>;
  answerDisabled?: boolean;
}) {
  const { t } = useT();
  switch (item.type) {
    case "agentMessage": {
      const duration =
        item.startedAtMs != null &&
        item.completedAtMs != null &&
        item.completedAtMs >= item.startedAtMs
          ? item.completedAtMs - item.startedAtMs
          : undefined;
      const mediaBlocks = item.blocks.filter((block) => block.type !== "text");
      if (!item.text && !mediaBlocks.length) return null;
      return (
        <li>
          <Message data-selectable className="group/agent-message text-base">
            <MessageContent className={progress ? "gap-1.5 text-foreground" : "gap-3"}>
              {progress && (
                <MessageHeader className="px-0">
                  {t("coding.timeline.progressUpdate")}
                </MessageHeader>
              )}
              {item.text && <Markdown text={item.text} baseDir={projectPath} />}
              {mediaBlocks.length > 0 && (
                <div className="flex flex-wrap items-start gap-2">
                  {mediaBlocks.map((block, index) => renderContentBlock(block, index, projectPath))}
                </div>
              )}
              {shouldShowAgentMessageFooter({
                hasText: Boolean(item.text),
                isProgress: Boolean(progress),
                isRunning: Boolean(hideFooter),
              }) && (
                <MessageFooter className="gap-2 px-0 [@media(hover:hover)]:opacity-0 group-hover/agent-message:opacity-100 group-focus-within/agent-message:opacity-100">
                  <CopyMessageButton text={item.text} />
                  {!hideDuration && duration !== undefined && (
                    <span>
                      {t("coding.timeline.duration", { duration: formatDuration(duration) })}
                    </span>
                  )}
                  {item.completedAtMs != null && <ReplyTime completedAtMs={item.completedAtMs} />}
                </MessageFooter>
              )}
            </MessageContent>
          </Message>
        </li>
      );
    }
    case "thought": {
      const trimmed = item.text.trim();
      if (!trimmed) return null;
      const summary = summarizeThought(trimmed);
      const duration =
        item.startedAtMs != null &&
        item.completedAtMs != null &&
        item.completedAtMs >= item.startedAtMs
          ? formatDuration(item.completedAtMs - item.startedAtMs)
          : undefined;
      return (
        <Step
          icon={<Brain />}
          title={
            summary
              ? t("coding.timeline.thoughtWithSummary", { summary })
              : t("coding.timeline.thought")
          }
          openTitle={t("coding.timeline.thought")}
          detail={duration}
          openDetail={duration}
        >
          <div className="text-[13px] leading-relaxed text-muted-foreground [&_[data-slot=markdown]]:text-[13px] [&_[data-slot=markdown]]:leading-relaxed [&_[data-slot=markdown]]:text-muted-foreground">
            <Markdown text={item.text} baseDir={projectPath} />
          </div>
        </Step>
      );
    }
    case "toolCall": {
      if (questions?.length) {
        if (interactiveQuestion) {
          return (
            <li>
              <CodingQuestionnaire
                questions={questions}
                disabled={answerDisabled || !onAnswer}
                onSubmit={(answers) => (onAnswer ? onAnswer(answers) : false)}
              />
            </li>
          );
        }
        return (
          <li>
            <CodingQuestionSummary questions={questions} answers={questionAnswers} />
          </li>
        );
      }
      const inputText = formatJsonPreview(item.rawInput);
      const outputText = !item.content.length ? formatJsonPreview(item.rawOutput) : undefined;
      const supplementaryImages = extractToolCallSupplementaryImages(item, {
        baseDir: projectPath,
        fallbackTitle: t("coding.timeline.image"),
      });
      const hasExplicitImages = item.content.some(
        (entry) =>
          entry.type === "content" &&
          Boolean(resolveContentBlockImage(entry.content, { baseDir: projectPath })),
      );
      const hasDetail =
        item.content.length > 0 ||
        item.locations.length > 0 ||
        supplementaryImages.length > 0 ||
        Boolean(inputText) ||
        Boolean(outputText);
      const detail =
        item.status === "failed"
          ? t("coding.timeline.statusFailed")
          : item.status === "pending"
            ? t("coding.timeline.statusPending")
            : item.locations.length === 1
              ? item.locations[0]?.path.split("/").pop()
              : item.locations.length > 1
                ? t("coding.timeline.locationsCount", { count: item.locations.length })
                : undefined;
      const icon =
        item.kind === "read" && (hasExplicitImages || supplementaryImages.length > 0) ? (
          <Image />
        ) : (
          toolIcon(item.kind)
        );
      return (
        <Step icon={icon} title={item.title} status={item.status} detail={detail}>
          {hasDetail ? (
            <>
              {item.locations.length > 0 && (
                <ul className="font-mono text-xs text-muted-foreground">
                  {item.locations.map((loc) => (
                    <li key={`${loc.path}:${loc.line ?? ""}`}>
                      {loc.path}
                      {loc.line ? `:${loc.line}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              {inputText && <Output title={t("coding.timeline.params")} text={inputText} />}
              {supplementaryImages.length > 0 && (
                <div className="flex flex-wrap items-start gap-2">
                  {supplementaryImages.map((image, index) => (
                    <ResolvedImageView
                      key={image.kind === "local" ? `sup-local-${image.path}` : `sup-src-${index}`}
                      image={image}
                      silentOnError
                    />
                  ))}
                </div>
              )}
              {renderToolContentList(item.content, projectPath)}
              {outputText && <Output title={t("coding.timeline.result")} text={outputText} />}
            </>
          ) : undefined}
        </Step>
      );
    }
    case "plan":
      return null;
    case "compaction":
      return (
        <li
          title={t("coding.timeline.compactedTooltip")}
          className="my-2 flex items-center gap-3 text-xs text-muted-foreground"
        >
          <span aria-hidden="true" className="h-px flex-1 bg-border" />
          <span className="flex shrink-0 items-center gap-1.5">
            <FoldVertical aria-hidden="true" className="size-3.5" />
            {t("coding.timeline.compacted")}
          </span>
          <span aria-hidden="true" className="h-px flex-1 bg-border" />
        </li>
      );
    case "notice":
      return (
        <li>
          <p
            role={item.severity === "error" ? "alert" : "status"}
            className={
              item.severity === "error"
                ? "text-sm text-destructive"
                : item.severity === "warning"
                  ? "text-sm text-amber-600 dark:text-amber-400"
                  : "text-xs text-muted-foreground"
            }
          >
            {item.message}
          </p>
        </li>
      );
    case "userMessage":
      return null;
  }
}

function localPathFromImageUri(uri?: string | null): string | undefined {
  if (!uri) return undefined;
  const trimmed = uri.trim();
  if (trimmed.startsWith("/")) return trimmed;
  if (trimmed.startsWith("file://")) {
    try {
      return decodeURIComponent(new URL(trimmed).pathname);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function UserAttachment({
  part,
  imageClassName = "w-24!",
}: {
  part: Exclude<AgentPromptInput, { type: "text" }>;
  imageClassName?: string;
}) {
  const { t } = useT();
  const path =
    part.type === "localImage"
      ? part.path
      : part.type === "image" && !part.data
        ? localPathFromImageUri(part.uri)
        : undefined;
  const [preview, setPreview] = useState<{ path: string; image?: string; error?: boolean }>();
  useEffect(() => {
    if (!path || !isDesktop) return;
    let cancelled = false;
    const ext = path.split(".").at(-1)?.toLowerCase();
    const mime = ext === "jpg" || ext === "jpeg" ? "jpeg" : ext || "png";
    void readWorkspaceFile(path).then(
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
  }, [path]);

  switch (part.type) {
    case "localImage": {
      const current = preview?.path === part.path ? preview : undefined;
      return (
        <MediaAttachment
          title={
            current?.error ? t("coding.timeline.imagePreviewError") : t("coding.timeline.image")
          }
          image={current?.image}
          icon={<Image aria-hidden="true" />}
          imageClassName={imageClassName}
          thumbnailOnly
        />
      );
    }
    case "image": {
      const fallbackLocal = path && preview?.path === path ? preview : undefined;
      const dataUrl = part.data
        ? `data:${part.mimeType || "image/png"};base64,${part.data}`
        : fallbackLocal?.image;
      return (
        <MediaAttachment
          title={
            fallbackLocal?.error
              ? t("coding.timeline.imagePreviewError")
              : t("coding.timeline.image")
          }
          image={dataUrl}
          icon={<Image aria-hidden="true" />}
          imageClassName={imageClassName}
          thumbnailOnly
        />
      );
    }
    case "resource_link":
      return (
        <MediaAttachment
          title={part.name}
          description={t("coding.timeline.referencePrefix", { uri: part.uri })}
          icon={<Link aria-hidden="true" />}
        />
      );
    case "resource":
      return (
        <MediaAttachment
          title={part.resource.uri.split("/").pop() || part.resource.uri}
          description={t("coding.timeline.resourcePrefix", { uri: part.resource.uri })}
          icon={<Link aria-hidden="true" />}
        />
      );
    case "audio":
      return (
        <MediaAttachment
          title={t("coding.timeline.audio")}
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
  const { t } = useT();
  const [failedImage, setFailedImage] = useState<string>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const preview = image && image !== failedImage && isSafeImageSrc(image);
  const previewSrc = preview ? image : undefined;

  useEffect(() => {
    if (!previewSrc) setPreviewOpen(false);
  }, [previewSrc]);

  return (
    <>
      <Attachment
        size="sm"
        className={thumbnailOnly ? "min-w-0" : undefined}
        aria-label={thumbnailOnly ? title : undefined}
      >
        {previewSrc ? (
          <AttachmentMedia variant="image" className={imageClassName}>
            <img
              src={previewSrc}
              alt={title}
              loading="lazy"
              className="transition-transform duration-150 group-hover/attachment:scale-[1.03]"
              onError={() => setFailedImage(previewSrc)}
            />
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
        {previewSrc && (
          <AttachmentTrigger
            aria-label={t("coding.timeline.previewAria", { title })}
            title={t("coding.timeline.clickToZoom")}
            className="cursor-zoom-in rounded-xl"
            onClick={() => setPreviewOpen(true)}
            onDoubleClick={() => setPreviewOpen(true)}
          />
        )}
      </Attachment>
      {previewSrc && (
        <ImagePreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          src={previewSrc}
          alt={title}
        />
      )}
    </>
  );
}

function Output({ title, text }: { title: string; text: string }) {
  const { t } = useT();
  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle>{title}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton
            value={text}
            aria-label={t("coding.timeline.copyOutput")}
            title={t("coding.timeline.copyOutput")}
          />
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
  openTitle,
  icon,
  detail,
  openDetail,
  forceOpen = false,
  status,
  extraTrigger,
  afterTrigger,
  children,
}: {
  title: string;
  openTitle?: string;
  icon?: ReactNode;
  detail?: ReactNode;
  openDetail?: ReactNode;
  forceOpen?: boolean;
  status?: string;
  extraTrigger?: ReactNode;
  afterTrigger?: ReactNode;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const isOpen = forceOpen || open;
  const effectiveTitle = isOpen && openTitle !== undefined ? openTitle : title;
  const effectiveDetail = isOpen && openDetail !== undefined ? openDetail : detail;
  const traceStatus =
    status === "in_progress" || status === "pending"
      ? "running"
      : status === "failed"
        ? "error"
        : undefined;
  const line = (
    <TraceLine status={traceStatus}>
      {icon && <TraceIcon>{icon}</TraceIcon>}
      <TraceTitle title={effectiveTitle} className="tabular-nums">
        {effectiveTitle}
      </TraceTitle>
      {effectiveDetail && <TraceDescription>{effectiveDetail}</TraceDescription>}
    </TraceLine>
  );
  return (
    <li className="min-w-0">
      <Trace>
        {children ? (
          <TraceCollapsible open={isOpen} onOpenChange={setOpen}>
            {extraTrigger ? (
              <div className="flex flex-wrap items-center gap-2">
                <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
                {extraTrigger}
              </div>
            ) : (
              <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            )}
            {afterTrigger}
            <TraceCollapsibleContent
              status={traceStatus}
              className="flex flex-col gap-2 text-[13px] [&_[data-slot=message]]:text-[13px]"
              data-selectable
            >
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
