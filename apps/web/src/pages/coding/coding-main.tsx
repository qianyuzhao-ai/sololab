import type {
  AgentApi,
  AgentCapabilities,
  AgentMcpStatus,
  AgentPresetId,
  AgentPromptInput,
  AttachmentKind,
  AvailableCommand,
  ContextBudgetSnapshot,
  PageSearchHit,
  PendingPermission,
  RequestPermissionOutcome,
  SessionConfigOption,
  SessionModeState,
  SkillEntry,
} from "@sololab/desktop/api";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  Folder,
  FolderOpen,
  Loader2,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  Settings,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Composer } from "../../components/composer.tsx";
import type { ComposerKeyEvent } from "../../components/composer-token-input.tsx";
import { AgentIcon, ModelIcon } from "../../components/provider-icon.tsx";
import { SoloLabMascot } from "../../components/sololab-mascot.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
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
import {
  collapseModelMenuEntries,
  findCurrentSelectOption,
  flattenSelectOptions,
  formatModeOption,
  formatThoughtLevelLabel,
  groupSelectOptions,
  partitionConfigOptions,
  saveProjectConfigChoice,
  sortThoughtLevelOptions,
} from "../../lib/coding/agent-config-options.ts";
import {
  filterMentionEntries,
  findActiveMentionQuery,
  type MentionMenuEntry,
  mentionEntryToModel,
} from "../../lib/coding/agent-mentions.ts";
import type { QueuedPrompt, QueuedPromptPatch } from "../../lib/coding/agent-queue.ts";
import {
  AGENT_INIT_PROMPT,
  filterAgentSlashQuery,
  findActiveSlashQuery,
  type LocalSlashCommand,
  localSlashUnavailable,
} from "../../lib/coding/agent-slash.ts";
import {
  type ComposerDraftEntry,
  clearComposerDraft,
  readComposerDraft,
  writeComposerDraft,
} from "../../lib/coding/composer-drafts.ts";
import { composerPlaceholder } from "../../lib/coding/composer-placeholder.ts";
import {
  type CodingSlashToken,
  type ComposerInlineToken,
  insertComposerToken,
  remapComposerTokensForTextEdit,
  resolveComposerSubmit,
  sanitizeComposerTokens,
} from "../../lib/coding/composer-tokens.ts";
import {
  buildContextWindowBreakdown,
  buildSystemBaselineKey,
  getCachedSystemBaseline,
  setCachedSystemBaseline,
} from "../../lib/coding/context-usage.ts";
import { branchDisplayLabel } from "../../lib/coding/git-branch.ts";
import { resolveLocalMcps } from "../../lib/coding/local-mcps.ts";
import {
  attachmentRequests,
  composerRequests,
  mentionRequests,
} from "../../lib/coding/panel-requests.ts";
import { projectDisplayName as projectName } from "../../lib/coding/project-grouping.ts";
import type { AgentSessionState } from "../../lib/coding/session-reducer.ts";
import { isAgentAuthRequiredError } from "../../lib/coding/use-agent.tsx";
import { useFileDrop } from "../../lib/coding/use-file-drop.ts";
import {
  droppedAttachments,
  gitListBranches,
  pasteClipboardImages,
  pastedAttachments,
  pickAttachments as pickAttachmentPaths,
} from "../../lib/desktop.ts";
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { codingContentWidthClass, usePreferences } from "../../lib/preferences.ts";
import { useVoiceInput } from "../../lib/voice/use-voice-input.ts";
import { collectNoteLinkTargets, type NoteLinkTarget } from "../notes/note-link.tsx";
import { ApprovalCard } from "./coding-approval.tsx";
import { CodingAttachmentCard } from "./coding-attachment-card.tsx";
import { CodingBranchPicker } from "./coding-branch-picker.tsx";
import { CodingContextPopoverCard } from "./coding-context-popover.tsx";
import { CodingMentionMenu } from "./coding-mention-menu.tsx";
import {
  buildQueuedPromptPatchFromDraft,
  CodingQueuedPrompts,
  extractQueuedPromptDraft,
  extractQueuedPromptFallbackBlocks,
} from "./coding-queued-prompts.tsx";
import { CodingStatusDialog } from "./coding-slash-dialogs.tsx";
import { CodingSlashMenu, type SlashEntry, slashEntries } from "./coding-slash-menu.tsx";
import { CodingTimeline, UserAttachment } from "./coding-timeline.tsx";
import { CodingTurnNav, extractTurnNavItems } from "./coding-turn-nav.tsx";

// 离底部这么近（px）就算「在底部」，开始跟着新内容往下滚。
const STICK_THRESHOLD = 80;

function clampPercent(value: number) {
  return Math.round(Math.min(100, Math.max(0, value)));
}

function usageStroke(percent: number | undefined): string {
  if (percent === undefined) return "stroke-foreground";
  if (percent >= 90) return "stroke-destructive";
  if (percent >= 80) return "stroke-amber-500";
  return "stroke-foreground";
}

type CodingMainProps = {
  api: AgentApi;
  agentName: string;
  agentOptions?: Array<{ id: AgentPresetId; name: string }>;
  selectedAgentId?: AgentPresetId;
  onSelectAgent?: (presetId: AgentPresetId) => void;
  onManageAgents?: () => void;
  capabilities?: AgentCapabilities | null;
  localMcps?: readonly AgentMcpStatus[];
  localSkills?: readonly SkillEntry[];
  project?: string;
  projectMenuDisabled: boolean;
  projects?: string[];
  onSelectProject: (project: string | null) => void;
  onChooseProject: () => void;
  sessionId?: string;
  sessionPresetId?: AgentPresetId;
  sessionState?: AgentSessionState;
  /** 仅包含当前会话关联的子智能体会话状态，用于实时展示子步骤。 */
  childSessions?: Readonly<Record<string, AgentSessionState>>;
  /** 停止支持取消的 ACP 原生子智能体会话。 */
  onCancelSubagent?: (subagentSessionId: string) => Promise<void> | void;
  draftConfigOptions?: SessionConfigOption[];
  draftModes?: SessionModeState;
  draftAvailableCommands?: AvailableCommand[];
  onDraftConfigChange?: (configId: string, value: string | boolean) => void;
  loading?: boolean;
  syncing?: boolean;
  restoring?: boolean;
  loadError?: string;
  onRetryLoad?: () => void;
  onDeleteSession?: () => void;
  draftKey?: string;
  error?: string;
  approvals: PendingPermission[];
  onRespondPermission: (requestId: string, outcome: RequestPermissionOutcome) => Promise<void>;
  queuedPrompts: QueuedPrompt[];
  onQueuePrompt: (entry: Omit<QueuedPrompt, "status" | "priority">) => void;
  onSteerPrompt: (entry: Omit<QueuedPrompt, "status" | "priority">) => Promise<void>;
  onStartEditQueuedPrompt: (id: string) => boolean;
  onUpdateQueuedPrompt: (id: string, patch: QueuedPromptPatch) => boolean;
  onCancelEditQueuedPrompt: (id: string) => void;
  onSteerQueuedPrompt: (id: string, patch?: QueuedPromptPatch) => Promise<void>;
  onRemoveQueuedPrompt: (id: string) => void;
  onRetryQueuedPrompt: (id: string) => void;
  onSendPrompt: (blocks: AgentPromptInput[]) => Promise<boolean>;
  onConfigOptionsUpdated: (sessionId: string, configOptions: SessionConfigOption[]) => void;
  onModeUpdated: (sessionId: string, modeId: string) => void;
  onAuthRequired: (message: string) => void;
  onSlashAction: (action: "new" | "diff") => Promise<void>;
  canCreateDraft: boolean;
  /** 多分屏时只有当前焦点窗格会接收右侧面板推送过来的文本、引用与附件。 */
  isFocused?: boolean;
  onOpenGitCommit?: () => void;
  onOpenWorktreeProject?: (path: string) => void;
  /** 从上下文占用弹层跳转至项目上下文预算管理页。 */
  onOpenContextBudget?: () => void;
};

export function CodingMain(props: CodingMainProps) {
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end" scrollEdgeThreshold={80}>
      <CodingMainContent {...props} />
    </MessageScrollerProvider>
  );
}

function CodingMainContent({
  api,
  agentName,
  agentOptions,
  selectedAgentId,
  onSelectAgent,
  onManageAgents,
  capabilities,
  localMcps,
  localSkills = [],
  project,
  projectMenuDisabled,
  projects = [],
  onSelectProject,
  onChooseProject,
  sessionId,
  sessionPresetId,
  sessionState,
  childSessions,
  onCancelSubagent,
  draftConfigOptions,
  draftModes,
  draftAvailableCommands,
  onDraftConfigChange,
  loading,
  syncing,
  restoring,
  loadError,
  onRetryLoad,
  onDeleteSession,
  draftKey,
  error,
  approvals,
  onRespondPermission,
  queuedPrompts,
  onQueuePrompt,
  onSteerPrompt,
  onStartEditQueuedPrompt,
  onUpdateQueuedPrompt,
  onCancelEditQueuedPrompt,
  onSteerQueuedPrompt,
  onRemoveQueuedPrompt,
  onRetryQueuedPrompt,
  onSendPrompt,
  onConfigOptionsUpdated,
  onModeUpdated,
  onAuthRequired,
  onSlashAction,
  canCreateDraft,
  isFocused = true,
  onOpenGitCommit,
  onOpenWorktreeProject,
  onOpenContextBudget,
}: CodingMainProps) {
  const { t, locale } = useT();
  const intlLocale = locale === "en" ? "en-US" : "zh-CN";
  const sectionRef = useRef<HTMLElement>(null);
  const preferences = usePreferences();
  const contentWidthClass = codingContentWidthClass(preferences.codingContentWidth);
  const hasComposer = Boolean(sessionId || canCreateDraft);
  const footerRef = useRef<HTMLElement>(null);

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

  const [draft, setDraft] = useState(() => readComposerDraft(draftKey).text);
  const [cursorPos, setCursorPos] = useState(() => draft.length);
  const [composerFocus, setComposerFocus] = useState(0);
  const [composerCursorOffset, setComposerCursorOffset] = useState<number>();
  const [attachments, setAttachments] = useState<
    { path: string; name: string; kind: AttachmentKind }[]
  >(() => readComposerDraft(draftKey).attachments);
  const [tokens, setTokens] = useState<ComposerInlineToken[]>(() => {
    const entry = readComposerDraft(draftKey);
    return entry.tokens ? sanitizeComposerTokens(entry.text, entry.tokens) : [];
  });
  const [editingQueuedId, setEditingQueuedId] = useState<string | null>(null);
  const editingQueuedIdRef = useRef<string | null>(null);
  editingQueuedIdRef.current = editingQueuedId;
  const editingQueuedSawStatusRef = useRef(false);
  const savedDraftBeforeEditRef = useRef<ComposerDraftEntry | null>(null);
  const onCancelEditQueuedPromptRef = useRef(onCancelEditQueuedPrompt);
  onCancelEditQueuedPromptRef.current = onCancelEditQueuedPrompt;

  const editingQueuedEntry = useMemo(
    () => (editingQueuedId ? queuedPrompts.find((item) => item.id === editingQueuedId) : undefined),
    [editingQueuedId, queuedPrompts],
  );
  const editingQueuedFallbackBlocks = useMemo(
    () => (editingQueuedEntry ? extractQueuedPromptFallbackBlocks(editingQueuedEntry) : []),
    [editingQueuedEntry],
  );

  useEffect(() => {
    // 正在编辑排队消息时，不拿排队内容覆盖会话本身未发完的草稿。
    if (editingQueuedId) return;
    writeComposerDraft(draftKey, { text: draft, attachments, tokens });
  }, [draftKey, draft, attachments, tokens, editingQueuedId]);

  useEffect(() => {
    return () => {
      if (editingQueuedIdRef.current) {
        onCancelEditQueuedPromptRef.current(editingQueuedIdRef.current);
      }
    };
  }, []);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingConfig, setUpdatingConfig] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashSelected, setSlashSelected] = useState<string>();
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const navigate = useNavigate();

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const cursorPosRef = useRef(cursorPos);
  cursorPosRef.current = cursorPos;

  const voice = useVoiceInput({
    getDraftSnapshot: () => ({ text: draftRef.current, cursor: cursorPosRef.current }),
    applyDraft: (nextText, nextCursor) => {
      const nextTokens = remapComposerTokensForTextEdit(
        draftRef.current,
        tokensRef.current,
        nextText,
      );
      draftRef.current = nextText;
      tokensRef.current = nextTokens;
      cursorPosRef.current = nextCursor;
      setDraft(nextText);
      setTokens(nextTokens);
      setCursorPos(nextCursor);
      setComposerCursorOffset(nextCursor);
      setComposerFocus((count) => count + 1);
    },
  });

  useEffect(() => {
    if (voice.status !== "recording") return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        voice.cancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [voice.status, voice.cancel]);
  const [mentionSelected, setMentionSelected] = useState<string>();
  const [noteTargets, setNoteTargets] = useState<NoteLinkTarget[]>([]);
  const [noteSearchHits, setNoteSearchHits] = useState<PageSearchHit[]>([]);
  const [openMenu, setOpenMenu] = useState<
    "project" | "branch" | "agent" | "model" | "mode" | null
  >(null);
  const isNewChat = !sessionId && canCreateDraft;

  useEffect(() => {
    if (!isNewChat && (openMenu === "project" || openMenu === "branch")) {
      setOpenMenu(null);
    }
  }, [isNewChat, openMenu]);
  const handleMenuOpenChange =
    (menu: "project" | "branch" | "agent" | "model" | "mode") => (open: boolean) => {
      setOpenMenu((current) => (open ? menu : current === menu ? null : current));
    };
  const [usageOpen, setUsageOpen] = useState(false);
  const [budgetSnapshot, setBudgetSnapshot] = useState<ContextBudgetSnapshot | null>(null);
  const [budgetLoading, setBudgetLoading] = useState(false);
  const [budgetError, setBudgetError] = useState("");
  const [budgetNonce, setBudgetNonce] = useState(0);
  const [statusOpen, setStatusOpen] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换项目时清掉上一个项目的上下文预算快照与错误。
  useEffect(() => {
    setBudgetSnapshot(null);
    setBudgetError("");
  }, [project]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 点击圆环展开或手动重试时拉取当前项目的规则、技能与 MCP 占用明细。
  useEffect(() => {
    if (!usageOpen || !isDesktop) return;
    let cancelled = false;
    setBudgetLoading(true);
    setBudgetError("");
    void desktop()
      .contextBudget.snapshot(project)
      .then((next) => {
        if (cancelled) return;
        setBudgetSnapshot(next);
        setBudgetLoading(false);
      })
      .catch((reason) => {
        if (cancelled) return;
        setBudgetLoading(false);
        setBudgetError(
          reason instanceof Error ? reason.message : t("coding.sessionPanel.budgetError"),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [usageOpen, project, budgetNonce]);
  const statusBranchQuery = useQuery({
    queryKey: ["workspace", "git-branches", project],
    enabled: isDesktop && Boolean(project) && statusOpen,
    retry: false,
    queryFn: () => gitListBranches(project as string),
  });
  const currentBranch = statusBranchQuery.data?.isGitRepo
    ? branchDisplayLabel(statusBranchQuery.data)
    : null;
  const sendLock = useRef(false);
  const stopLock = useRef(false);
  const { scrollToEnd } = useMessageScroller();

  const turns = sessionState?.turns ?? [];
  const activeTurn = turns.filter((turn) => turn.status === "inProgress").at(-1);
  const supportsImage = capabilities?.promptCapabilities?.image !== false;
  const settingsDisabled =
    sending || updatingConfig || Boolean(activeTurn) || Boolean(loading) || Boolean(loadError);

  const effectiveConfigOptions = sessionId
    ? (sessionState?.configOptions ?? [])
    : (draftConfigOptions ?? []);
  const effectiveModes = sessionId ? sessionState?.modes : draftModes;
  const { model, thoughtLevel, mode, extras, modeFromLegacy } = useMemo(
    () => partitionConfigOptions(effectiveConfigOptions, effectiveModes),
    [effectiveConfigOptions, effectiveModes],
  );
  const currentModelOption = findCurrentSelectOption(model);
  const currentThoughtOption = findCurrentSelectOption(thoughtLevel);
  const currentModeOption = findCurrentSelectOption(mode);
  const currentModeFormatted = currentModeOption ? formatModeOption(currentModeOption) : undefined;

  const usage = sessionState?.usage;
  const effectivePresetId = sessionPresetId ?? selectedAgentId;
  const baselineKey = buildSystemBaselineKey(effectivePresetId, currentModelOption?.value);
  const contextBreakdown = useMemo(
    () =>
      buildContextWindowBreakdown({
        sessionState,
        contextBudget: budgetSnapshot,
        presetId: effectivePresetId,
        cachedSystemBaseline: getCachedSystemBaseline(baselineKey),
      }),
    [sessionState, budgetSnapshot, effectivePresetId, baselineKey],
  );
  useEffect(() => {
    const calibrated = contextBreakdown?.calibratedSystemBaseline;
    if (calibrated !== undefined && (!isDesktop || budgetSnapshot !== null)) {
      setCachedSystemBaseline(baselineKey, calibrated);
    }
  }, [baselineKey, budgetSnapshot, contextBreakdown?.calibratedSystemBaseline]);
  const contextPercent =
    usage && usage.size > 0 ? clampPercent((usage.used / usage.size) * 100) : undefined;
  const contextLabel =
    contextPercent === undefined
      ? t("coding.main.contextEmpty")
      : t("coding.main.contextUsed", {
          percent: contextPercent,
          used: usage?.used.toLocaleString(intlLocale) ?? "0",
          size: usage?.size.toLocaleString(intlLocale) ?? "0",
        });

  // ---- 跟随最新内容往下滚 ----
  const viewportRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const releaseStick = (event: { deltaY?: number; key?: string }) => {
    if (
      (event.deltaY !== undefined && event.deltaY < 0) ||
      (event.key !== undefined && ["ArrowUp", "PageUp", "Home"].includes(event.key))
    ) {
      stickToBottom.current = false;
    }
  };
  const updateStick = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const gap = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (gap <= STICK_THRESHOLD) stickToBottom.current = true;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在会话内容变化时跟随。
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !stickToBottom.current) return;
    viewport.scrollTop = viewport.scrollHeight;
    const frame = requestAnimationFrame(() => {
      if (stickToBottom.current) viewport.scrollTop = viewport.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [turns]);

  // ---- 配置选项变更（session/set_config_option / session/set_mode） ----
  async function applyConfigOption(configId: string, value: string | boolean) {
    if (updatingConfig) return;
    if (!sessionId) {
      if (canCreateDraft) onDraftConfigChange?.(configId, value);
      return;
    }
    setUpdatingConfig(true);
    setActionError(undefined);
    try {
      const response = await api.setConfigOption({
        sessionId,
        configId,
        value,
        presetId: sessionPresetId,
      });
      onConfigOptionsUpdated(sessionId, response.configOptions);
      saveProjectConfigChoice(project, configId, value, sessionPresetId);
    } catch (err) {
      if (isAgentAuthRequiredError(err)) {
        onAuthRequired(err instanceof Error ? err.message : t("coding.main.cliSignInRequired"));
        return;
      }
      setActionError(
        t("coding.main.switchOptionError", {
          detail: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      setUpdatingConfig(false);
    }
  }

  async function applyMode(modeId: string) {
    if (updatingConfig) return;
    if (!sessionId) {
      if (canCreateDraft) {
        onDraftConfigChange?.(!modeFromLegacy && mode ? mode.id : "mode", modeId);
      }
      return;
    }
    if (!modeFromLegacy && mode) {
      await applyConfigOption(mode.id, modeId);
      return;
    }
    setUpdatingConfig(true);
    setActionError(undefined);
    try {
      await api.setMode({ sessionId, modeId, presetId: sessionPresetId });
      onModeUpdated(sessionId, modeId);
      saveProjectConfigChoice(project, "mode", modeId, sessionPresetId);
    } catch (err) {
      if (isAgentAuthRequiredError(err)) {
        onAuthRequired(err instanceof Error ? err.message : t("coding.main.cliSignInRequired"));
        return;
      }
      setActionError(
        t("coding.main.switchModeError", {
          detail: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      setUpdatingConfig(false);
    }
  }

  // ---- / 命令面板与 @ 本地 MCP 面板 ----
  const slashMatch = useMemo(
    () => (hasComposer ? findActiveSlashQuery(draft, cursorPos, tokens) : undefined),
    [hasComposer, draft, cursorPos, tokens],
  );
  const slashOpen = slashMatch !== undefined && !slashDismissed;
  const effectiveAvailableCommands = sessionState?.availableCommands?.length
    ? sessionState.availableCommands
    : (draftAvailableCommands ?? []);
  const slashFiltered = slashMatch
    ? filterAgentSlashQuery(slashMatch.query, effectiveAvailableCommands, {
        includeLocal: slashMatch.atStart,
        localSkills,
      })
    : { core: [], local: [], localSkills: [], skills: [], hiddenSkillCount: 0 };
  const nativeCommandByName = new Map(
    effectiveAvailableCommands.map((cmd) => [cmd.name.trim().toLowerCase(), cmd]),
  );
  const localSkillPairs = slashFiltered.localSkills.map((skill) => ({
    skill,
    nativeCommand:
      nativeCommandByName.get(skill.name.trim().toLowerCase()) ??
      nativeCommandByName.get(skill.dirName.trim().toLowerCase()),
  }));
  const slashList = slashOpen
    ? slashEntries(
        slashFiltered.core,
        slashFiltered.local,
        slashFiltered.skills,
        (command) =>
          localSlashUnavailable(command, {
            running: Boolean(activeTurn),
            hasProject: Boolean(project),
            hasSession: Boolean(sessionId),
          }),
        localSkillPairs,
      )
    : [];
  const slashUsable = slashList.filter((entry) => entry.kind !== "local" || !entry.unavailable);
  const slashCurrent =
    slashList.find((entry) => entry.key === slashSelected) ?? slashUsable[0] ?? slashList[0];

  const mentionMatch = useMemo(
    () =>
      !slashOpen && hasComposer ? findActiveMentionQuery(draft, cursorPos, tokens) : undefined,
    [slashOpen, hasComposer, draft, cursorPos, tokens],
  );
  const mentionOpen = mentionMatch !== undefined && !mentionDismissed;
  const mentionQuery = mentionMatch?.query ?? "";

  useEffect(() => {
    if (!isDesktop || !hasComposer) return;
    let active = true;
    const loadPages = () => {
      void desktop()
        .pages.tree()
        .then((tree) => {
          if (active) setNoteTargets(collectNoteLinkTargets(tree));
        })
        .catch(() => {});
    };
    loadPages();
    const off = desktop().pages.onEvent((event) => {
      if (event.kind === "tree") loadPages();
    });
    return () => {
      active = false;
      off();
    };
  }, [hasComposer]);

  useEffect(() => {
    const trimmed = mentionQuery.trim();
    if (!isDesktop || !mentionOpen || !trimmed) {
      setNoteSearchHits([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void desktop()
        .pages.search(trimmed)
        .then((hits) => {
          if (active) setNoteSearchHits(hits);
        })
        .catch(() => {});
    }, 80);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [mentionOpen, mentionQuery]);

  const resolvedLocalMcps = useMemo(() => resolveLocalMcps(localMcps), [localMcps]);
  const mentionFiltered = useMemo(
    () =>
      mentionOpen
        ? filterMentionEntries({
            query: mentionQuery,
            pages: noteTargets,
            searchHits: noteSearchHits,
            isDesktop,
            localMcps,
          })
        : { mcps: [], notes: [] },
    [mentionOpen, mentionQuery, noteTargets, noteSearchHits, localMcps],
  );
  const mentionList: MentionMenuEntry[] = useMemo(
    () => [...mentionFiltered.mcps, ...mentionFiltered.notes],
    [mentionFiltered.mcps, mentionFiltered.notes],
  );
  const mentionUsable = mentionList.filter((entry) => !entry.unavailable);
  const mentionCurrent =
    mentionList.find((entry) => entry.key === mentionSelected) ??
    mentionUsable[0] ??
    mentionList[0];

  function changeDraftWithTokens(
    nextValue: string,
    nextTokens: ComposerInlineToken[],
    nextCursor: number,
  ) {
    voice.notifyManualEdit();
    voice.clearError();
    if (!slashOpen) setSlashSelected(undefined);
    if (!mentionOpen) setMentionSelected(undefined);
    draftRef.current = nextValue;
    tokensRef.current = nextTokens;
    cursorPosRef.current = nextCursor;
    setDraft(nextValue);
    setTokens(nextTokens);
    setCursorPos(nextCursor);
    setSlashDismissed(false);
    setMentionDismissed(false);
    setNotice(undefined);
  }

  function handleCursorChange(selectionStart: number | null) {
    if (selectionStart === null) return;
    cursorPosRef.current = selectionStart;
    setCursorPos((prev) => {
      if (prev !== selectionStart) {
        setSlashDismissed(false);
        setMentionDismissed(false);
      }
      return selectionStart;
    });
  }

  function moveMention(step: number) {
    if (!mentionUsable.length) return;
    const index = mentionCurrent ? mentionUsable.indexOf(mentionCurrent) : -1;
    const next = mentionUsable[(index + step + mentionUsable.length) % mentionUsable.length];
    if (next) setMentionSelected(next.key);
  }

  function pickMention(entry: MentionMenuEntry) {
    if (entry.unavailable) {
      const label = entry.kind === "mcp" ? `@${entry.mcp.label}` : entry.note.title;
      setNotice(`${label}：${entry.unavailable}`);
      setMentionDismissed(true);
      return;
    }
    const replaceFrom = mentionMatch?.start ?? cursorPosRef.current;
    const replaceTo = mentionMatch?.end ?? cursorPosRef.current;
    const result = insertComposerToken({
      text: draftRef.current,
      tokens: tokensRef.current,
      replaceFrom,
      replaceTo,
      token: { kind: "mention", mention: mentionEntryToModel(entry) },
      appendSpace: true,
    });
    draftRef.current = result.text;
    tokensRef.current = result.tokens;
    cursorPosRef.current = result.cursor;
    setDraft(result.text);
    setTokens(result.tokens);
    setCursorPos(result.cursor);
    setComposerCursorOffset(result.cursor);
    setMentionSelected(undefined);
    setMentionDismissed(false);
    setNotice(undefined);
    setComposerFocus((value) => value + 1);
  }

  function mentionKeyDown(event: ComposerKeyEvent) {
    if (!mentionOpen) return false;
    if (event.key === "ArrowDown") moveMention(1);
    else if (event.key === "ArrowUp") moveMention(-1);
    else if (event.key === "Escape") setMentionDismissed(true);
    else if (
      (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) &&
      mentionCurrent
    ) {
      pickMention(mentionCurrent);
    } else return false;
    return true;
  }

  function applyComposerDraft(entry: ComposerDraftEntry, options?: { focus?: boolean }) {
    const nextTokens = entry.tokens ? sanitizeComposerTokens(entry.text, entry.tokens) : [];
    const nextAttachments = entry.attachments.map((item) => ({ ...item }));
    const nextCursor = entry.text.length;
    draftRef.current = entry.text;
    tokensRef.current = nextTokens;
    attachmentsRef.current = nextAttachments;
    cursorPosRef.current = nextCursor;
    setDraft(entry.text);
    setTokens(nextTokens);
    setAttachments(nextAttachments);
    setCursorPos(nextCursor);
    setComposerCursorOffset(options?.focus ? nextCursor : undefined);
    setSlashSelected(undefined);
    setSlashDismissed(false);
    setMentionSelected(undefined);
    setMentionDismissed(false);
    setNotice(undefined);
    if (options?.focus) {
      setComposerFocus((count) => count + 1);
    }
  }

  function restoreDraftAfterQueuedEdit(options?: { focus?: boolean }) {
    const restored = savedDraftBeforeEditRef.current ?? { text: "", attachments: [] };
    savedDraftBeforeEditRef.current = null;
    editingQueuedIdRef.current = null;
    editingQueuedSawStatusRef.current = false;
    setEditingQueuedId(null);
    applyComposerDraft(restored, options);
  }

  function beginEditQueuedPrompt(entry: QueuedPrompt) {
    if (entry.status !== "waiting" && entry.status !== "failed") return;
    if (editingQueuedIdRef.current && editingQueuedIdRef.current !== entry.id) {
      onCancelEditQueuedPrompt(editingQueuedIdRef.current);
    }
    const ok = onStartEditQueuedPrompt(entry.id);
    if (!ok) return;
    if (!editingQueuedIdRef.current) {
      savedDraftBeforeEditRef.current = {
        text: draftRef.current,
        attachments: attachmentsRef.current.map((item) => ({ ...item })),
        ...(tokensRef.current.length > 0 ? { tokens: [...tokensRef.current] } : {}),
      };
    }
    voice.notifyManualEdit();
    voice.clearError();
    editingQueuedIdRef.current = entry.id;
    editingQueuedSawStatusRef.current = false;
    setEditingQueuedId(entry.id);
    setActionError(undefined);
    applyComposerDraft(extractQueuedPromptDraft(entry), { focus: true });
  }

  function cancelEditQueuedPrompt(id: string) {
    if (editingQueuedIdRef.current === id) {
      restoreDraftAfterQueuedEdit({ focus: true });
    }
    onCancelEditQueuedPrompt(id);
  }

  function handleRemoveQueuedPrompt(id: string) {
    if (editingQueuedIdRef.current === id) {
      restoreDraftAfterQueuedEdit();
    }
    onRemoveQueuedPrompt(id);
  }

  // 如果正在编辑的排队项被外部移除、派发或退出编辑态，自动还原主输入框草稿。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 仅随排队列表和当前编辑 ID 同步状态。
  useEffect(() => {
    if (!editingQueuedId) return;
    const target = queuedPrompts.find((item) => item.id === editingQueuedId);
    if (!target || target.status === "sending") {
      restoreDraftAfterQueuedEdit();
      return;
    }
    if (target.status === "editing") {
      editingQueuedSawStatusRef.current = true;
      return;
    }
    if (editingQueuedSawStatusRef.current) {
      restoreDraftAfterQueuedEdit();
    }
  }, [queuedPrompts, editingQueuedId]);

  function inputKeyDownBefore(event: ComposerKeyEvent) {
    if (slashKeyDown(event)) return true;
    if (mentionKeyDown(event)) return true;
    if (event.key === "Escape" && editingQueuedIdRef.current && voice.status !== "recording") {
      cancelEditQueuedPrompt(editingQueuedIdRef.current);
      return true;
    }
    return false;
  }

  function moveSlash(step: number) {
    if (!slashUsable.length) return;
    const index = slashCurrent ? slashUsable.indexOf(slashCurrent) : -1;
    const next = slashUsable[(index + step + slashUsable.length) % slashUsable.length];
    if (next) setSlashSelected(next.key);
  }

  function slashKeyDown(event: ComposerKeyEvent) {
    if (!slashOpen) return false;
    if (event.key === "ArrowDown") moveSlash(1);
    else if (event.key === "ArrowUp") moveSlash(-1);
    else if (event.key === "Escape") setSlashDismissed(true);
    else if ((event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) && slashCurrent) {
      pickSlash(slashCurrent);
    } else return false;
    return true;
  }

  function pickSlash(entry: SlashEntry) {
    if (entry.kind === "local" && entry.unavailable) {
      setNotice(`/${entry.command.name}：${entry.unavailable}`);
      setSlashDismissed(true);
      return;
    }
    let slash: CodingSlashToken;
    if (entry.kind === "local") {
      slash = {
        kind: "local",
        commandId: entry.command.id,
        name: entry.command.name,
        description: entry.command.description,
      };
    } else if (entry.kind === "localSkill") {
      slash = {
        kind: "localSkill",
        skill: entry.skill,
        ...(entry.nativeCommand ? { nativeCommandName: entry.nativeCommand.name } : {}),
      };
    } else {
      slash = {
        kind: "agent",
        name: entry.command.name,
        description: entry.command.description,
      };
    }

    const replaceFrom = slashMatch?.start ?? cursorPosRef.current;
    const replaceTo = slashMatch?.end ?? cursorPosRef.current;
    const appendSpace = entry.kind !== "local" || Boolean(entry.command.argument);
    const result = insertComposerToken({
      text: draftRef.current,
      tokens: tokensRef.current,
      replaceFrom,
      replaceTo,
      token: { kind: "slash", slash },
      appendSpace,
    });
    draftRef.current = result.text;
    tokensRef.current = result.tokens;
    cursorPosRef.current = result.cursor;
    setDraft(result.text);
    setTokens(result.tokens);
    setCursorPos(result.cursor);
    setComposerCursorOffset(result.cursor);
    setSlashSelected(undefined);
    setSlashDismissed(false);
    setNotice(undefined);
    setComposerFocus((value) => value + 1);
  }

  async function runLocalSlash(command: LocalSlashCommand) {
    setActionError(undefined);
    setNotice(undefined);
    try {
      switch (command.id) {
        case "new":
        case "diff":
          await onSlashAction(command.id);
          break;
        case "status":
          setStatusOpen(true);
          break;
        case "init":
          await send([{ type: "text", text: AGENT_INIT_PROMPT }]);
          break;
      }
    } catch (err) {
      setActionError(
        t("coding.main.slashFailed", {
          name: command.name,
          detail: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  // 浏览器「发给 AI」：填进输入框，由人确认再发。
  // 输入框未显示或当前窗格未聚焦时不消费消息，交给外层工作台和焦点窗格处理。
  useEffect(() => {
    if (!hasComposer || !isFocused) return;
    return composerRequests.subscribe((request) => {
      if (!request.text && !request.attachments?.length) return false;
      if (request.project !== undefined && request.project !== project) return false;
      if (request.attachments?.length) {
        const incoming = request.attachments;
        setAttachments((current) => {
          const existing = new Set(current.map(({ path }) => path));
          return [
            ...current,
            ...incoming
              .filter(({ path }) => {
                if (existing.has(path)) return false;
                existing.add(path);
                return true;
              })
              .map(({ path, kind }) => ({ path, kind, name: path.split("/").pop() || path })),
          ];
        });
        setActionError(undefined);
      }
      if (request.text) {
        const prevText = draftRef.current;
        const nextText = prevText.trim()
          ? `${prevText.trimEnd()}\n\n${request.text}`
          : request.text;
        const nextTokens = remapComposerTokensForTextEdit(prevText, tokensRef.current, nextText);
        draftRef.current = nextText;
        tokensRef.current = nextTokens;
        cursorPosRef.current = nextText.length;
        setDraft(nextText);
        setTokens(nextTokens);
        setCursorPos(nextText.length);
      }
      setComposerCursorOffset(undefined);
      setComposerFocus((value) => value + 1);
      return true;
    });
  }, [hasComposer, isFocused, project]);

  // 右侧笔记/画布「引用到对话」：把条目作为 @ 内联标签插入输入框光标处。
  useEffect(() => {
    if (!hasComposer || !isFocused) return;
    return mentionRequests.subscribe((mention) => {
      let pos = Math.max(0, Math.min(cursorPosRef.current, draftRef.current.length));
      const covering = tokensRef.current.find((token) => token.from < pos && pos < token.to);
      if (covering) pos = covering.to;
      const result = insertComposerToken({
        text: draftRef.current,
        tokens: tokensRef.current,
        replaceFrom: pos,
        replaceTo: pos,
        token: { kind: "mention", mention },
        prependSpaceIfNeeded: true,
        appendSpace: true,
      });
      draftRef.current = result.text;
      tokensRef.current = result.tokens;
      cursorPosRef.current = result.cursor;
      setDraft(result.text);
      setTokens(result.tokens);
      setCursorPos(result.cursor);
      setComposerCursorOffset(result.cursor);
      setMentionDismissed(false);
      setComposerFocus((value) => value + 1);
      return true;
    });
  }, [hasComposer, isFocused]);

  // 文件树右键「作为上下文附加」：只收当前项目的。
  useEffect(() => {
    if (!hasComposer || !isFocused) return;
    return attachmentRequests.subscribe((request) => {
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
    });
  }, [hasComposer, isFocused, project]);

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
      setComposerCursorOffset(undefined);
      setComposerFocus((value) => value + 1);
    } catch (err) {
      setActionError(
        t("coding.main.dropAttachmentError", {
          detail: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  async function pasteAttachments(files: File[]) {
    if (files.length === 0) return;
    try {
      const resolved = await pastedAttachments(files);
      if (resolved.length > 0) {
        addAttachments(resolved);
      }
    } catch (err) {
      setActionError(
        t("coding.main.pasteImageError", {
          detail: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  async function pasteFromSystemClipboard() {
    if (!isDesktop) return;
    try {
      const resolved = await pasteClipboardImages();
      if (resolved.length > 0) {
        addAttachments(resolved);
      }
    } catch (err) {
      setActionError(
        t("coding.main.pasteImageError", {
          detail: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  const { draggingFiles, dropHandlers } = useFileDrop(
    (files) => void dropAttachments(files),
    hasComposer && !loading && !loadError && !sending,
  );

  async function pickAttachments() {
    setAttachmentMenuOpen(false);
    try {
      addAttachments(await pickAttachmentPaths());
    } catch {
      setActionError(t("coding.main.pickAttachmentError"));
    }
  }

  async function send(
    editedInput?: AgentPromptInput[],
    followUpMode?: "queue" | "steer",
  ): Promise<boolean> {
    if (!hasComposer || loading || loadError || sendLock.current || (editedInput && activeTurn)) {
      return false;
    }

    const draftSnapshot = draft;
    const tokensSnapshot = tokens;
    const attachmentsSnapshot = [...attachments];

    // 正在主输入框中二次编辑排队消息：按回车保存回原位置（空闲时自动发送），⌘回车保存并插话。
    if (!editedInput && editingQueuedEntry) {
      const patch = buildQueuedPromptPatchFromDraft({
        text: draftSnapshot,
        tokens: tokensSnapshot,
        attachments: attachmentsSnapshot,
        supportsImage,
        fallbackBlocks: editingQueuedFallbackBlocks,
      });
      if (!patch) return false;
      const targetId = editingQueuedEntry.id;
      const shouldSteer =
        followUpMode === "steer" && Boolean(activeTurn) && editingQueuedEntry.priority !== "steer";
      if (shouldSteer) {
        restoreDraftAfterQueuedEdit();
        void onSteerQueuedPrompt(targetId, patch);
        stickToBottom.current = true;
        scrollToEnd({ behavior: "auto" });
        return true;
      }
      const ok = onUpdateQueuedPrompt(targetId, patch);
      if (ok) {
        restoreDraftAfterQueuedEdit();
      }
      return ok;
    }

    let blocks: AgentPromptInput[];
    let queueLabel = t("coding.main.attachment");

    if (editedInput) {
      blocks = [...editedInput];
    } else {
      const resolution = resolveComposerSubmit({
        text: draftSnapshot,
        tokens: tokensSnapshot,
        attachments,
        supportsImage,
      });
      if (resolution.kind === "empty") return false;
      if (resolution.kind === "localSlash") {
        const unavailable = localSlashUnavailable(resolution.command, {
          running: Boolean(activeTurn),
          hasProject: Boolean(project),
          hasSession: Boolean(sessionId),
        });
        if (unavailable) {
          setNotice(
            t("coding.main.slashUnavailable", {
              name: resolution.command.name,
              reason: unavailable,
            }),
          );
          return false;
        }
        clearComposerDraft(draftKey);
        draftRef.current = "";
        tokensRef.current = [];
        cursorPosRef.current = 0;
        setDraft((value) => (value === draftSnapshot ? "" : value));
        setTokens((current) => (current === tokensSnapshot ? [] : current));
        setCursorPos(0);
        setComposerCursorOffset(undefined);
        await runLocalSlash(resolution.command);
        return true;
      }
      blocks = resolution.blocks;
      queueLabel = resolution.label;
    }

    // 模型正在回复时，按排队（等待当前轮结束）或插话（取消当前轮并插队发送）处理。
    if (activeTurn && sessionId) {
      const entry: Omit<QueuedPrompt, "status" | "priority"> = {
        id: crypto.randomUUID(),
        sessionId,
        label: queueLabel,
        prompt: blocks,
        ...(!editedInput
          ? {
              draft: {
                text: draftSnapshot,
                attachments: attachmentsSnapshot,
                ...(tokensSnapshot.length > 0 ? { tokens: tokensSnapshot } : {}),
              },
            }
          : {}),
      };
      const mode = followUpMode ?? preferences.codingFollowUp;
      if (!editedInput) {
        clearComposerDraft(draftKey);
        draftRef.current = "";
        tokensRef.current = [];
        cursorPosRef.current = 0;
        setDraft((value) => (value === draftSnapshot ? "" : value));
        setTokens((current) => (current === tokensSnapshot ? [] : current));
        setCursorPos(0);
        setComposerCursorOffset(undefined);
        setAttachments((current) => current.filter((item) => !attachments.includes(item)));
      }
      if (mode === "steer") {
        void onSteerPrompt(entry);
        stickToBottom.current = true;
        scrollToEnd({ behavior: "auto" });
      } else {
        onQueuePrompt(entry);
      }
      return true;
    }

    sendLock.current = true;
    setSending(true);
    setActionError(undefined);
    try {
      const ok = await onSendPrompt(blocks);
      if (!ok) return false;
      if (!editedInput) {
        clearComposerDraft(draftKey);
        if (draftRef.current === draftSnapshot) draftRef.current = "";
        if (tokensRef.current === tokensSnapshot) tokensRef.current = [];
        cursorPosRef.current = draftRef.current.length;
        setDraft((value) => (value === draftSnapshot ? "" : value));
        setTokens((current) => (current === tokensSnapshot ? [] : current));
        setCursorPos(draftRef.current.length);
        setComposerCursorOffset(undefined);
        setAttachments((current) => current.filter((item) => !attachments.includes(item)));
      }
      stickToBottom.current = true;
      scrollToEnd({ behavior: "auto" });
      return true;
    } catch (err) {
      if (isAgentAuthRequiredError(err)) {
        onAuthRequired(err instanceof Error ? err.message : t("coding.main.cliSignInRequired"));
        return false;
      }
      setActionError(err instanceof Error ? err.message : t("coding.main.sendFailed"));
      return false;
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  async function stop() {
    if (!sessionId || !activeTurn || stopLock.current) return;
    stopLock.current = true;
    setActionError(undefined);
    try {
      await api.cancel({ sessionId });
    } catch {
      setActionError(t("coding.main.stopFailed"));
    } finally {
      stopLock.current = false;
    }
  }

  const attachmentContent = attachments.length > 0 && (
    <ul
      aria-label={t("coding.main.attachment")}
      className="flex w-full flex-nowrap items-end gap-2 overflow-x-auto overflow-y-hidden py-1"
    >
      {attachments.map((attachment) => (
        <li key={attachment.path} className="max-w-full shrink-0">
          <CodingAttachmentCard
            {...attachment}
            disabled={sending}
            onRemove={() =>
              setAttachments((current) => current.filter((item) => item !== attachment))
            }
            preview={
              attachment.kind === "image" ? (
                <UserAttachment
                  part={{ type: "localImage", path: attachment.path }}
                  imageClassName="w-28!"
                />
              ) : undefined
            }
          />
        </li>
      ))}
    </ul>
  );

  const modelGroups = model ? groupSelectOptions(model.options) : [];
  const thoughtStops = useMemo(
    () => (thoughtLevel ? sortThoughtLevelOptions(flattenSelectOptions(thoughtLevel.options)) : []),
    [thoughtLevel],
  );
  const modeOptions = mode ? groupSelectOptions(mode.options) : [];

  async function applyModelAndThought(modelValue: string, effortValue: string) {
    if (model && model.currentValue !== modelValue) {
      await applyConfigOption(model.id, modelValue);
    }
    if (thoughtLevel && thoughtLevel.currentValue !== effortValue) {
      await applyConfigOption(thoughtLevel.id, effortValue);
    }
  }
  const turnNavItems = useMemo(() => extractTurnNavItems(turns), [turns]);

  function jumpToTurn(turnId: string) {
    const viewport = viewportRef.current;
    if (!viewport) return;
    stickToBottom.current = false;
    const target = Array.from(viewport.querySelectorAll<HTMLElement>("[data-turn-id]")).find(
      (node) => node.dataset.turnId === turnId,
    );
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <section
      ref={sectionRef}
      data-coding-text-scale
      aria-label={t("coding.main.sessionAria")}
      className="@container relative flex min-h-0 min-w-0 flex-1 flex-col bg-background"
      {...dropHandlers}
    >
      {draggingFiles && (
        <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-ring bg-background/90 text-sm text-foreground">
          {t("coding.main.dropOverlay")}
        </div>
      )}
      {error && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <MessageScroller className="size-auto flex-1">
        <CodingTurnNav items={turnNavItems} viewportRef={viewportRef} onSelect={jumpToTurn} />
        <MessageScrollerViewport
          ref={viewportRef}
          aria-label={t("coding.main.chatViewportAria")}
          className="coding-message-viewport"
          onWheel={releaseStick}
          onKeyDown={releaseStick}
          onScroll={updateStick}
        >
          <MessageScrollerContent
            className={`mx-auto w-full ${contentWidthClass} gap-8 px-9 pt-6 pb-[calc(var(--composer-height,0px)+var(--spacing)*16)] transition-[max-width] duration-200 ease-out motion-reduce:transition-none @max-[520px]:px-5`}
          >
            {(restoring || loading) && turns.length === 0 ? (
              <p role="status" className="text-sm text-muted-foreground">
                {restoring ? t("coding.main.restoring") : t("coding.main.loading")}
              </p>
            ) : loadError ? (
              <div className="flex flex-col items-start gap-2">
                <p role="alert" className="break-words text-sm text-destructive">
                  {loadError}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {onRetryLoad && (
                    <Button variant="outline" size="sm" onClick={onRetryLoad}>
                      {t("coding.main.retry")}
                    </Button>
                  )}
                  {onDeleteSession && (
                    <Button variant="ghost" size="sm" onClick={onDeleteSession}>
                      {t("coding.main.deleteSession")}
                    </Button>
                  )}
                </div>
              </div>
            ) : turns.length ? (
              turns.map((turn, turnIndex) => {
                const isLastTurn = turnIndex === turns.length - 1;
                const turnApprovals = isLastTurn ? approvals : [];
                const nextTurnUserMessage = turns[turnIndex + 1]?.items.find(
                  (entry) => entry.type === "userMessage",
                );
                const nextTurnUserText = nextTurnUserMessage
                  ? nextTurnUserMessage.blocks
                      .filter(
                        (block): block is Extract<AgentPromptInput, { type: "text" }> =>
                          block.type === "text",
                      )
                      .map((block) => block.text)
                      .join("\n")
                  : undefined;
                return (
                  <MessageScrollerItem key={turn.id} data-turn-id={turn.id} className="scroll-mt-5">
                    <CodingTimeline
                      items={turn.items}
                      isRunning={turn.status === "inProgress"}
                      approvals={turnApprovals}
                      onRespondPermission={onRespondPermission}
                      startedAtMs={turn.startedAtMs}
                      completedAtMs={turn.completedAtMs}
                      onResend={(input) => send(input)}
                      resendDisabled={settingsDisabled}
                      answerable={isLastTurn && turn.status !== "inProgress"}
                      nextTurnUserText={nextTurnUserText}
                      subagentSnapshots={sessionState?.subagents}
                      childSessions={childSessions}
                      onCancelSubagent={onCancelSubagent}
                      projectPath={project}
                    />
                    {turn === activeTurn && (
                      <p
                        role="status"
                        className="mt-4 flex w-fit items-center gap-2 text-[13px] text-muted-foreground"
                      >
                        {approvals.length ? (
                          t("coding.main.waitingApproval")
                        ) : (
                          <span className="shimmer motion-reduce:shimmer-none">
                            {t("coding.main.replying")}
                          </span>
                        )}
                      </p>
                    )}
                    {turn.status === "cancelled" && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {t("coding.main.stopped")}
                      </p>
                    )}
                    {turn.status === "failed" && (
                      <p role="alert" className="mt-2 break-words text-sm text-destructive">
                        {turn.error ?? t("coding.main.turnFailed")}
                      </p>
                    )}
                  </MessageScrollerItem>
                );
              })
            ) : isNewChat ? (
              approvals.length === 0 ? (
                <div className="m-auto flex flex-col items-center gap-3 text-center">
                  <span className="grid size-10 place-items-center rounded-full border border-border bg-card shadow-xs">
                    <SoloLabMascot className="size-5" />
                  </span>
                  <h2 className="text-xl font-semibold tracking-tight text-foreground">
                    {t("coding.main.newChatGreeting")}
                  </h2>
                </div>
              ) : null
            ) : (
              <div className="m-auto flex max-w-80 flex-col items-center gap-2 text-center">
                <span className="mb-1 grid size-10 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-xs">
                  {sessionId ? (
                    <Terminal className="size-4.5" />
                  ) : (
                    <MessageSquare className="size-4.5" />
                  )}
                </span>
                <h3 className="m-0 text-lg font-semibold tracking-tight">
                  {sessionId
                    ? sessionState?.emptyHistory
                      ? t("coding.main.emptyHistoryTitle")
                      : t("coding.main.startFirstTitle")
                    : project
                      ? t("coding.main.openSessionTitle")
                      : t("coding.main.openProjectTitle")}
                </h3>
                <p className="m-0 text-[13px] text-muted-foreground">
                  {sessionId
                    ? sessionState?.emptyHistory
                      ? t("coding.main.emptyHistoryDesc")
                      : t("coding.main.startFirstDesc")
                    : project
                      ? t("coding.main.openSessionDesc")
                      : t("coding.main.openProjectDesc")}
                </p>
              </div>
            )}
            {!turns.length &&
              approvals.map((permission) => (
                <ApprovalCard
                  key={permission.requestId}
                  permission={permission}
                  onRespond={onRespondPermission}
                />
              ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton
          aria-label={t("coding.main.scrollToLatest")}
          className="data-[direction=end]:bottom-[calc(var(--composer-height,0px)+var(--spacing)*4)]"
        />
      </MessageScroller>

      {hasComposer && (
        <footer
          ref={footerRef}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center"
        >
          <div
            className={`pointer-events-auto relative w-full ${contentWidthClass} bg-background px-9 pt-3 pb-4 transition-[max-width] duration-200 ease-out motion-reduce:transition-none @max-[520px]:px-5`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-linear-to-t from-background to-transparent"
            />
            <div className="flex w-full flex-col gap-2">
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
              {voice.status === "idle" && voice.canRestoreRaw && draft === voice.restorableText && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                >
                  <span>{t("coding.main.voice.polished")}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => voice.restoreRaw()}
                    >
                      {t("coding.main.voice.restoreRaw")}
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("coding.main.voice.dismissPolishAria")}
                      onClick={() => voice.dismissRestore()}
                    >
                      <X />
                    </Button>
                  </div>
                </div>
              )}
              {voice.error && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 text-xs text-destructive"
                >
                  <span>{voice.error}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {voice.needsSetup && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          voice.clearError();
                          void navigate({
                            to: "/settings/ai",
                            state: { settingsReturnTo: "/" },
                          });
                        }}
                      >
                        {t("coding.main.voice.configure")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("coding.main.voice.dismissErrorAria")}
                      onClick={() => voice.clearError()}
                    >
                      <X />
                    </Button>
                  </div>
                </div>
              )}
              {queuedPrompts.length > 0 && (
                <CodingQueuedPrompts
                  key={sessionId ?? "draft"}
                  entries={queuedPrompts}
                  editingId={editingQueuedId}
                  onEdit={beginEditQueuedPrompt}
                  onCancelEdit={cancelEditQueuedPrompt}
                  onSteer={(id) => {
                    void onSteerQueuedPrompt(id);
                    stickToBottom.current = true;
                    scrollToEnd({ behavior: "auto" });
                  }}
                  onRemove={handleRemoveQueuedPrompt}
                  onRetry={onRetryQueuedPrompt}
                />
              )}
              {isNewChat && (
                <section
                  aria-label={t("coding.main.newChatWorkspaceAria")}
                  className="flex min-w-0 flex-wrap items-center gap-1 px-1"
                >
                  <DropdownMenu
                    modal={false}
                    open={openMenu === "project"}
                    onOpenChange={handleMenuOpenChange("project")}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-w-0 max-w-56"
                        disabled={projectMenuDisabled || sending}
                        title={project}
                        aria-label={t("coding.main.chatProjectAria", {
                          project: project ? projectName(project) : t("coding.main.noProject"),
                        })}
                      >
                        <Folder aria-hidden="true" />
                        <span className="truncate">
                          {project ? projectName(project) : t("coding.main.noProject")}
                        </span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start" className="w-max">
                      <DropdownMenuItem disabled={!project} onSelect={() => onSelectProject(null)}>
                        <MessageSquare aria-hidden="true" />
                        {t("coding.main.chatWithoutProject")}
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
                        {t("coding.main.chooseNewProject")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {isDesktop && project && (
                    <CodingBranchPicker
                      project={project}
                      open={openMenu === "branch"}
                      onOpenChange={handleMenuOpenChange("branch")}
                      disabled={projectMenuDisabled || sending || Boolean(activeTurn)}
                      activeTurnRunning={Boolean(activeTurn)}
                      onError={setActionError}
                      onOpenGitCommit={onOpenGitCommit}
                      onOpenWorktreeProject={onOpenWorktreeProject}
                    />
                  )}
                </section>
              )}
              <Popover open={attachmentMenuOpen} onOpenChange={setAttachmentMenuOpen}>
                <PopoverAnchor className="relative w-full">
                  {slashOpen && (
                    <div className="absolute inset-x-0 bottom-full z-20 mb-2">
                      <CodingSlashMenu
                        entries={slashList}
                        selected={slashCurrent?.key}
                        agentName={agentName}
                        hiddenSkillCount={slashFiltered.hiddenSkillCount}
                        onSelect={setSlashSelected}
                        onPick={pickSlash}
                      />
                    </div>
                  )}
                  {mentionOpen && (
                    <div className="absolute inset-x-0 bottom-full z-20 mb-2">
                      <CodingMentionMenu
                        mcps={mentionFiltered.mcps}
                        notes={mentionFiltered.notes}
                        selected={mentionCurrent?.key}
                        onSelect={setMentionSelected}
                        onPick={pickMention}
                      />
                    </div>
                  )}
                  <Composer
                    attachments={attachmentContent}
                    onKeyDownBefore={inputKeyDownBefore}
                    onImagesPaste={(files) => void pasteAttachments(files)}
                    onEmptyPaste={() => void pasteFromSystemClipboard()}
                    value={draft}
                    tokens={tokens}
                    pendingRange={voice.pendingRange}
                    focusKey={composerFocus}
                    cursorOffset={composerCursorOffset}
                    onChange={(nextValue, selectionStart) =>
                      changeDraftWithTokens(
                        nextValue,
                        remapComposerTokensForTextEdit(
                          draftRef.current,
                          tokensRef.current,
                          nextValue,
                        ),
                        selectionStart ?? nextValue.length,
                      )
                    }
                    onTokensChange={changeDraftWithTokens}
                    onCursorChange={handleCursorChange}
                    onSend={() =>
                      void send(
                        undefined,
                        editingQueuedEntry ? "queue" : preferences.codingFollowUp,
                      )
                    }
                    onAlternateSend={() =>
                      void send(
                        undefined,
                        editingQueuedEntry
                          ? "steer"
                          : preferences.codingFollowUp === "queue"
                            ? "steer"
                            : "queue",
                      )
                    }
                    onStop={() => void stop()}
                    generating={Boolean(activeTurn)}
                    allowSteer={Boolean(sessionId)}
                    sendLabel={
                      editingQueuedEntry
                        ? t("coding.queue.saveEdit")
                        : activeTurn
                          ? preferences.codingFollowUp === "queue"
                            ? t("coding.main.sendQueue")
                            : t("coding.main.sendSteer")
                          : t("coding.main.send")
                    }
                    renderSendAction={
                      editingQueuedEntry
                        ? (canSend) => (
                            <InputGroupButton
                              type="button"
                              variant={activeTurn ? "secondary" : "default"}
                              size="icon-sm"
                              className="rounded-full"
                              aria-label={t("coding.queue.saveEdit")}
                              title={t("coding.queue.saveEdit")}
                              disabled={!canSend}
                              onClick={() => void send(undefined, "queue")}
                            >
                              <Check className="size-4" aria-hidden="true" />
                            </InputGroupButton>
                          )
                        : undefined
                    }
                    sendPending={sending}
                    disabled={Boolean(loading) || Boolean(loadError)}
                    variant="coding"
                    hasAttachments={
                      attachments.length > 0 || editingQueuedFallbackBlocks.length > 0
                    }
                    leadingAction={
                      <PopoverTrigger asChild>
                        <InputGroupButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="rounded-full text-muted-foreground hover:text-foreground"
                          aria-label={t("coding.main.addAttachment")}
                          title={t("coding.main.addAttachment")}
                          disabled={sending || Boolean(loading) || Boolean(loadError)}
                        >
                          <Plus />
                        </InputGroupButton>
                      </PopoverTrigger>
                    }
                    trailingDivider={Boolean(activeTurn) && voice.status !== "idle"}
                    trailingAction={(focusInput) => {
                      const voiceTime = `${String(Math.floor(voice.elapsedSeconds / 60)).padStart(2, "0")}:${String(voice.elapsedSeconds % 60).padStart(2, "0")}`;
                      if (voice.status === "recording") {
                        return (
                          <div
                            role="status"
                            aria-label={t("coding.main.voice.recording", { time: voiceTime })}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-status-error/25 bg-status-error-subtle px-1 text-status-error"
                          >
                            <button
                              type="button"
                              aria-label={t("common.cancel")}
                              title={t("common.cancel")}
                              onClick={() => {
                                voice.cancel();
                                focusInput();
                              }}
                              className="grid size-6 shrink-0 place-items-center rounded-full text-status-error/80 transition-colors hover:bg-status-error/15 hover:text-status-error"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                            <span
                              aria-hidden="true"
                              className="flex h-3.5 items-center gap-0.5 px-0.5"
                            >
                              <span className="sololab-voice-bar h-2 w-0.5 rounded-full bg-status-error" />
                              <span className="sololab-voice-bar h-3.5 w-0.5 rounded-full bg-status-error [animation-delay:140ms]" />
                              <span className="sololab-voice-bar h-2.5 w-0.5 rounded-full bg-status-error [animation-delay:280ms]" />
                              <span className="sololab-voice-bar h-3 w-0.5 rounded-full bg-status-error [animation-delay:420ms]" />
                            </span>
                            <span className="min-w-10 text-center font-mono text-xs font-medium tabular-nums">
                              {voiceTime}
                            </span>
                            <button
                              type="button"
                              aria-label={t("coding.main.voice.stopInput")}
                              title={t("coding.main.voice.stopInput")}
                              onClick={() => {
                                voice.toggle();
                                focusInput();
                              }}
                              className="grid size-6 shrink-0 place-items-center rounded-full bg-status-error text-white transition-opacity hover:opacity-90"
                            >
                              <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      }
                      if (voice.status === "transcribing" || voice.status === "polishing") {
                        return (
                          <div
                            role="status"
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-accent/70 pr-1 pl-2.5 text-xs text-muted-foreground"
                          >
                            <Loader2
                              className="size-3.5 shrink-0 animate-spin"
                              aria-hidden="true"
                            />
                            <span className="whitespace-nowrap">
                              {voice.status === "transcribing"
                                ? t("coding.main.voice.transcribing")
                                : t("coding.main.voice.polishing")}
                            </span>
                            <button
                              type="button"
                              aria-label={t("coding.main.voice.cancelProcessing")}
                              title={t("coding.main.voice.processingTitle")}
                              onClick={() => {
                                voice.cancel();
                                focusInput();
                              }}
                              className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      }
                      return (
                        <InputGroupButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="rounded-full text-muted-foreground hover:text-foreground"
                          aria-label={t("coding.main.voice.startInput")}
                          title={t("coding.main.voice.startTitle")}
                          aria-pressed={false}
                          disabled={Boolean(loading) || Boolean(loadError)}
                          onClick={() => {
                            voice.toggle();
                            focusInput();
                          }}
                        >
                          <Mic aria-hidden="true" />
                        </InputGroupButton>
                      );
                    }}
                    placeholder={
                      editingQueuedEntry
                        ? activeTurn && editingQueuedEntry.priority !== "steer"
                          ? t("coding.queue.editPlaceholderSteer")
                          : t("coding.queue.editPlaceholder")
                        : composerPlaceholder({
                            running: Boolean(activeTurn),
                            hasConversation: turns.length > 0 || Boolean(sessionId),
                            followUp: preferences.codingFollowUp,
                          })
                    }
                  />
                </PopoverAnchor>
                <PopoverContent
                  side="top"
                  align="start"
                  sideOffset={8}
                  aria-label={t("coding.main.addAttachment")}
                  className="w-(--radix-popover-trigger-width) gap-0 p-1"
                >
                  <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                    {t("coding.main.addHeading")}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto w-full justify-start gap-2 rounded-md px-2 py-1.5"
                    onClick={() => void pickAttachments()}
                  >
                    <Paperclip aria-hidden="true" />
                    {t("coding.main.filesAndFolders")}
                  </Button>
                </PopoverContent>
              </Popover>

              <div className="flex min-w-0 flex-wrap items-center gap-1 px-1">
                {agentOptions && agentOptions.length > 0 && (
                  <DropdownMenu
                    modal={false}
                    open={openMenu === "agent"}
                    onOpenChange={handleMenuOpenChange("agent")}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="rounded-full"
                        disabled={settingsDisabled || Boolean(syncing)}
                        title={
                          sessionId
                            ? t("coding.main.agentSessionTitle", {
                                name:
                                  agentOptions.find((a) => a.id === selectedAgentId)?.name ??
                                  agentName,
                              })
                            : t("coding.main.agentSwitchTitle")
                        }
                        aria-label={t("coding.main.agentAria", {
                          name:
                            agentOptions.find((a) => a.id === selectedAgentId)?.name ?? agentName,
                        })}
                      >
                        <AgentIcon presetId={selectedAgentId} />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="start"
                      data-menu-kind="row-action"
                      className="w-max min-w-0"
                    >
                      <DropdownMenuRadioGroup
                        value={selectedAgentId ?? ""}
                        onValueChange={(value) => {
                          if (!sessionId && canCreateDraft && value && value !== selectedAgentId) {
                            onSelectAgent?.(value as AgentPresetId);
                          }
                        }}
                      >
                        {agentOptions.map((option) => (
                          <DropdownMenuRadioItem
                            key={option.id}
                            value={option.id}
                            disabled={Boolean(sessionId) || !canCreateDraft || !onSelectAgent}
                          >
                            <AgentIcon presetId={option.id} />
                            <span>{option.name}</span>
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                      {onManageAgents && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={onManageAgents}>
                            <Settings aria-hidden="true" />
                            {t("coding.main.manageAgents")}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                {(model || thoughtLevel || extras.length > 0) && (
                  <DropdownMenu
                    modal={false}
                    open={openMenu === "model"}
                    onOpenChange={handleMenuOpenChange("model")}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={
                          settingsDisabled || Boolean(syncing) || (!sessionId && !canCreateDraft)
                        }
                        aria-label={
                          currentThoughtOption
                            ? t("coding.main.modelWithThoughtAria", {
                                model: currentModelOption?.name ?? t("coding.main.model"),
                                thought: formatThoughtLevelLabel(currentThoughtOption),
                              })
                            : t("coding.main.modelAria", {
                                model: currentModelOption?.name ?? t("coding.main.model"),
                              })
                        }
                      >
                        <span className="max-w-44 truncate font-medium">
                          {currentModelOption?.name ?? model?.name ?? t("coding.main.model")}
                        </span>
                        {currentThoughtOption && (
                          <span className="text-muted-foreground">
                            {formatThoughtLevelLabel(currentThoughtOption)}
                          </span>
                        )}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="start"
                      data-menu-kind="row-action"
                      className="max-h-96 w-max min-w-0 max-w-(--radix-dropdown-menu-content-available-width) overflow-y-auto"
                    >
                      {model && (
                        <>
                          {!modelGroups.some((g) => Boolean(g.label)) && (
                            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                              {t("coding.main.model")}
                            </DropdownMenuLabel>
                          )}
                          {modelGroups.map((group, groupIndex) => (
                            <DropdownMenuGroup key={group.group ?? `group-${groupIndex}`}>
                              {group.label && (
                                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                                  {group.label}
                                </DropdownMenuLabel>
                              )}
                              {collapseModelMenuEntries(group.options).map((item) => {
                                if (item.kind === "option") {
                                  const entry = item.option;
                                  const isSelected = model.currentValue === entry.value;
                                  if (thoughtLevel && thoughtStops.length > 0) {
                                    return (
                                      <DropdownMenuSub key={entry.value}>
                                        <DropdownMenuSubTrigger
                                          title={entry.description ?? undefined}
                                          onClick={() => {
                                            if (!isSelected) {
                                              void applyConfigOption(model.id, entry.value);
                                            }
                                            setOpenMenu(null);
                                          }}
                                          className={
                                            isSelected
                                              ? "group/model-sub [&>svg:last-child]:hidden data-[highlighted]:[&>svg:last-child]:block data-[state=open]:[&>svg:last-child]:block"
                                              : undefined
                                          }
                                        >
                                          <ModelIcon
                                            modelId={entry.value}
                                            modelName={entry.name}
                                            presetId={selectedAgentId}
                                          />
                                          <span className="flex items-center gap-1.5 pr-2 whitespace-nowrap">
                                            <span
                                              className={
                                                isSelected
                                                  ? "font-medium text-foreground"
                                                  : undefined
                                              }
                                            >
                                              {entry.name}
                                            </span>
                                            {isSelected && currentThoughtOption && (
                                              <span className="text-muted-foreground">
                                                {formatThoughtLevelLabel(currentThoughtOption)}
                                              </span>
                                            )}
                                          </span>
                                          {isSelected && (
                                            <Check className="ml-auto size-3.5 shrink-0 group-data-[highlighted]/model-sub:hidden group-data-[state=open]/model-sub:hidden" />
                                          )}
                                        </DropdownMenuSubTrigger>
                                        <DropdownMenuPortal>
                                          <DropdownMenuSubContent
                                            data-menu-kind="row-action"
                                            sideOffset={6}
                                            alignOffset={-5}
                                            className="z-51 w-max min-w-24 whitespace-nowrap"
                                          >
                                            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                                              {t("coding.main.thoughtLevel")}
                                            </DropdownMenuLabel>
                                            {thoughtStops.map((stop) => {
                                              const isEffortSelected =
                                                isSelected &&
                                                thoughtLevel.currentValue === stop.value;
                                              return (
                                                <DropdownMenuItem
                                                  key={stop.value}
                                                  disabled={updatingConfig}
                                                  onSelect={() =>
                                                    void applyModelAndThought(
                                                      entry.value,
                                                      stop.value,
                                                    )
                                                  }
                                                  className="justify-between gap-4"
                                                >
                                                  <span
                                                    className={
                                                      isEffortSelected
                                                        ? "font-medium text-foreground"
                                                        : undefined
                                                    }
                                                  >
                                                    {formatThoughtLevelLabel(stop)}
                                                  </span>
                                                  {isEffortSelected && (
                                                    <Check className="size-3.5 shrink-0" />
                                                  )}
                                                </DropdownMenuItem>
                                              );
                                            })}
                                          </DropdownMenuSubContent>
                                        </DropdownMenuPortal>
                                      </DropdownMenuSub>
                                    );
                                  }
                                  return (
                                    <DropdownMenuItem
                                      key={entry.value}
                                      title={entry.description ?? undefined}
                                      onSelect={() => {
                                        if (!isSelected) {
                                          void applyConfigOption(model.id, entry.value);
                                        }
                                      }}
                                    >
                                      <ModelIcon
                                        modelId={entry.value}
                                        modelName={entry.name}
                                        presetId={selectedAgentId}
                                      />
                                      <span
                                        className={
                                          isSelected
                                            ? "flex-1 whitespace-nowrap font-medium text-foreground"
                                            : "flex-1 whitespace-nowrap"
                                        }
                                      >
                                        {entry.name}
                                      </span>
                                      {isSelected && <Check className="ml-3 size-3.5 shrink-0" />}
                                    </DropdownMenuItem>
                                  );
                                }
                                const activeChild = item.options.find(
                                  (child) => child.option.value === model.currentValue,
                                );
                                return (
                                  <DropdownMenuSub key={item.key}>
                                    <DropdownMenuSubTrigger>
                                      <ModelIcon
                                        modelId={item.label}
                                        modelName={item.label}
                                        presetId={selectedAgentId}
                                      />
                                      <span className="whitespace-nowrap">{item.label}</span>
                                      {activeChild && (
                                        <span className="ml-auto max-w-24 truncate pl-2 text-xs text-muted-foreground">
                                          {activeChild.variantLabel}
                                        </span>
                                      )}
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuPortal>
                                      <DropdownMenuSubContent
                                        data-menu-kind="row-action"
                                        sideOffset={6}
                                        alignOffset={-5}
                                        className="z-51 w-max min-w-44 whitespace-nowrap"
                                      >
                                        {item.options.map(({ option: child, variantLabel }) => {
                                          const isChildSelected =
                                            model.currentValue === child.value;
                                          if (thoughtLevel && thoughtStops.length > 0) {
                                            return (
                                              <DropdownMenuSub key={child.value}>
                                                <DropdownMenuSubTrigger
                                                  title={child.description ?? undefined}
                                                  onClick={() => {
                                                    if (!isChildSelected) {
                                                      void applyConfigOption(model.id, child.value);
                                                    }
                                                    setOpenMenu(null);
                                                  }}
                                                  className={
                                                    isChildSelected
                                                      ? "group/model-sub [&>svg:last-child]:hidden data-[highlighted]:[&>svg:last-child]:block data-[state=open]:[&>svg:last-child]:block"
                                                      : undefined
                                                  }
                                                >
                                                  <ModelIcon
                                                    modelId={variantLabel}
                                                    modelName={variantLabel}
                                                    presetId={selectedAgentId}
                                                  />
                                                  <span className="flex items-center gap-1.5 pr-2 whitespace-nowrap">
                                                    <span
                                                      className={
                                                        isChildSelected
                                                          ? "font-medium text-foreground"
                                                          : undefined
                                                      }
                                                    >
                                                      {variantLabel}
                                                    </span>
                                                    {isChildSelected && currentThoughtOption && (
                                                      <span className="text-muted-foreground">
                                                        {formatThoughtLevelLabel(
                                                          currentThoughtOption,
                                                        )}
                                                      </span>
                                                    )}
                                                  </span>
                                                  {isChildSelected && (
                                                    <Check className="ml-auto size-3.5 shrink-0 group-data-[highlighted]/model-sub:hidden group-data-[state=open]/model-sub:hidden" />
                                                  )}
                                                </DropdownMenuSubTrigger>
                                                <DropdownMenuPortal>
                                                  <DropdownMenuSubContent
                                                    data-menu-kind="row-action"
                                                    sideOffset={6}
                                                    alignOffset={-5}
                                                    className="z-51 w-max min-w-24 whitespace-nowrap"
                                                  >
                                                    <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                                                      {t("coding.main.thoughtLevel")}
                                                    </DropdownMenuLabel>
                                                    {thoughtStops.map((stop) => {
                                                      const isEffortSelected =
                                                        isChildSelected &&
                                                        thoughtLevel.currentValue === stop.value;
                                                      return (
                                                        <DropdownMenuItem
                                                          key={stop.value}
                                                          disabled={updatingConfig}
                                                          onSelect={() =>
                                                            void applyModelAndThought(
                                                              child.value,
                                                              stop.value,
                                                            )
                                                          }
                                                          className="justify-between gap-4"
                                                        >
                                                          <span
                                                            className={
                                                              isEffortSelected
                                                                ? "font-medium text-foreground"
                                                                : undefined
                                                            }
                                                          >
                                                            {formatThoughtLevelLabel(stop)}
                                                          </span>
                                                          {isEffortSelected && (
                                                            <Check className="size-3.5 shrink-0" />
                                                          )}
                                                        </DropdownMenuItem>
                                                      );
                                                    })}
                                                  </DropdownMenuSubContent>
                                                </DropdownMenuPortal>
                                              </DropdownMenuSub>
                                            );
                                          }
                                          return (
                                            <DropdownMenuItem
                                              key={child.value}
                                              title={child.description ?? undefined}
                                              onSelect={() => {
                                                if (!isChildSelected) {
                                                  void applyConfigOption(model.id, child.value);
                                                }
                                              }}
                                            >
                                              <ModelIcon
                                                modelId={variantLabel}
                                                modelName={variantLabel}
                                                presetId={selectedAgentId}
                                              />
                                              <span className="flex-1 whitespace-nowrap">
                                                {variantLabel}
                                              </span>
                                              {isChildSelected && (
                                                <Check className="ml-3 size-3.5 shrink-0" />
                                              )}
                                            </DropdownMenuItem>
                                          );
                                        })}
                                      </DropdownMenuSubContent>
                                    </DropdownMenuPortal>
                                  </DropdownMenuSub>
                                );
                              })}
                              {groupIndex < modelGroups.length - 1 && <DropdownMenuSeparator />}
                            </DropdownMenuGroup>
                          ))}
                        </>
                      )}
                      {!model && thoughtLevel && thoughtStops.length > 0 && (
                        <>
                          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                            {t("coding.main.thoughtLevel")}
                          </DropdownMenuLabel>
                          {thoughtStops.map((stop) => {
                            const isEffortSelected = thoughtLevel.currentValue === stop.value;
                            return (
                              <DropdownMenuItem
                                key={stop.value}
                                disabled={updatingConfig}
                                onSelect={() => {
                                  if (!isEffortSelected) {
                                    void applyConfigOption(thoughtLevel.id, stop.value);
                                  }
                                }}
                                className="justify-between gap-6"
                              >
                                <span
                                  className={
                                    isEffortSelected ? "font-medium text-foreground" : undefined
                                  }
                                >
                                  {formatThoughtLevelLabel(stop)}
                                </span>
                                {isEffortSelected && <Check className="size-3.5 shrink-0" />}
                              </DropdownMenuItem>
                            );
                          })}
                        </>
                      )}
                      {(model || thoughtLevel) && extras.length > 0 && <DropdownMenuSeparator />}
                      {extras.map((option) =>
                        option.type === "boolean" ? (
                          <DropdownMenuCheckboxItem
                            key={option.id}
                            checked={option.currentValue}
                            title={option.description ?? undefined}
                            onCheckedChange={(checked) =>
                              void applyConfigOption(option.id, checked === true)
                            }
                          >
                            {option.name}
                          </DropdownMenuCheckboxItem>
                        ) : (
                          <DropdownMenuSub key={option.id}>
                            <DropdownMenuSubTrigger>
                              <span className="flex-1">{option.name}</span>
                              <span className="pl-3 text-muted-foreground">
                                {findCurrentSelectOption(option)?.name ?? option.currentValue}
                              </span>
                            </DropdownMenuSubTrigger>
                            <DropdownMenuPortal>
                              <DropdownMenuSubContent
                                data-menu-kind="row-action"
                                sideOffset={6}
                                alignOffset={-5}
                                className="z-51 w-max min-w-44 whitespace-nowrap"
                              >
                                <DropdownMenuRadioGroup
                                  value={option.currentValue}
                                  onValueChange={(value) =>
                                    void applyConfigOption(option.id, value)
                                  }
                                >
                                  {groupSelectOptions(option.options).flatMap((group) =>
                                    group.options.map((entry) => (
                                      <DropdownMenuRadioItem
                                        key={entry.value}
                                        value={entry.value}
                                        title={entry.description ?? undefined}
                                      >
                                        {entry.name}
                                      </DropdownMenuRadioItem>
                                    )),
                                  )}
                                </DropdownMenuRadioGroup>
                              </DropdownMenuSubContent>
                            </DropdownMenuPortal>
                          </DropdownMenuSub>
                        ),
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                {mode && (
                  <DropdownMenu
                    modal={false}
                    open={openMenu === "mode"}
                    onOpenChange={handleMenuOpenChange("mode")}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={
                          settingsDisabled || Boolean(syncing) || (!sessionId && !canCreateDraft)
                        }
                        aria-label={t("coding.main.modeAria", {
                          mode: currentModeFormatted?.label ?? mode.currentValue,
                        })}
                      >
                        {currentModeFormatted?.label ?? mode.currentValue}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="start"
                      data-menu-kind="row-action"
                      className="w-72 min-w-0 max-w-(--radix-dropdown-menu-content-available-width) p-1.5"
                    >
                      <DropdownMenuLabel className="px-2 text-muted-foreground">
                        {t("coding.main.modeMenuLabel")}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={mode.currentValue}
                        onValueChange={(value) => void applyMode(value)}
                      >
                        {modeOptions.flatMap((group) =>
                          group.options.map((entry) => {
                            const formatted = formatModeOption(entry);
                            return (
                              <DropdownMenuRadioItem
                                key={entry.value}
                                value={entry.value}
                                className="gap-2 px-2 py-1.5 pr-8"
                              >
                                <span className="flex min-w-0 flex-col">
                                  <span className="font-medium">{formatted.label}</span>
                                  {formatted.description && (
                                    <span
                                      title={formatted.description}
                                      className="truncate text-xs text-muted-foreground"
                                    >
                                      {formatted.description}
                                    </span>
                                  )}
                                </span>
                              </DropdownMenuRadioItem>
                            );
                          }),
                        )}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                <Popover open={usageOpen} onOpenChange={setUsageOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="ml-auto"
                      aria-label={contextLabel}
                      title={contextLabel}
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
                            className={usageStroke(contextPercent)}
                          />
                        )}
                      </svg>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    side="top"
                    align="end"
                    aria-label={t("coding.main.contextPopoverAria")}
                    className="w-80 p-3.5"
                  >
                    <CodingContextPopoverCard
                      key={sessionId ?? "draft"}
                      breakdown={contextBreakdown}
                      budgetLoading={budgetLoading}
                      budgetError={budgetError}
                      onRetryBudget={() => setBudgetNonce((n) => n + 1)}
                      onOpenContextBudget={
                        onOpenContextBudget
                          ? () => {
                              setUsageOpen(false);
                              onOpenContextBudget();
                            }
                          : undefined
                      }
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <CodingStatusDialog
                open={statusOpen}
                onOpenChange={setStatusOpen}
                rows={[
                  ["Agent", agentName],
                  [t("coding.main.status.project"), project ?? t("coding.main.noProject")],
                  ...(currentBranch
                    ? ([[t("coding.main.status.branch"), currentBranch]] as [string, string][])
                    : []),
                  [t("coding.main.model"), currentModelOption?.name ?? "—"],
                  [
                    t("coding.main.thoughtLevel"),
                    currentThoughtOption ? formatThoughtLevelLabel(currentThoughtOption) : "—",
                  ],
                  [t("coding.main.status.mode"), currentModeFormatted?.label ?? "—"],
                  [
                    t("coding.main.status.context"),
                    usage
                      ? `${usage.used.toLocaleString(intlLocale)} / ${usage.size.toLocaleString(intlLocale)} tokens`
                      : t("coding.main.status.noData"),
                  ],
                  ...resolvedLocalMcps.map((mcp): [string, string] => [
                    `${mcp.label} MCP`,
                    t("coding.main.status.mcpState", {
                      server: mcp.server,
                      state: mcp.running
                        ? t("coding.sessionPanel.mcpConnected")
                        : t("coding.sessionPanel.mcpNotStarted"),
                    }),
                  ]),
                ]}
              />
            </div>
          </div>
        </footer>
      )}
    </section>
  );
}
