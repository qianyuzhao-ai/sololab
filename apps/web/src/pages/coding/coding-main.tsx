import type { CodexClient, ReasoningEffort, v2 } from "@sololab/codex-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CornerDownLeft,
  Folder,
  FolderOpen,
  Hand,
  MessageSquare,
  Mic,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  UserCheck,
  X,
  Zap,
} from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { Composer } from "../../components/composer.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { InputGroupButton } from "../../components/ui/input-group.tsx";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "../../components/ui/message-scroller.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import {
  describeFastTier,
  groupModels,
  readProjectModelChoice,
  resolveModelChoice,
  STANDARD_TIER,
  saveProjectModelChoice,
  threadServiceTier,
} from "../../lib/coding/model-choice.ts";
import {
  type CodingSafetyMode,
  readProjectSafetyMode,
  type SavedSafetyMode,
  saveProjectSafetyMode,
  turnSafety,
  useDefaultCodingSafetyMode,
} from "../../lib/coding/project-safety.ts";
import { retryCodexBusy } from "../../lib/coding/retry-busy.ts";
import { type CodingTurn, mergeTurns, type ReplyTiming } from "../../lib/coding/thread-reducer.ts";
import type { QueuedTurn } from "../../lib/coding/turn-queue.ts";
import { usePreferences } from "../../lib/preferences.ts";
import {
  ApprovalCard,
  GuardianDenialCard,
  type GuardianDenialEntry,
  type PendingApproval,
} from "./coding-approval.tsx";
import { CodingTimeline } from "./coding-timeline.tsx";
import { projectName } from "./project-picker.tsx";

const EMPTY_TURNS: CodingTurn[] = [];
const safetyModes = {
  readOnly: {
    icon: Hand,
    label: "只读",
    description: "可以查看文件，禁止写入和联网。",
  },
  ask: {
    icon: UserCheck,
    label: "请求批准",
    description: "可在工作区内编辑和执行，越界的操作由你审批。",
  },
  automatic: {
    icon: ShieldCheck,
    label: "自动",
    description: "可在工作区内编辑和执行，越界的操作先由 Codex 审核，被拒绝的再由你决定。",
  },
  fullAccess: {
    icon: ShieldAlert,
    label: "完全访问权限",
    description: "可联网并访问本机任意文件，无沙箱限制，审批跟随 Codex 设置。",
  },
} satisfies Record<CodingSafetyMode, { icon: typeof Hand; label: string; description: string }>;

// Codex 的思考等级是字符串，模型支持哪几档由 model/list 给。认不出的等级直接显示原文，不留空白。
const effortLabels: Record<string, string> = {
  none: "无",
  minimal: "极低",
  low: "低",
  medium: "中等",
  high: "高",
  xhigh: "极高",
  max: "最高",
  ultra: "超高",
};
const effortLabel = (effort: ReasoningEffort) => effortLabels[effort] ?? effort;

type CodingMainProps = {
  client: CodexClient;
  project?: string;
  projectMenuDisabled: boolean;
  onStartProjectless: () => void;
  onChooseProject: () => void;
  thread?: v2.Thread;
  isNew: boolean;
  error?: string;
  restoring?: boolean;
  pendingQuestions?: ReactNode;
  approvals: PendingApproval[];
  denials: GuardianDenialEntry[];
  queuedTurns: QueuedTurn[];
  onQueueTurn: (entry: Omit<QueuedTurn, "status">) => void;
  onRemoveQueuedTurn: (id: string) => void;
  onRetryQueuedTurn: (id: string) => void;
};

export function CodingMain(props: CodingMainProps) {
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end" scrollEdgeThreshold={80}>
      <CodingMainContent {...props} />
    </MessageScrollerProvider>
  );
}

function CodingMainContent({
  client,
  project,
  projectMenuDisabled,
  onStartProjectless,
  onChooseProject,
  thread,
  isNew,
  error,
  restoring,
  pendingQuestions,
  approvals,
  denials,
  queuedTurns,
  onQueueTurn,
  onRemoveQueuedTurn,
  onRetryQueuedTurn,
}: CodingMainProps) {
  const { codingFollowUp } = usePreferences();
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<File>();
  const [showDictationHint, setShowDictationHint] = useState(false);
  const attachmentPicker = useRef<HTMLInputElement>(null);
  const [model, setModel] = useState<string>();
  const [effort, setEffort] = useState<ReasoningEffort>();
  const [fast, setFast] = useState<boolean>();
  const [safetyMode, setSafetyMode] = useState<CodingSafetyMode>();
  const defaultSafetyMode = useDefaultCodingSafetyMode();
  const projectSafetyMode = useMemo(
    () => readProjectSafetyMode(project, defaultSafetyMode),
    [project, defaultSafetyMode],
  );
  const selectedSafetyMode = safetyMode ?? projectSafetyMode;
  const activeSafetyMode =
    !project && (selectedSafetyMode === "automatic" || selectedSafetyMode === "ask")
      ? "readOnly"
      : selectedSafetyMode;
  const [confirmFullAccess, setConfirmFullAccess] = useState(false);
  const safetyTrigger = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const sendLock = useRef(false);
  const stopLock = useRef(false);
  const queryClient = useQueryClient();
  const { scrollToEnd } = useMessageScroller();
  const liveKey = ["codex", "thread-live", thread?.id];
  const live = useQuery({ queryKey: liveKey, queryFn: () => EMPTY_TURNS, enabled: false });
  const { data: tokenUsage } = useQuery<v2.ThreadTokenUsage>({
    queryKey: ["codex", "thread-token-usage", thread?.id],
    enabled: false,
  });
  const contextWindow = tokenUsage?.modelContextWindow;
  const usedTokens = tokenUsage?.last.totalTokens;
  const contextPercent =
    contextWindow && contextWindow > 0 && usedTokens !== undefined
      ? Math.min(100, Math.max(0, (usedTokens / contextWindow) * 100))
      : undefined;
  const contextLabel =
    contextPercent === undefined
      ? "上下文占用暂无数据"
      : `上下文已占用 ${Math.round(contextPercent)}%`;
  const catalog = useQuery({
    queryKey: ["codex", "models"],
    queryFn: () => client.request<v2.ModelListResponse>("model/list", {}),
    enabled: Boolean(thread),
    staleTime: 60_000,
    retry: false,
  });
  const models = catalog.data?.data.filter((entry) => !entry.hidden) ?? [];
  const rememberedChoice = useMemo(() => readProjectModelChoice(project), [project]);
  const {
    model: selectedModel,
    effort: selectedEffort,
    fastTier,
    fast: selectedFast,
  } = resolveModelChoice({
    models,
    chosen: { model, effort, fast },
    remembered: rememberedChoice,
    thread,
    threadTier: threadServiceTier(thread?.id),
    isNew,
  });
  const fastInfo = fastTier ? describeFastTier(fastTier) : undefined;
  const efforts = selectedModel?.supportedReasoningEfforts ?? [];
  const { featured: featuredModels, more: moreModels } = groupModels(models);
  function chooseModel(next: v2.Model) {
    if (next.model === selectedModel?.model) return;
    setModel(next.model);
    setEffort(undefined);
    saveProjectModelChoice(project, { model: next.model, fast: selectedFast });
  }
  function chooseEffort(next: ReasoningEffort) {
    setEffort(next);
    saveProjectModelChoice(project, {
      model: selectedModel?.model,
      effort: next,
      fast: selectedFast,
    });
  }
  function chooseFast(next: boolean) {
    setFast(next);
    saveProjectModelChoice(project, {
      model: selectedModel?.model,
      effort: selectedEffort,
      fast: next,
    });
  }

  const history = useQuery({
    queryKey: ["codex", "thread-preview", thread?.id],
    queryFn: async () => {
      if (!thread) return [];
      const result = await client.request<v2.ThreadReadResponse>("thread/read", {
        threadId: thread.id,
        includeTurns: true,
      });
      return result.thread.turns;
    },
    enabled: Boolean(thread) && !isNew,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const replyHistory = useQuery({
    queryKey: ["codex", "thread-reply-timings", thread?.id],
    queryFn: async ({ signal }) => {
      if (!thread) return {};
      const timings: Record<string, ReplyTiming> = {};
      let cursor: string | null = null;
      do {
        signal.throwIfAborted();
        const page: v2.ThreadItemsListResponse = await client.request("thread/items/list", {
          threadId: thread.id,
          cursor,
        });
        for (const entry of page.data) {
          if (entry.item.type !== "agentMessage") continue;
          timings[entry.item.id] = {
            startedAtMs: entry.startedAtMs,
            completedAtMs: entry.completedAtMs,
          };
        }
        cursor = page.nextCursor;
      } while (cursor);
      return timings;
    },
    enabled: Boolean(thread) && !isNew && history.isSuccess,
    staleTime: 60_000,
    retry: false,
  });
  const turns = thread
    ? mergeTurns(history.data ?? EMPTY_TURNS, live.data ?? EMPTY_TURNS)
    : EMPTY_TURNS;
  const activeTurn = turns.filter((turn) => turn.status === "inProgress").at(-1);
  const loading = Boolean(thread && !isNew) && history.isPending;
  const loadError = history.isError && !history.data && Boolean(thread && !isNew);
  const settingsDisabled = sending || Boolean(activeTurn) || loading || loadError;

  async function send(editedInput?: v2.UserInput[], mode: "steer" | "queue" = "steer") {
    const text = draft.trim();
    if (
      (!editedInput && !text && !attachment) ||
      !thread ||
      loading ||
      loadError ||
      sendLock.current ||
      (!activeTurn && queuedTurns.length > 0) ||
      (editedInput && activeTurn)
    )
      return false;
    sendLock.current = true;
    setSending(true);
    setActionError(undefined);
    try {
      const input: v2.UserInput[] =
        editedInput ?? (text ? [{ type: "text", text, text_elements: [] }] : []);
      if (!editedInput && attachment) {
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") resolve(reader.result);
            else reject(new Error("无法读取图片"));
          };
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(attachment);
        });
        input.push({ type: "image", url });
      }
      const params: v2.TurnStartParams = {
        threadId: thread.id,
        input,
        model: selectedModel?.model,
        effort: selectedEffort,
        // 模型有快速档时每轮都显式传：标准是 "default"，快速是 priority。不传就跟随用户的 Codex 配置。
        ...(fastTier ? { serviceTier: selectedFast ? fastTier.id : STANDARD_TIER } : {}),
        ...turnSafety(activeSafetyMode),
      };
      if (activeTurn && mode === "queue") {
        const id = crypto.randomUUID();
        onQueueTurn({
          id,
          afterTurnId: activeTurn.id,
          label: text || attachment?.name || "附件",
          params: { ...params, clientUserMessageId: id },
        });
      } else if (activeTurn) {
        const current = mergeTurns(
          history.data ?? EMPTY_TURNS,
          queryClient.getQueryData<CodingTurn[]>(liveKey) ?? EMPTY_TURNS,
        )
          .filter((turn) => turn.status === "inProgress")
          .at(-1);
        if (!current || current.id !== activeTurn.id) {
          setActionError("上一轮已结束，补充内容已保留，可直接发送。");
          return false;
        }
        await retryCodexBusy(() =>
          client.request("turn/steer", {
            threadId: thread.id,
            expectedTurnId: current.id,
            input,
          }),
        );
      } else {
        const { turn } = await retryCodexBusy(() =>
          client.request<v2.TurnStartResponse>("turn/start", params),
        );
        queryClient.setQueryData<CodingTurn[]>(liveKey, (previous = []) =>
          previous.some((entry) => entry.id === turn.id) ? previous : [...previous, turn],
        );
      }
      if (!editedInput) {
        setDraft((value) => (value === draft ? "" : value));
        setAttachment((current) => (current === attachment ? undefined : current));
      }
      scrollToEnd({ behavior: "auto" });
      return true;
    } catch {
      setActionError(
        activeTurn ? "本轮暂时无法引导，补充内容已保留，可以改为排队。" : "发送失败，请重试。",
      );
      return false;
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  async function stop() {
    if (!thread || !activeTurn || stopLock.current) return;
    stopLock.current = true;
    setActionError(undefined);
    try {
      await client.request("turn/interrupt", { threadId: thread.id, turnId: activeTurn.id });
    } catch {
      setActionError("无法停止，请重试。");
    } finally {
      stopLock.current = false;
    }
  }

  return (
    <section aria-label="当前会话" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      {error && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <MessageScroller className="size-auto flex-1">
        <MessageScrollerViewport aria-label="Coding 对话">
          <MessageScrollerContent className="mx-auto max-w-190 px-5 py-6">
            {restoring || loading ? (
              <p role="status" className="text-sm text-muted-foreground">
                {restoring ? "正在恢复断线前的会话…" : "正在读取对话…"}
              </p>
            ) : loadError ? (
              <div className="flex flex-col items-start gap-2">
                <p role="alert" className="text-sm text-destructive">
                  无法读取对话。
                </p>
                <Button variant="outline" size="sm" onClick={() => void history.refetch()}>
                  重试
                </Button>
              </div>
            ) : turns.length ? (
              turns.map((turn) => (
                <MessageScrollerItem key={turn.id}>
                  <CodingTimeline
                    items={turn.items}
                    isRunning={turn.status === "inProgress"}
                    approvals={approvals.filter(({ request }) => request.turnId === turn.id)}
                    startedAt={turn.startedAt}
                    durationMs={turn.durationMs}
                    replyHistory={replyHistory.data}
                    liveReplyTimings={turn.replyTimings}
                    onResend={send}
                    resendDisabled={settingsDisabled}
                    answerable={turn === turns.at(-1) && !pendingQuestions}
                  />
                  {turn.status === "interrupted" && (
                    <p className="mt-2 text-xs text-muted-foreground">已停止</p>
                  )}
                  {turn.status === "inProgress" &&
                    turn.notice &&
                    (turn.notice.willRetry ? (
                      <p role="status" className="mt-2 text-sm text-muted-foreground">
                        Codex 正在重试…
                      </p>
                    ) : (
                      <p role="alert" className="mt-2 wrap-break-word text-sm text-destructive">
                        {turn.notice.error.message}
                      </p>
                    ))}
                  {turn.status === "failed" && (
                    <p role="alert" className="mt-2 break-words text-sm text-destructive">
                      {turn.error?.message ?? "这轮对话失败了。"}
                    </p>
                  )}
                </MessageScrollerItem>
              ))
            ) : (
              <div className="m-auto flex max-w-80 flex-col items-center gap-2 text-center">
                <span className="mb-2 grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
                  {thread ? <Terminal className="size-5" /> : <MessageSquare className="size-5" />}
                </span>
                <h3 className="text-lg font-semibold">
                  {thread ? "从第一条消息开始" : project ? "打开一个会话" : "打开一个项目"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {thread
                    ? "对话和执行记录会显示在这里。"
                    : project
                      ? "从左侧选择已有会话，或新建会话。"
                      : "从左侧选择本地目录，开始一个 Coding 会话。"}
                </p>
              </div>
            )}
            {approvals
              .filter(({ request }) => !turns.some((turn) => turn.id === request.turnId))
              .map((approval) => (
                <ApprovalCard key={`${typeof approval.id}:${approval.id}`} approval={approval} />
              ))}
            {denials.map((entry) => (
              <GuardianDenialCard key={entry.denial.reviewId} entry={entry} />
            ))}
            {pendingQuestions}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label="回到最新消息" />
      </MessageScroller>

      {thread && (
        <footer className="shrink-0 px-5 pb-4">
          <div className="mx-auto flex max-w-180 flex-col gap-2">
            {actionError && (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            )}
            {activeTurn && (
              <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {approvals.length ? (
                  "等待审批"
                ) : (
                  <>
                    <Spinner aria-hidden="true" className="size-3 motion-reduce:animate-none" />
                    模型回复中
                  </>
                )}
              </p>
            )}
            <input
              ref={attachmentPicker}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
                  setActionError("请选择 PNG、JPEG、WebP 或 GIF 图片。");
                } else if (file.size > 5 * 1024 * 1024) {
                  setActionError("请选择不超过 5 MB 的图片。");
                } else {
                  setActionError(undefined);
                  setAttachment(file);
                }
              }}
            />
            {attachment && (
              <div className="flex max-w-full items-center gap-1 self-start rounded-md bg-muted px-2 text-xs">
                <span className="truncate">{attachment.name}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="移除图片"
                  disabled={sending}
                  onClick={() => setAttachment(undefined)}
                >
                  <X />
                </Button>
              </div>
            )}
            {showDictationHint && (
              <p role="status" className="text-xs text-muted-foreground">
                在输入框中按 macOS 的听写快捷键。可在「系统设置 → 键盘 → 听写」查看或启用。
              </p>
            )}
            {queuedTurns.length > 0 && (
              <ul aria-label="排队消息" className="max-h-32 overflow-y-auto">
                {queuedTurns.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
                  >
                    <span className="shrink-0">
                      {entry.status === "failed"
                        ? "发送失败"
                        : entry.status === "sending"
                          ? "发送中"
                          : "排队中"}
                    </span>
                    <span className="min-w-0 flex-1 truncate" title={entry.label}>
                      {entry.label}
                    </span>
                    {entry.status === "failed" && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => onRetryQueuedTurn(entry.id)}
                      >
                        重试
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="移出队列"
                      disabled={entry.status === "sending"}
                      onClick={() => onRemoveQueuedTurn(entry.id)}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <Composer
              value={draft}
              onChange={setDraft}
              onSend={() => void send(undefined, codingFollowUp)}
              onAlternateSend={
                activeTurn
                  ? () => void send(undefined, codingFollowUp === "queue" ? "steer" : "queue")
                  : undefined
              }
              onStop={() => void stop()}
              generating={Boolean(activeTurn)}
              allowSteer
              sendPending={sending || (!activeTurn && queuedTurns.length > 0)}
              renderSendAction={
                activeTurn
                  ? (canSend) => (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <InputGroupButton
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={!canSend}
                            aria-label="回复中发送选项"
                            title="引导对话或排队"
                          >
                            <CornerDownLeft aria-hidden="true" />
                          </InputGroupButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="top" align="end" className="w-max">
                          <DropdownMenuItem onSelect={() => void send()}>引导对话</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void send(undefined, "queue")}>
                            排队
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )
                  : undefined
              }
              disabled={loading || loadError}
              variant="coding"
              hasAttachments={Boolean(attachment)}
              leadingAction={
                <InputGroupButton
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="添加本地图片"
                  title="添加本地图片"
                  disabled={sending || loading || loadError}
                  onClick={() => attachmentPicker.current?.click()}
                >
                  <Plus />
                </InputGroupButton>
              }
              trailingAction={(focusInput) => (
                <InputGroupButton
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="语音转文字"
                  title="使用 macOS 听写"
                  aria-pressed={showDictationHint}
                  disabled={loading || loadError}
                  onClick={() => {
                    setShowDictationHint((shown) => !shown);
                    focusInput();
                  }}
                >
                  <Mic />
                </InputGroupButton>
              )}
              placeholder={activeTurn ? "补充指令" : "描述任务或提出问题"}
            />
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-1 px-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mr-auto min-w-0 max-w-full"
                    disabled={projectMenuDisabled || sending}
                    title={project}
                    aria-label={`聊天项目，${project ? projectName(project) : "无项目"}`}
                  >
                    <Folder aria-hidden="true" />
                    <span className="truncate">{project ? projectName(project) : "无项目"}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" className="w-max">
                  <DropdownMenuItem disabled={!project} onSelect={onStartProjectless}>
                    <MessageSquare aria-hidden="true" />
                    不在项目中聊天
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={onChooseProject}>
                    <FolderOpen aria-hidden="true" />
                    选择新项目
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={contextLabel}
                    title={contextLabel}
                    aria-haspopup="menu"
                    onClick={({ currentTarget }) => {
                      const { left, bottom } = currentTarget.getBoundingClientRect();
                      currentTarget.dispatchEvent(
                        new MouseEvent("contextmenu", {
                          bubbles: true,
                          cancelable: true,
                          clientX: left,
                          clientY: bottom,
                        }),
                      );
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      className="size-4 -rotate-90"
                      fill="none"
                      strokeWidth="2"
                    >
                      <circle cx="10" cy="10" r="8" className="stroke-muted-foreground/40" />
                      {contextPercent !== undefined && contextPercent > 0 && (
                        <circle
                          cx="10"
                          cy="10"
                          r="8"
                          pathLength="100"
                          strokeDasharray={`${contextPercent} 100`}
                          className="stroke-primary"
                        />
                      )}
                    </svg>
                  </Button>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-max space-y-1 px-3 py-2">
                  <p className="text-sm font-medium">{contextLabel}</p>
                  {contextPercent !== undefined && (
                    <p className="text-xs text-muted-foreground">
                      {usedTokens?.toLocaleString()} / {contextWindow?.toLocaleString()} tokens
                    </p>
                  )}
                </ContextMenuContent>
              </ContextMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={settingsDisabled || !selectedModel}
                    aria-label={`模型和思考等级，${selectedModel?.displayName ?? "模型"}${selectedEffort ? `，${effortLabel(selectedEffort)}` : ""}${selectedFast ? "，快速模式" : ""}`}
                  >
                    {selectedFast && <Zap aria-hidden="true" className="text-muted-foreground" />}
                    {selectedModel?.displayName ?? "模型"}
                    {selectedEffort && (
                      <span className="text-muted-foreground">{effortLabel(selectedEffort)}</span>
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="end" className="min-w-44">
                  <DropdownMenuRadioGroup
                    value={selectedModel?.model}
                    onValueChange={(value) => {
                      const next = models.find((entry) => entry.model === value);
                      if (next) chooseModel(next);
                    }}
                  >
                    {featuredModels.map((entry) => (
                      <DropdownMenuRadioItem
                        key={entry.id}
                        value={entry.model}
                        title={entry.description || undefined}
                      >
                        {entry.displayName}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  {fastTier && fastInfo && (
                    <DropdownMenuCheckboxItem
                      checked={selectedFast}
                      title={fastInfo.detail || undefined}
                      onCheckedChange={(checked) => chooseFast(checked === true)}
                      onSelect={(event) => event.preventDefault()}
                    >
                      <span className="flex-1">快速模式</span>
                      {fastInfo.short && (
                        <span className="text-muted-foreground">{fastInfo.short}</span>
                      )}
                    </DropdownMenuCheckboxItem>
                  )}
                  {efforts.length > 0 && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <span className="flex-1">思考强度</span>
                        {selectedEffort && (
                          <span className="text-muted-foreground">
                            {effortLabel(selectedEffort)}
                          </span>
                        )}
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        <DropdownMenuRadioGroup
                          value={selectedEffort}
                          onValueChange={(value) => {
                            const option = efforts.find((entry) => entry.reasoningEffort === value);
                            if (option) chooseEffort(option.reasoningEffort);
                          }}
                        >
                          {efforts.map(({ reasoningEffort }) => (
                            <DropdownMenuRadioItem key={reasoningEffort} value={reasoningEffort}>
                              {effortLabel(reasoningEffort)}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                  {moreModels.length > 0 && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <span className="flex-1">更多模型</span>
                        {selectedModel && moreModels.includes(selectedModel) && (
                          <span className="truncate text-muted-foreground">
                            {selectedModel.displayName}
                          </span>
                        )}
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                        <DropdownMenuRadioGroup
                          value={selectedModel?.model}
                          onValueChange={(value) => {
                            const next = models.find((entry) => entry.model === value);
                            if (next) chooseModel(next);
                          }}
                        >
                          {moreModels.map((entry) => (
                            <DropdownMenuRadioItem
                              key={entry.id}
                              value={entry.model}
                              title={entry.description || undefined}
                            >
                              {entry.displayName}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={safetyTrigger}
                    variant="ghost"
                    size="sm"
                    disabled={settingsDisabled}
                    aria-label={`安全选项，${safetyModes[activeSafetyMode].label}`}
                  >
                    {safetyModes[activeSafetyMode].label}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  side="top"
                  align="end"
                  className="w-80 min-w-0 max-w-(--radix-dropdown-menu-content-available-width) p-1.5"
                >
                  <DropdownMenuLabel className="px-2 text-muted-foreground">
                    Codex 操作如何审批？
                  </DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={activeSafetyMode}>
                    {Object.entries(safetyModes).map(([mode, option]) => (
                      <DropdownMenuRadioItem
                        key={mode}
                        value={mode}
                        disabled={!project && (mode === "automatic" || mode === "ask")}
                        className="gap-2 px-2 py-1.5 pr-8"
                        onSelect={() => {
                          if (mode === "fullAccess") {
                            if (activeSafetyMode !== "fullAccess") setConfirmFullAccess(true);
                          } else {
                            const next = mode as SavedSafetyMode;
                            if (project) saveProjectSafetyMode(project, next);
                            setSafetyMode(next);
                          }
                        }}
                      >
                        <option.icon
                          aria-hidden="true"
                          className={
                            mode === "fullAccess" ? "text-status-waiting!" : "text-muted-foreground"
                          }
                        />
                        <span className="flex min-w-0 flex-col">
                          <span
                            className={
                              mode === "fullAccess"
                                ? "font-medium text-status-waiting!"
                                : "font-medium"
                            }
                          >
                            {option.label}
                          </span>
                          <span
                            className={
                              mode === "fullAccess"
                                ? "text-balance text-xs text-status-waiting!"
                                : "text-balance text-xs text-muted-foreground"
                            }
                          >
                            {option.description}
                          </span>
                        </span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <AlertDialog open={confirmFullAccess} onOpenChange={setConfirmFullAccess}>
              <AlertDialogContent
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  safetyTrigger.current?.focus();
                }}
              >
                <AlertDialogHeader>
                  <AlertDialogTitle className="flex items-center gap-2 text-status-waiting">
                    <ShieldAlert aria-hidden="true" className="size-4" />
                    允许完全访问权限？
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {safetyModes.fullAccess.description}
                    执行操作无需审批。此设置仅适用于当前打开的会话。
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>取消</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => setSafetyMode("fullAccess")}
                  >
                    允许完全访问
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </footer>
      )}
    </section>
  );
}
