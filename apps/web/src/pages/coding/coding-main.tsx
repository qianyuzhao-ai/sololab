import type { CodexConnection, ReasoningEffort, v2 } from "@sololab/codex-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CornerDownLeft,
  FileText,
  Folder,
  FolderOpen,
  Image,
  type LucideIcon,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  UserCheck,
  X,
  Zap,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "../../components/ui/popover.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { composerPlaceholder } from "../../lib/coding/composer-placeholder.ts";
import {
  describeFastTier,
  groupModels,
  readProjectModelChoice,
  resolveModelChoice,
  STANDARD_TIER,
  saveProjectModelChoice,
  threadServiceTier,
} from "../../lib/coding/model-choice.ts";
import { attachmentRequests, composerRequests } from "../../lib/coding/panel-requests.ts";
import {
  type CodingSafetyMode,
  readProjectSafetyMode,
  type SavedSafetyMode,
  saveProjectSafetyMode,
  turnSafety,
  useDefaultCodingSafetyMode,
} from "../../lib/coding/project-safety.ts";
import { clampPercent, ONE_WEEK, quotaLevel, quotaWindow } from "../../lib/coding/quota.ts";
import { retryCodexBusy } from "../../lib/coding/retry-busy.ts";
import {
  filterSlash,
  INIT_PROMPT,
  parseSlash,
  type SlashCommand,
  slashText,
  slashUnavailable,
} from "../../lib/coding/slash-commands.ts";
import { type CodingTurn, mergeTurns, type ReplyTiming } from "../../lib/coding/thread-reducer.ts";
import type { QueuedTurn } from "../../lib/coding/turn-queue.ts";
import { useFileDrop } from "../../lib/coding/use-file-drop.ts";
import { droppedAttachments, pickAttachments as pickAttachmentPaths } from "../../lib/desktop.ts";
import { usePreferences } from "../../lib/preferences.ts";
import {
  ApprovalCard,
  GuardianDenialCard,
  type GuardianDenialEntry,
  type PendingApproval,
} from "./coding-approval.tsx";
import { CodingMcpDialog, CodingStatusDialog } from "./coding-slash-dialogs.tsx";
import { CodingSlashMenu, type SlashEntry, slashEntries } from "./coding-slash-menu.tsx";
import { CodingTimeline } from "./coding-timeline.tsx";
import { projectName } from "./project-picker.tsx";
import { AccountRateLimits, useCodexRateLimits } from "./rate-limit-badge.tsx";

const attachmentKinds = {
  folder: { icon: Folder, label: "文件夹" },
  file: { icon: FileText, label: "文件" },
  image: { icon: Image, label: "图片" },
};

type AttachmentKind = keyof typeof attachmentKinds;

// 离底部这么近（px）就算「在底部」，开始跟着新内容往下滚。
const STICK_THRESHOLD = 80;

const EMPTY_TURNS: CodingTurn[] = [];
const safetyModes = {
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
} satisfies Record<CodingSafetyMode, { icon: LucideIcon; label: string; description: string }>;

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
  client: CodexConnection;
  project?: string;
  projectMenuDisabled: boolean;
  /** 左栏的项目，在输入框的项目菜单里直接选。 */
  projects?: string[];
  /** 换项目：传 null 表示不在项目里聊。不会马上建会话，只是换成这个项目的新聊天。 */
  onSelectProject: (project: string | null) => void;
  onChooseProject: () => void;
  /** 从某一轮分支到新聊天：新会话带着到这一轮为止的历史。 */
  onBranch?: (turnId: string) => Promise<void>;
  /** 新聊天还没有会话：发第一条消息时调用它建会话，再把消息发进去。 */
  onCreateThread?: () => Promise<v2.Thread | undefined>;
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
  /** / 命令里要动会话列表、右栏的几个：新会话、分叉、归档、打开工作区改动。 */
  onSlashAction: (action: "new" | "fork" | "archive" | "diff") => Promise<void>;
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
  projects = [],
  onSelectProject,
  onChooseProject,
  onCreateThread,
  onBranch,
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
  onSlashAction,
}: CodingMainProps) {
  const { codingFollowUp } = usePreferences();
  const sectionRef = useRef<HTMLElement>(null);
  const hasComposer = Boolean(thread || onCreateThread);
  const footerRef = useRef<HTMLElement>(null);
  // 输入框的高度随内容变（附件、提示、换行），量出来给滚动区留位置。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 输入框出现、消失时要重新挂 ResizeObserver。
  useEffect(() => {
    const footer = footerRef.current;
    const section = sectionRef.current;
    if (!footer || !section) {
      section?.style.setProperty("--composer-height", "0px");
      return;
    }
    const update = () => section.style.setProperty("--composer-height", `${footer.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(footer);
    return () => observer.disconnect();
  }, [hasComposer]);
  const [draft, setDraft] = useState("");
  /** 别的面板往输入框里填了字以后加一，让输入框拿到焦点。 */
  const [composerFocus, setComposerFocus] = useState(0);
  const [attachments, setAttachments] = useState<
    { path: string; name: string; kind: AttachmentKind }[]
  >([]);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [showDictationHint, setShowDictationHint] = useState(false);
  const [model, setModel] = useState<string>();
  const [effort, setEffort] = useState<ReasoningEffort>();
  const [fast, setFast] = useState<boolean>();
  const [safetyMode, setSafetyMode] = useState<CodingSafetyMode>();
  const defaultSafetyMode = useDefaultCodingSafetyMode();
  const projectSafetyMode = useMemo(
    () => readProjectSafetyMode(project, defaultSafetyMode),
    [project, defaultSafetyMode],
  );
  const activeSafetyMode = safetyMode ?? projectSafetyMode;
  const [confirmFullAccess, setConfirmFullAccess] = useState(false);
  const safetyTrigger = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  // / 命令面板：Esc 关掉后，直到输入框内容变了才再打开。
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashSelected, setSlashSelected] = useState<string>();
  const [selectedSkills, setSelectedSkills] = useState<v2.SkillMetadata[]>([]);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [safetyMenuOpen, setSafetyMenuOpen] = useState(false);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [confirmUsageReset, setConfirmUsageReset] = useState(false);
  const sendLock = useRef(false);
  const stopLock = useRef(false);
  const queryClient = useQueryClient();
  const { scrollToEnd } = useMessageScroller();
  const liveKey = ["codex", "thread-live", thread?.id];
  const live = useQuery({ queryKey: liveKey, queryFn: () => EMPTY_TURNS, enabled: false });
  // 圆环显示订阅额度：按本周用量画，80% 起橙色、90% 起红色。额度变化时账号面板会刷新同前缀的查询。
  const rateLimits = useCodexRateLimits(client, "composer");
  const weekQuota = quotaWindow(rateLimits.data?.rateLimits, ONE_WEEK);
  const weekUsed = weekQuota ? clampPercent(weekQuota.usedPercent) : undefined;
  const quotaStroke = {
    normal: "stroke-foreground",
    warning: "stroke-amber-500",
    danger: "stroke-destructive",
  }[quotaLevel(weekQuota?.usedPercent)];
  const quotaLabel = weekUsed === undefined ? "订阅额度暂无数据" : `本周订阅额度已用 ${weekUsed}%`;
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

  // ---- 跟着最新内容往下滚 ----
  // 滚动组件自带的「跟随底部」在上面的内容变短（比如步骤收进「N 项」）时会误以为你往上滚了，然后就不跟了。
  // 这里自己记一个开关：在底部附近就跟着走；用滚轮、触控板、方向键往上翻就松开；翻回底部又接上。
  const viewportRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const releaseStick = (event: { deltaY?: number; key?: string }) => {
    if (
      (event.deltaY !== undefined && event.deltaY < 0) ||
      (event.key !== undefined && ["ArrowUp", "PageUp", "Home"].includes(event.key))
    )
      stickToBottom.current = false;
  };
  const updateStick = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const gap = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (gap <= STICK_THRESHOLD) stickToBottom.current = true;
  };
  // 每次会话数据更新（流式输出的每一段）后，还贴着底部就滚到最新。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在会话内容变化时跟随。
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !stickToBottom.current) return;
    viewport.scrollTop = viewport.scrollHeight;
    // Markdown、代码高亮可能下一帧才撑开高度，再补一次。
    const frame = requestAnimationFrame(() => {
      if (stickToBottom.current) viewport.scrollTop = viewport.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [turns]);
  const activeTurn = turns.filter((turn) => turn.status === "inProgress").at(-1);
  const loading = Boolean(thread && !isNew) && history.isPending;
  const loadError = history.isError && !history.data && Boolean(thread && !isNew);
  const settingsDisabled = sending || Boolean(activeTurn) || loading || loadError;

  // ---- / 命令 ----
  // 新聊天还没建会话，也要能用 / 和 Skill；要会话的命令在面板里标成不可用。
  const slashOpen =
    slashText(draft) !== undefined && !slashDismissed && Boolean(thread || onCreateThread);
  const skillsQuery = useQuery({
    queryKey: ["codex", "skills", project ?? null],
    queryFn: async () => {
      const response = await client.request<v2.SkillsListResponse>("skills/list", {
        cwds: project ? [project] : [],
      });
      const seen = new Set<string>();
      return response.data
        .flatMap((entry) => entry.skills)
        .filter((skill) => !seen.has(skill.path) && seen.add(skill.path));
    },
    enabled: slashOpen,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const slashFiltered = filterSlash(draft, skillsQuery.data ?? []);
  const slashList = slashOpen
    ? slashEntries(slashFiltered.commands, slashFiltered.skills, (command) =>
        slashUnavailable(command, {
          running: Boolean(activeTurn),
          hasProject: Boolean(project),
          hasThread: Boolean(thread),
        }),
      )
    : [];
  const slashUsable = slashList.filter((entry) => entry.kind === "skill" || !entry.unavailable);
  const slashCurrent =
    slashList.find((entry) => entry.key === slashSelected) ?? slashUsable[0] ?? slashList[0];
  const { data: tokenUsage } = useQuery<v2.ThreadTokenUsage>({
    queryKey: ["codex", "thread-token-usage", thread?.id],
    enabled: false,
  });

  function changeDraft(value: string) {
    if (!slashOpen) setSlashSelected(undefined);
    setDraft(value);
    setSlashDismissed(false);
    setNotice(undefined);
  }

  function moveSlash(step: number) {
    if (!slashUsable.length) return;
    const index = slashCurrent ? slashUsable.indexOf(slashCurrent) : -1;
    const next = slashUsable[(index + step + slashUsable.length) % slashUsable.length];
    if (next) setSlashSelected(next.key);
  }

  function slashKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!slashOpen) return false;
    if (event.key === "ArrowDown") moveSlash(1);
    else if (event.key === "ArrowUp") moveSlash(-1);
    else if (event.key === "Escape") setSlashDismissed(true);
    else if (event.key === "Tab" && slashCurrent) {
      if (slashCurrent.kind === "skill") pickSlash(slashCurrent);
      else {
        const { command } = slashCurrent;
        changeDraft(`/${command.name}${command.argument ? " " : ""}`);
      }
    } else if (event.key === "Enter" && !event.shiftKey && slashCurrent) pickSlash(slashCurrent);
    else return false;
    return true;
  }

  function pickSlash(entry: SlashEntry) {
    if (entry.kind === "skill") {
      setSelectedSkills((skills) =>
        skills.some((skill) => skill.path === entry.skill.path) ? skills : [...skills, entry.skill],
      );
      changeDraft("");
      return;
    }
    const { command } = entry;
    if (entry.unavailable) {
      setNotice(`/${command.name}：${entry.unavailable}`);
      return;
    }
    const parsed = parseSlash(draft);
    const argument = parsed?.command.id === command.id ? parsed.argument : "";
    if (command.argument?.required && !argument) {
      changeDraft(`/${command.name} `);
      return;
    }
    void runSlash(command, argument);
  }

  async function runSlash(command: SlashCommand, argument: string) {
    // 要会话的命令在新聊天里已经标成不可用，走不到这里；保险起见再拦一次。
    if (command.needsThread && !thread) return;
    setActionError(undefined);
    setNotice(undefined);
    changeDraft("");
    const threadId = thread?.id ?? "";
    const review = async (target: v2.ReviewTarget) => {
      const { turn } = await client.request<v2.ReviewStartResponse>("review/start", {
        threadId,
        target,
      });
      queryClient.setQueryData<CodingTurn[]>(liveKey, (previous = []) =>
        previous.some((entry) => entry.id === turn.id) ? previous : [...previous, turn],
      );
    };
    try {
      switch (command.id) {
        case "review":
          await review({ type: "uncommittedChanges" });
          break;
        case "review-branch":
          await review({ type: "baseBranch", branch: argument });
          break;
        case "review-commit":
          await review({ type: "commit", sha: argument, title: null });
          break;
        case "compact":
          await client.request("thread/compact/start", { threadId });
          setNotice("正在压缩上下文，完成后对话里会多一条「压缩上下文」的记录。");
          break;
        case "new":
        case "fork":
        case "archive":
        case "diff":
          await onSlashAction(command.id);
          break;
        case "rename":
          await client.request("thread/name/set", { threadId, name: argument });
          setNotice(`会话已改名为「${argument}」。`);
          break;
        case "goal":
          if (!argument) {
            const { goal } = await client.request<v2.ThreadGoalGetResponse>("thread/goal/get", {
              threadId,
            });
            setNotice(goal ? `当前目标：${goal.objective}` : "这个会话还没有设定目标。");
          } else if (argument === "clear") {
            await client.request("thread/goal/clear", { threadId, origin: "user" });
            setNotice("目标已清除。");
          } else {
            await client.request("thread/goal/set", {
              threadId,
              origin: "user",
              objective: argument,
              status: "active",
            });
            setNotice(`目标已设定：${argument}`);
          }
          break;
        case "usage":
          setQuotaOpen(true);
          break;
        case "usage-reset":
          setConfirmUsageReset(true);
          break;
        case "status":
          setStatusOpen(true);
          break;
        case "model":
          setModelMenuOpen(true);
          break;
        case "permissions":
          setSafetyMenuOpen(true);
          break;
        case "mcp":
          setMcpOpen(true);
          break;
        case "init":
          await send([{ type: "text", text: INIT_PROMPT, text_elements: [] }]);
          break;
      }
    } catch (error) {
      setActionError(`/${command.name} 没能完成：${(error as Error).message}`);
    }
  }

  async function resetUsage() {
    try {
      const { outcome } = await client.request<v2.ConsumeAccountRateLimitResetCreditResponse>(
        "account/rateLimitResetCredit/consume",
        { idempotencyKey: crypto.randomUUID() },
      );
      setNotice(
        {
          reset: "额度已重置。",
          nothingToReset: "现在没有需要重置的额度，没有用掉重置次数。",
          noCredit: "没有可用的重置次数了。",
          alreadyRedeemed: "这次重置已经用过了。",
        }[outcome],
      );
      await queryClient.invalidateQueries({ queryKey: ["codex", "rate-limits"] });
    } catch (error) {
      setActionError(`没能重置额度：${(error as Error).message}`);
    }
  }

  // 浏览器里点「发给 Codex」：把报错接在草稿后面，光标放进输入框，由人看过再发。只收当前项目的。
  useEffect(
    () =>
      composerRequests.subscribe((request) => {
        if (!request.text) return false;
        if (request.project !== undefined && request.project !== project) return false;
        setDraft((current) =>
          current.trim() ? `${current.trimEnd()}\n\n${request.text}` : request.text,
        );
        setComposerFocus((value) => value + 1);
        return true;
      }),
    [project],
  );

  // 文件树右键「作为上下文附加」：只收当前项目的。
  useEffect(
    () =>
      attachmentRequests.subscribe((request) => {
        if (!project || request.project !== project) return false;
        setAttachments((current) =>
          current.some(({ path }) => path === request.path)
            ? current
            : [
                ...current,
                {
                  path: request.path,
                  kind: request.kind,
                  name: request.path.split("/").pop() || request.path,
                },
              ],
        );
        return true;
      }),
    [project],
  );

  function addAttachments(paths: [string, AttachmentKind][]) {
    setAttachments((current) => {
      const existing = new Set(current.map(({ path }) => path));
      return [
        ...current,
        ...paths
          .filter(([path]) => {
            if (existing.has(path)) return false;
            existing.add(path);
            return true;
          })
          .map(([path, kind]) => ({ path, kind, name: path.split("/").pop() || path })),
      ];
    });
    setActionError(undefined);
  }

  async function dropAttachments(files: File[]) {
    try {
      addAttachments(await droppedAttachments(files));
      setComposerFocus((value) => value + 1);
    } catch (error) {
      setActionError(`无法添加拖入的附件：${(error as Error).message}`);
    }
  }

  const { draggingFiles, dropHandlers } = useFileDrop(
    (files) => void dropAttachments(files),
    hasComposer &&
      !loading &&
      !loadError &&
      !sending &&
      (Boolean(activeTurn) || !queuedTurns.length),
  );

  async function pickAttachments() {
    setAttachmentMenuOpen(false);
    try {
      addAttachments(await pickAttachmentPaths());
    } catch {
      setActionError("无法打开文件和文件夹选择器，请重试。");
    }
  }

  async function send(editedInput?: v2.UserInput[], mode: "steer" | "queue" = "steer") {
    const text = draft.trim();
    if (
      (!editedInput && !text && !attachments.length && !selectedSkills.length) ||
      (!thread && !onCreateThread) ||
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
      // 新聊天：第一条消息发出时才建会话。
      const target = thread ?? (await onCreateThread?.());
      if (!target) return false;
      const targetLiveKey = ["codex", "thread-live", target.id];
      const input: v2.UserInput[] =
        editedInput ?? (text ? [{ type: "text", text, text_elements: [] }] : []);
      if (!editedInput) {
        const references = attachments.filter(({ kind }) => kind !== "image");
        if (references.length) {
          input.push({
            type: "text",
            text: `本地文件和文件夹：
${references.map(({ path }) => JSON.stringify(path)).join("\n")}`,
            text_elements: [],
          });
        }
        for (const { path, kind } of attachments) {
          if (kind === "image") input.push({ type: "localImage", path });
        }
        for (const skill of selectedSkills)
          input.push({ type: "skill", name: skill.name, path: skill.path });
      }
      const params: v2.TurnStartParams = {
        threadId: target.id,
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
          label:
            text ||
            attachments[0]?.name ||
            selectedSkills.map((skill) => skill.name).join("、") ||
            "附件",
          params: { ...params, clientUserMessageId: id },
        });
      } else if (activeTurn) {
        const current = mergeTurns(
          history.data ?? EMPTY_TURNS,
          queryClient.getQueryData<CodingTurn[]>(targetLiveKey) ?? EMPTY_TURNS,
        )
          .filter((turn) => turn.status === "inProgress")
          .at(-1);
        if (!current || current.id !== activeTurn.id) {
          setActionError("上一轮已结束，补充内容已保留，可直接发送。");
          return false;
        }
        await retryCodexBusy(() =>
          client.request("turn/steer", {
            threadId: target.id,
            expectedTurnId: current.id,
            input,
          }),
        );
      } else {
        const { turn } = await retryCodexBusy(() =>
          client.request<v2.TurnStartResponse>("turn/start", params),
        );
        queryClient.setQueryData<CodingTurn[]>(targetLiveKey, (previous = []) =>
          previous.some((entry) => entry.id === turn.id) ? previous : [...previous, turn],
        );
      }
      if (!editedInput) {
        setDraft((value) => (value === draft ? "" : value));
        setAttachments((current) => current.filter((item) => !attachments.includes(item)));
        setSelectedSkills([]);
      }
      stickToBottom.current = true;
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
    <section
      ref={sectionRef}
      aria-label="当前会话"
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background"
      {...dropHandlers}
    >
      {draggingFiles && (
        <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-ring bg-background/90 text-sm text-foreground">
          松开以添加图片、文件或文件夹
        </div>
      )}
      {error && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <MessageScroller className="size-auto flex-1">
        <MessageScrollerViewport
          ref={viewportRef}
          aria-label="Coding 对话"
          onWheel={releaseStick}
          onKeyDown={releaseStick}
          onScroll={updateStick}
        >
          {/* 输入框浮在滚动区底部，这里垫出它的高度，最后一条消息才能滚到输入框上面。 */}
          <MessageScrollerContent className="mx-auto max-w-190 px-5 pt-6 pb-[calc(var(--composer-height,0px)+var(--spacing)*6)]">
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
                    client={client}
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
                    onBranch={
                      thread && onBranch && turn.status !== "inProgress"
                        ? () => void onBranch(turn.id)
                        : undefined
                    }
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
                  {thread || onCreateThread ? (
                    <Terminal className="size-5" />
                  ) : (
                    <MessageSquare className="size-5" />
                  )}
                </span>
                <h3 className="text-lg font-semibold">
                  {thread
                    ? "从第一条消息开始"
                    : onCreateThread
                      ? "新聊天"
                      : project
                        ? "打开一个会话"
                        : "打开一个项目"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {thread
                    ? "对话和执行记录会显示在这里。"
                    : onCreateThread
                      ? project
                        ? `在 ${projectName(project)} 里开始。发出第一条消息后才会建会话。`
                        : "可以在下面选一个项目，也可以不选。发出第一条消息后才会建会话。"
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
        <MessageScrollerButton
          aria-label="回到最新消息"
          className="data-[direction=end]:bottom-[calc(var(--composer-height,0px)+var(--spacing)*4)]"
        />
      </MessageScroller>

      {(thread || onCreateThread) && (
        // 浮在滚动区上面，滚动条能一直通到窗口底。只盖住消息那一列，不挡右边的滚动条。
        <footer
          ref={footerRef}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center"
        >
          <div className="pointer-events-auto w-full max-w-190 bg-background px-5 pb-4">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-6 mx-auto h-6 max-w-190 bg-linear-to-t from-background to-transparent"
            />
            <div className="mx-auto flex max-w-180 flex-col gap-2">
              {actionError && (
                <p role="alert" className="text-sm text-destructive">
                  {actionError}
                </p>
              )}
              {notice && (
                <p role="status" className="text-sm text-muted-foreground">
                  {notice}
                </p>
              )}
              {activeTurn && (
                <p
                  role="status"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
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
              {attachments.length > 0 && (
                <ul aria-label="附件" className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
                  {attachments.map((attachment) => {
                    const { icon: Icon, label } = attachmentKinds[attachment.kind];
                    return (
                      <li
                        key={attachment.path}
                        title={`${label} · ${attachment.path}`}
                        className="flex max-w-full items-center gap-1 rounded-md bg-muted px-2 text-xs"
                      >
                        <Icon
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        <span className="sr-only">{label}：</span>
                        <span className="truncate">{attachment.name}</span>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`移除 ${attachment.name}`}
                          disabled={sending}
                          onClick={() =>
                            setAttachments((current) =>
                              current.filter((item) => item !== attachment),
                            )
                          }
                        >
                          <X />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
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
              {selectedSkills.length > 0 && (
                <ul aria-label="已选 Skill" className="flex flex-wrap gap-1">
                  {selectedSkills.map((skill) => (
                    // 跟附件（灰底）分开：Skill 用描边 + 跟对话里一样的 Sparkles 图标。
                    <li
                      key={skill.path}
                      className="flex max-w-full items-center gap-1 rounded-md border border-border bg-background px-2 text-xs"
                      title={`Skill · ${skill.description}`}
                    >
                      <Sparkles
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span className="sr-only">Skill：</span>
                      <span className="truncate font-medium">{skill.name}</span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`移除 Skill ${skill.name}`}
                        disabled={sending}
                        onClick={() =>
                          setSelectedSkills((skills) => skills.filter((item) => item !== skill))
                        }
                      >
                        <X />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <Popover open={attachmentMenuOpen} onOpenChange={setAttachmentMenuOpen}>
                <PopoverAnchor className="relative w-full">
                  {slashOpen && (
                    <div className="absolute inset-x-0 bottom-full z-20 mb-2">
                      <CodingSlashMenu
                        entries={slashList}
                        selected={slashCurrent?.key}
                        onSelect={setSlashSelected}
                        onPick={pickSlash}
                        skillsLoading={skillsQuery.isPending}
                      />
                    </div>
                  )}
                  <Composer
                    onKeyDownBefore={slashKeyDown}
                    value={draft}
                    focusKey={composerFocus}
                    onChange={changeDraft}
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
                                <DropdownMenuItem onSelect={() => void send()}>
                                  引导对话
                                </DropdownMenuItem>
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
                    hasAttachments={attachments.length > 0 || selectedSkills.length > 0}
                    leadingAction={
                      <PopoverTrigger asChild>
                        <InputGroupButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="添加附件"
                          title="添加附件"
                          disabled={sending || loading || loadError}
                        >
                          <Plus />
                        </InputGroupButton>
                      </PopoverTrigger>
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
                    placeholder={composerPlaceholder({
                      running: Boolean(activeTurn),
                      hasConversation: turns.length > 0 || Boolean(thread && !isNew),
                      followUp: codingFollowUp,
                    })}
                  />
                </PopoverAnchor>
                <PopoverContent
                  side="top"
                  align="start"
                  sideOffset={8}
                  aria-label="添加附件"
                  className="w-(--radix-popover-trigger-width) gap-0 border border-border p-1 ring-0"
                >
                  <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">添加</div>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto w-full justify-start gap-2 rounded-sm px-2 py-1.5"
                    onClick={() => void pickAttachments()}
                  >
                    <Paperclip aria-hidden="true" />
                    文件和文件夹
                  </Button>
                </PopoverContent>
              </Popover>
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
                    <DropdownMenuItem disabled={!project} onSelect={() => onSelectProject(null)}>
                      <MessageSquare aria-hidden="true" />
                      不在项目中聊天
                    </DropdownMenuItem>
                    {projects.length > 0 && <DropdownMenuSeparator />}
                    {projects.slice(0, 8).map((path) => (
                      <DropdownMenuItem
                        key={path}
                        disabled={path === project}
                        title={path}
                        onSelect={() => onSelectProject(path)}
                      >
                        <Folder aria-hidden="true" />
                        {projectName(path)}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={onChooseProject}>
                      <FolderOpen aria-hidden="true" />
                      选择新项目
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu open={modelMenuOpen} onOpenChange={setModelMenuOpen}>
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
                              const option = efforts.find(
                                (entry) => entry.reasoningEffort === value,
                              );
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
                <DropdownMenu modal={false} open={safetyMenuOpen} onOpenChange={setSafetyMenuOpen}>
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
                              mode === "fullAccess"
                                ? "text-amber-600! dark:text-amber-400!"
                                : "text-muted-foreground"
                            }
                          />
                          <span className="flex min-w-0 flex-col">
                            <span
                              className={
                                mode === "fullAccess"
                                  ? "font-medium text-amber-600! dark:text-amber-400!"
                                  : "font-medium"
                              }
                            >
                              {option.label}
                            </span>
                            <span
                              className={
                                mode === "fullAccess"
                                  ? "text-balance text-xs text-amber-600! dark:text-amber-400!"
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
                <Popover open={quotaOpen} onOpenChange={setQuotaOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={quotaLabel}
                      title={quotaLabel}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 20 20"
                        className="size-4 -rotate-90"
                        fill="none"
                        strokeWidth="2"
                      >
                        <circle cx="10" cy="10" r="8" className="stroke-muted-foreground/40" />
                        {weekUsed !== undefined && weekUsed > 0 && (
                          <circle
                            cx="10"
                            cy="10"
                            r="8"
                            pathLength="100"
                            strokeDasharray={`${weekUsed} 100`}
                            className={quotaStroke}
                          />
                        )}
                      </svg>
                    </Button>
                  </PopoverTrigger>
                  {/* 跟账号面板里的额度一样，只是不显示「已通过 xx 登录」 */}
                  <PopoverContent
                    side="top"
                    align="end"
                    aria-label="订阅额度"
                    className="w-60 items-start gap-0 px-3 py-0 [&>*:first-child]:border-t-0"
                  >
                    <AccountRateLimits client={client} cacheKey="composer" />
                  </PopoverContent>
                </Popover>
              </div>
              <AlertDialog open={confirmFullAccess} onOpenChange={setConfirmFullAccess}>
                <AlertDialogContent
                  onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    safetyTrigger.current?.focus();
                  }}
                >
                  <AlertDialogHeader>
                    <AlertDialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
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
              <AlertDialog open={confirmUsageReset} onOpenChange={setConfirmUsageReset}>
                <AlertDialogContent size="sm">
                  <AlertDialogHeader>
                    <AlertDialogTitle>用掉一次额度重置？</AlertDialogTitle>
                    <AlertDialogDescription>
                      会消耗一次「可用额度重置次数」，把当前的额度用量清零。用掉之后不能撤回。
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>取消</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void resetUsage()}>
                      重置额度
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
              <CodingStatusDialog
                open={statusOpen}
                onOpenChange={setStatusOpen}
                rows={[
                  ["项目", project ?? "无项目"],
                  ["模型", selectedModel?.displayName ?? "—"],
                  ["思考强度", selectedEffort ? effortLabel(selectedEffort) : "—"],
                  ["速度", fastTier ? (selectedFast ? "快速" : "标准") : "标准"],
                  ["审批模式", safetyModes[activeSafetyMode].label],
                  [
                    "上下文",
                    tokenUsage?.modelContextWindow
                      ? `${tokenUsage.last.totalTokens.toLocaleString()} / ${tokenUsage.modelContextWindow.toLocaleString()} tokens`
                      : "暂无数据",
                  ],
                  ["本周额度", weekUsed === undefined ? "暂无数据" : `已用 ${weekUsed}%`],
                ]}
              />
              <CodingMcpDialog
                client={client}
                threadId={thread?.id}
                open={mcpOpen}
                onOpenChange={setMcpOpen}
              />
            </div>
          </div>
        </footer>
      )}
    </section>
  );
}
