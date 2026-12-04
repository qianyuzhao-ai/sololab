import type {
  AgentApi,
  AgentCapabilities,
  AgentMcpStatus,
  AgentPresetId,
  AgentPromptInput,
  AttachmentKind,
  AvailableCommand,
  PageSearchHit,
  PendingPermission,
  RequestPermissionOutcome,
  SessionConfigOption,
  SessionModeState,
  UsageDailyPoint,
} from "@sololab/desktop/api";
import { useNavigate } from "@tanstack/react-router";
import {
  Folder,
  FolderOpen,
  Loader2,
  MessageSquare,
  Mic,
  Minimize2,
  Paperclip,
  Plus,
  Settings,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Composer } from "../../components/composer.tsx";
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
import { Slider } from "../../components/ui/slider.tsx";
import { UsageHeatmap } from "../../components/usage-heatmap.tsx";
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
  type CodingMention,
  filterMentionEntries,
  findActiveMentionQuery,
  formatMentionsPromptBlock,
  type MentionMenuEntry,
  mentionEntryToModel,
  mentionKey,
  removeMentionQueryFromDraft,
} from "../../lib/coding/agent-mentions.ts";
import type { QueuedPrompt } from "../../lib/coding/agent-queue.ts";
import {
  AGENT_INIT_PROMPT,
  agentSlashText,
  filterAgentSlash,
  type LocalSlashCommand,
  localSlashUnavailable,
  parseLocalSlash,
} from "../../lib/coding/agent-slash.ts";
import {
  clearComposerDraft,
  readComposerDraft,
  writeComposerDraft,
} from "../../lib/coding/composer-drafts.ts";
import { composerPlaceholder } from "../../lib/coding/composer-placeholder.ts";
import { buildContextUsageDetails, formatTokenDelta } from "../../lib/coding/context-usage.ts";
import { resolveLocalMcps } from "../../lib/coding/local-mcps.ts";
import {
  attachmentRequests,
  composerRequests,
  mentionRequests,
} from "../../lib/coding/panel-requests.ts";
import type { AgentSessionState } from "../../lib/coding/session-reducer.ts";
import { isAgentAuthRequiredError } from "../../lib/coding/use-agent.tsx";
import { useFileDrop } from "../../lib/coding/use-file-drop.ts";
import { droppedAttachments, pickAttachments as pickAttachmentPaths } from "../../lib/desktop.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { usePreferences } from "../../lib/preferences.ts";
import { formatTokens } from "../../lib/usage-format.ts";
import { useVoiceInput } from "../../lib/voice/use-voice-input.ts";
import { collectNoteLinkTargets, type NoteLinkTarget } from "../notes/note-link.tsx";
import { ApprovalCard } from "./coding-approval.tsx";
import { CodingAttachmentCard } from "./coding-attachment-card.tsx";
import { CodingBranchPicker } from "./coding-branch-picker.tsx";
import { CodingMentionCard, mentionDisplayMeta } from "./coding-mention-card.tsx";
import { CodingMentionMenu } from "./coding-mention-menu.tsx";
import { CodingStatusDialog } from "./coding-slash-dialogs.tsx";
import { CodingSlashMenu, type SlashEntry, slashEntries } from "./coding-slash-menu.tsx";
import { CodingTimeline, UserAttachment } from "./coding-timeline.tsx";
import { CodingTurnNav, extractTurnNavItems } from "./coding-turn-nav.tsx";
import { projectName } from "./project-picker.tsx";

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

function usageBarTone(percent: number): string {
  if (percent >= 90) return "bg-destructive";
  if (percent >= 80) return "bg-amber-500";
  return "bg-foreground/80";
}

function usageTextTone(percent: number): string {
  if (percent >= 90) return "text-red-600 dark:text-red-400";
  if (percent >= 80) return "text-amber-600 dark:text-amber-400";
  return "text-foreground";
}

type ThoughtLevelTheme = {
  text: string;
  range: string;
};

const THOUGHT_THEMES: Record<string, ThoughtLevelTheme> = {
  none: {
    text: "text-muted-foreground",
    range: "[&_[data-slot=slider-range]]:bg-muted-foreground/30",
  },
  minimal: {
    text: "text-lime-600 dark:text-lime-300",
    range:
      "[&_[data-slot=slider-range]]:bg-lime-400/75 dark:[&_[data-slot=slider-range]]:bg-lime-300/75",
  },
  low: {
    text: "text-emerald-600 dark:text-emerald-400",
    range:
      "[&_[data-slot=slider-range]]:bg-emerald-400/75 dark:[&_[data-slot=slider-range]]:bg-emerald-400/75",
  },
  medium: {
    text: "text-amber-600 dark:text-amber-300",
    range:
      "[&_[data-slot=slider-range]]:bg-amber-400/80 dark:[&_[data-slot=slider-range]]:bg-amber-400/75",
  },
  high: {
    text: "text-orange-600 dark:text-orange-400",
    range:
      "[&_[data-slot=slider-range]]:bg-orange-400/85 dark:[&_[data-slot=slider-range]]:bg-orange-400/80",
  },
  xhigh: {
    text: "text-rose-600 dark:text-rose-400",
    range:
      "[&_[data-slot=slider-range]]:bg-rose-500/80 dark:[&_[data-slot=slider-range]]:bg-rose-400/80",
  },
  max: {
    text: "text-rose-600 dark:text-rose-400",
    range:
      "[&_[data-slot=slider-range]]:bg-rose-500/80 dark:[&_[data-slot=slider-range]]:bg-rose-400/80",
  },
  ultra: {
    text: "text-fuchsia-600 dark:text-fuchsia-400",
    range:
      "[&_[data-slot=slider-range]]:bg-fuchsia-500/80 dark:[&_[data-slot=slider-range]]:bg-fuchsia-400/80",
  },
};

function thoughtLevelTheme(
  value: string | undefined,
  index: number,
  total: number,
): ThoughtLevelTheme {
  const known = value ? THOUGHT_THEMES[value.toLowerCase()] : undefined;
  if (known) return known;
  if (total <= 1) return THOUGHT_THEMES.medium as ThoughtLevelTheme;
  const ratio = index / (total - 1);
  if (ratio <= 0.25) return THOUGHT_THEMES.low as ThoughtLevelTheme;
  if (ratio <= 0.55) return THOUGHT_THEMES.medium as ThoughtLevelTheme;
  if (ratio <= 0.85) return THOUGHT_THEMES.high as ThoughtLevelTheme;
  return THOUGHT_THEMES.xhigh as ThoughtLevelTheme;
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
  project?: string;
  projectMenuDisabled: boolean;
  projects?: string[];
  onSelectProject: (project: string | null) => void;
  onChooseProject: () => void;
  sessionId?: string;
  sessionPresetId?: AgentPresetId;
  sessionState?: AgentSessionState;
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
  onRemoveQueuedPrompt: (id: string) => void;
  onRetryQueuedPrompt: (id: string) => void;
  onSendPrompt: (blocks: AgentPromptInput[]) => Promise<boolean>;
  onConfigOptionsUpdated: (sessionId: string, configOptions: SessionConfigOption[]) => void;
  onModeUpdated: (sessionId: string, modeId: string) => void;
  onAuthRequired: (message: string) => void;
  onSlashAction: (action: "new" | "fork" | "diff") => Promise<void>;
  canCreateDraft: boolean;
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
  project,
  projectMenuDisabled,
  projects = [],
  onSelectProject,
  onChooseProject,
  sessionId,
  sessionPresetId,
  sessionState,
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
  onRemoveQueuedPrompt,
  onRetryQueuedPrompt,
  onSendPrompt,
  onConfigOptionsUpdated,
  onModeUpdated,
  onAuthRequired,
  onSlashAction,
  canCreateDraft,
}: CodingMainProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const preferences = usePreferences();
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
  const [mentions, setMentions] = useState<CodingMention[]>(
    () => readComposerDraft(draftKey).mentions ?? [],
  );

  useEffect(() => {
    writeComposerDraft(draftKey, { text: draft, attachments, mentions });
  }, [draftKey, draft, attachments, mentions]);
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
  const cursorPosRef = useRef(cursorPos);
  cursorPosRef.current = cursorPos;

  const voice = useVoiceInput({
    getDraftSnapshot: () => ({ text: draftRef.current, cursor: cursorPosRef.current }),
    applyDraft: (nextText, nextCursor) => {
      setDraft(nextText);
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
  const [currentBranch, setCurrentBranch] = useState<string | null>(null);
  const [slidingThoughtIndex, setSlidingThoughtIndex] = useState<number | null>(null);
  const [heatmapDaily, setHeatmapDaily] = useState<UsageDailyPoint[]>([]);
  const isNewChat = !sessionId && canCreateDraft;

  useEffect(() => {
    if (!isDesktop || !isNewChat) return;
    let active = true;
    const loadHeatmap = () => {
      void desktop()
        .usage.summary("all")
        .then((summary) => {
          if (active) setHeatmapDaily(summary.daily);
        })
        .catch(() => {});
    };
    loadHeatmap();
    const off = desktop().usage.onEvent((event) => {
      if (event.kind === "recordAdded") loadHeatmap();
    });
    return () => {
      active = false;
      off();
    };
  }, [isNewChat]);
  const handleMenuOpenChange =
    (menu: "project" | "branch" | "agent" | "model" | "mode") => (open: boolean) => {
      setOpenMenu((current) => (open ? menu : current === menu ? null : current));
    };
  const [usageOpen, setUsageOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const sendLock = useRef(false);
  const stopLock = useRef(false);
  const { scrollToEnd } = useMessageScroller();

  const turns = sessionState?.turns ?? [];
  const activeTurn = turns.filter((turn) => turn.status === "inProgress").at(-1);
  const canFork = Boolean(capabilities?.sessionCapabilities?.fork);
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
  const contextDetails = useMemo(() => buildContextUsageDetails(sessionState), [sessionState]);
  const supportsCompact = useMemo(
    () =>
      Boolean(
        sessionState?.availableCommands.some((command) => command.name.toLowerCase() === "compact"),
      ),
    [sessionState?.availableCommands],
  );
  const contextPercent =
    usage && usage.size > 0 ? clampPercent((usage.used / usage.size) * 100) : undefined;
  const contextLabel =
    contextPercent === undefined
      ? "上下文用量暂无数据"
      : `上下文已用 ${contextPercent}%（${usage?.used.toLocaleString()} / ${usage?.size.toLocaleString()} tokens）`;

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
        onAuthRequired(err instanceof Error ? err.message : "需要先登录本机 CLI");
        return;
      }
      setActionError(`切换设置失败：${err instanceof Error ? err.message : String(err)}`);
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
        onAuthRequired(err instanceof Error ? err.message : "需要先登录本机 CLI");
        return;
      }
      setActionError(`切换模式失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdatingConfig(false);
    }
  }

  // ---- / 命令面板与 @ 本地 MCP 面板 ----
  const slashOpen = agentSlashText(draft) !== undefined && !slashDismissed && hasComposer;
  const effectiveAvailableCommands = sessionState?.availableCommands?.length
    ? sessionState.availableCommands
    : (draftAvailableCommands ?? []);
  const slashFiltered = filterAgentSlash(draft, effectiveAvailableCommands, { canFork });
  const slashList = slashOpen
    ? slashEntries(slashFiltered.core, slashFiltered.local, slashFiltered.skills, (command) =>
        localSlashUnavailable(command, {
          running: Boolean(activeTurn),
          hasProject: Boolean(project),
          hasSession: Boolean(sessionId),
          canFork,
        }),
      )
    : [];
  const slashUsable = slashList.filter((entry) => entry.kind === "agent" || !entry.unavailable);
  const slashCurrent =
    slashList.find((entry) => entry.key === slashSelected) ?? slashUsable[0] ?? slashList[0];

  const mentionMatch = useMemo(
    () => (!slashOpen && hasComposer ? findActiveMentionQuery(draft, cursorPos) : undefined),
    [slashOpen, hasComposer, draft, cursorPos],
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

  function changeDraft(value: string, selectionStart?: number | null) {
    voice.notifyManualEdit();
    voice.clearError();
    if (!slashOpen) setSlashSelected(undefined);
    if (!mentionOpen) setMentionSelected(undefined);
    setDraft(value);
    setCursorPos(selectionStart ?? value.length);
    setSlashDismissed(false);
    setMentionDismissed(false);
    setNotice(undefined);
  }

  function handleCursorChange(selectionStart: number | null) {
    if (selectionStart === null) return;
    setCursorPos((prev) => {
      if (prev !== selectionStart) setMentionDismissed(false);
      return selectionStart;
    });
  }

  function addMention(item: CodingMention) {
    const key = mentionKey(item);
    setMentions((current) =>
      current.some((existing) => mentionKey(existing) === key) ? current : [...current, item],
    );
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
    addMention(mentionEntryToModel(entry));
    if (mentionMatch) {
      const next = removeMentionQueryFromDraft(draft, mentionMatch);
      setDraft(next.text);
      setCursorPos(next.cursor);
      setComposerCursorOffset(next.cursor);
    } else {
      setComposerCursorOffset(undefined);
    }
    setMentionSelected(undefined);
    setMentionDismissed(false);
    setNotice(undefined);
    setComposerFocus((value) => value + 1);
  }

  function mentionKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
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

  function inputKeyDownBefore(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (slashKeyDown(event)) return true;
    return mentionKeyDown(event);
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
      if (slashCurrent.kind === "agent") {
        changeDraft(`/${slashCurrent.command.name}${slashCurrent.command.input ? " " : ""}`);
      } else {
        const { command } = slashCurrent;
        changeDraft(`/${command.name}${command.argument ? " " : ""}`);
      }
    } else if (event.key === "Enter" && !event.shiftKey && slashCurrent) {
      pickSlash(slashCurrent);
    } else return false;
    return true;
  }

  function pickSlash(entry: SlashEntry) {
    if (entry.kind === "agent") {
      const text = agentSlashText(draft)?.trim() ?? "";
      const hasArg = text.toLowerCase().startsWith(`${entry.command.name.toLowerCase()} `);
      if (entry.command.input && !hasArg) {
        changeDraft(`/${entry.command.name} `);
        return;
      }
      const promptText = hasArg ? `/${text}` : `/${entry.command.name}`;
      changeDraft("");
      void send([{ type: "text", text: promptText }]);
      return;
    }
    const { command } = entry;
    if (entry.unavailable) {
      setNotice(`/${command.name}：${entry.unavailable}`);
      return;
    }
    const parsed = parseLocalSlash(draft);
    const argument = parsed?.command.id === command.id ? parsed.argument : "";
    if (command.argument?.required && !argument) {
      changeDraft(`/${command.name} `);
      return;
    }
    void runLocalSlash(command);
  }

  async function runLocalSlash(command: LocalSlashCommand) {
    setActionError(undefined);
    setNotice(undefined);
    changeDraft("");
    try {
      switch (command.id) {
        case "new":
        case "fork":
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
        `/${command.name} 没能完成：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // 浏览器「发给 AI」：填进输入框，由人确认再发。
  // 输入框未显示时不消费消息，让外层工作台自动打开新聊天草稿后再由新挂载的输入框接走。
  useEffect(() => {
    if (!hasComposer) return;
    return composerRequests.subscribe((request) => {
      if (!request.text) return false;
      if (request.project !== undefined && request.project !== project) return false;
      setDraft((current) => {
        const next = current.trim() ? `${current.trimEnd()}\n\n${request.text}` : request.text;
        setCursorPos(next.length);
        return next;
      });
      setComposerCursorOffset(undefined);
      setComposerFocus((value) => value + 1);
      return true;
    });
  }, [hasComposer, project]);

  // 右侧笔记「引用到对话」：把页面作为 @ 标签挂到输入框上方。
  useEffect(() => {
    if (!hasComposer) return;
    return mentionRequests.subscribe((mention) => {
      const key = mentionKey(mention);
      setMentions((current) =>
        current.some((existing) => mentionKey(existing) === key) ? current : [...current, mention],
      );
      setComposerCursorOffset(undefined);
      setComposerFocus((value) => value + 1);
      return true;
    });
  }, [hasComposer]);

  // 文件树右键「作为上下文附加」：只收当前项目的。
  useEffect(() => {
    if (!hasComposer) return;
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
  }, [hasComposer, project]);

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
      setActionError(`无法添加拖入的附件：${err instanceof Error ? err.message : String(err)}`);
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
      setActionError("无法打开文件和文件夹选择器，请重试。");
    }
  }

  async function send(
    editedInput?: AgentPromptInput[],
    followUpMode?: "queue" | "steer",
  ): Promise<boolean> {
    const text = draft.trim();
    if (
      (!editedInput && !text && !attachments.length && !mentions.length) ||
      !hasComposer ||
      loading ||
      loadError ||
      sendLock.current ||
      (editedInput && activeTurn)
    ) {
      return false;
    }

    const blocks: AgentPromptInput[] = editedInput ? [...editedInput] : [];
    if (!editedInput) {
      if (text) blocks.push({ type: "text", text });
      if (mentions.length > 0) {
        blocks.push({ type: "text", text: formatMentionsPromptBlock(mentions) });
      }
      const fileRefs = attachments.filter(({ kind }) => kind !== "image" || !supportsImage);
      if (fileRefs.length) {
        blocks.push({
          type: "text",
          text: `本地文件和文件夹：\n${fileRefs.map(({ path }) => JSON.stringify(path)).join("\n")}`,
        });
      }
      if (supportsImage) {
        for (const { path, kind } of attachments) {
          if (kind === "image") blocks.push({ type: "localImage", path });
        }
      }
    }

    const firstMentionTitle = mentions[0] ? mentionDisplayMeta(mentions[0]).title : undefined;

    // 模型正在回复时，按排队（等待当前轮结束）或插话（取消当前轮并插队发送）处理。
    if (activeTurn && sessionId) {
      const entry = {
        id: crypto.randomUUID(),
        sessionId,
        label: text || firstMentionTitle || attachments[0]?.name || "附件",
        prompt: blocks,
      };
      const mode = followUpMode ?? preferences.codingFollowUp;
      if (!editedInput) {
        clearComposerDraft(draftKey);
        setDraft((value) => (value === draft ? "" : value));
        setAttachments((current) => current.filter((item) => !attachments.includes(item)));
        setMentions((current) => current.filter((item) => !mentions.includes(item)));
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
        setDraft((value) => (value === draft ? "" : value));
        setAttachments((current) => current.filter((item) => !attachments.includes(item)));
        setMentions((current) => current.filter((item) => !mentions.includes(item)));
      }
      stickToBottom.current = true;
      scrollToEnd({ behavior: "auto" });
      return true;
    } catch (err) {
      if (isAgentAuthRequiredError(err)) {
        onAuthRequired(err instanceof Error ? err.message : "需要先登录本机 CLI");
        return false;
      }
      setActionError(err instanceof Error ? err.message : "发送失败，请重试。");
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
      setActionError("无法停止，请重试。");
    } finally {
      stopLock.current = false;
    }
  }

  const attachmentContent = (mentions.length > 0 || attachments.length > 0) && (
    <ul
      aria-label="附件"
      className="flex w-full flex-nowrap items-end gap-2 overflow-x-auto overflow-y-hidden py-1"
    >
      {mentions.map((mention) => {
        const key = mentionKey(mention);
        return (
          <li key={key} className="max-w-full shrink-0">
            <CodingMentionCard
              mention={mention}
              disabled={sending}
              onRemove={() =>
                setMentions((current) => current.filter((item) => mentionKey(item) !== key))
              }
            />
          </li>
        );
      })}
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
  const currentThoughtIndex = useMemo(() => {
    if (!thoughtLevel || thoughtStops.length === 0) return 0;
    const found = thoughtStops.findIndex((entry) => entry.value === thoughtLevel.currentValue);
    return Math.max(found, 0);
  }, [thoughtLevel, thoughtStops]);
  const clampedSlidingIndex =
    slidingThoughtIndex !== null && slidingThoughtIndex < thoughtStops.length
      ? slidingThoughtIndex
      : null;
  const displayedThoughtIndex = clampedSlidingIndex ?? currentThoughtIndex;
  const displayedThoughtOption = thoughtStops[displayedThoughtIndex] ?? currentThoughtOption;
  const activeThoughtTheme = thoughtLevelTheme(
    displayedThoughtOption?.value,
    displayedThoughtIndex,
    thoughtStops.length,
  );
  const modeOptions = mode ? groupSelectOptions(mode.options) : [];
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
        <CodingTurnNav items={turnNavItems} viewportRef={viewportRef} onSelect={jumpToTurn} />
        <MessageScrollerViewport
          ref={viewportRef}
          aria-label="Coding 对话"
          className="coding-message-viewport"
          onWheel={releaseStick}
          onKeyDown={releaseStick}
          onScroll={updateStick}
        >
          <MessageScrollerContent className="mx-auto max-w-190 px-5 pt-6 pb-[calc(var(--composer-height,0px)+var(--spacing)*16)]">
            {(restoring || loading) && turns.length === 0 ? (
              <p role="status" className="text-sm text-muted-foreground">
                {restoring ? "正在恢复上次打开的会话…" : "正在读取对话…"}
              </p>
            ) : loadError ? (
              <div className="flex flex-col items-start gap-2">
                <p role="alert" className="break-words text-sm text-destructive">
                  {loadError}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {onRetryLoad && (
                    <Button variant="outline" size="sm" onClick={onRetryLoad}>
                      重试
                    </Button>
                  )}
                  {onDeleteSession && (
                    <Button variant="ghost" size="sm" onClick={onDeleteSession}>
                      删除对话
                    </Button>
                  )}
                </div>
              </div>
            ) : turns.length ? (
              turns.map((turn, turnIndex) => {
                const isLastTurn = turnIndex === turns.length - 1;
                const turnApprovals = isLastTurn ? approvals : [];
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
                      onBranch={
                        sessionId && canFork && isLastTurn && turn.status !== "inProgress"
                          ? () => void onSlashAction("fork")
                          : undefined
                      }
                    />
                    {turn === activeTurn && (
                      <p
                        role="status"
                        className="mt-3 flex w-fit items-center gap-2 text-sm text-muted-foreground"
                      >
                        {approvals.length ? (
                          "等待审批"
                        ) : (
                          <>
                            <SoloLabMascot animated className="size-5 shrink-0" />
                            <span className="shimmer motion-reduce:shimmer-none">模型回复中</span>
                          </>
                        )}
                      </p>
                    )}
                    {turn.status === "cancelled" && (
                      <p className="mt-2 text-xs text-muted-foreground">已停止</p>
                    )}
                    {turn.status === "failed" && (
                      <p role="alert" className="mt-2 break-words text-sm text-destructive">
                        {turn.error ?? "这轮对话失败了。"}
                      </p>
                    )}
                  </MessageScrollerItem>
                );
              })
            ) : isNewChat ? (
              isDesktop ? (
                <div className="mx-auto mt-8 w-full max-w-180">
                  <UsageHeatmap daily={heatmapDaily} weeks={36} variant="compact" />
                </div>
              ) : null
            ) : (
              <div className="m-auto flex max-w-80 flex-col items-center gap-2 text-center">
                <span className="mb-2 grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
                  {sessionId ? (
                    <Terminal className="size-5" />
                  ) : (
                    <MessageSquare className="size-5" />
                  )}
                </span>
                <h3 className="text-lg font-semibold">
                  {sessionId
                    ? sessionState?.emptyHistory
                      ? "没有可重放的历史消息"
                      : "从第一条消息开始"
                    : project
                      ? "打开一个会话"
                      : "打开一个项目"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {sessionId
                    ? sessionState?.emptyHistory
                      ? "这条会话记录可能来自旧版外部导入或尚未产生对话。你可以直接发消息继续，或在左侧菜单归档或删除它。"
                      : "对话和执行记录会显示在这里。"
                    : project
                      ? "从左侧选择已有会话，或新建会话。"
                      : "从左侧选择本地目录，开始一个 Coding 会话。"}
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
          aria-label="回到最新消息"
          className="data-[direction=end]:bottom-[calc(var(--composer-height,0px)+var(--spacing)*4)]"
        />
      </MessageScroller>

      {hasComposer && (
        <footer
          ref={footerRef}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center"
        >
          <div className="pointer-events-auto w-full max-w-190 bg-background px-5 pt-3 pb-4">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-8 mx-auto h-8 max-w-190 bg-linear-to-t from-background to-transparent"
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
              {voice.status !== "idle" && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                >
                  <span className="flex items-center gap-1.5">
                    {voice.status === "recording" && (
                      <span
                        aria-hidden="true"
                        className="inline-block size-2 animate-pulse rounded-full bg-destructive"
                      />
                    )}
                    {voice.status === "recording"
                      ? `正在录音 ${Math.floor(voice.elapsedSeconds / 60)}:${String(voice.elapsedSeconds % 60).padStart(2, "0")} · 再次点击麦克风结束，Esc 取消`
                      : voice.status === "transcribing"
                        ? "正在识别语音…"
                        : "正在整理口述、去掉口水词…"}
                  </span>
                  <Button type="button" size="xs" variant="ghost" onClick={() => voice.cancel()}>
                    取消
                  </Button>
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
                            to: "/settings/voice",
                            state: { settingsReturnTo: "/" },
                          });
                        }}
                      >
                        去配置
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="关闭语音提示"
                      onClick={() => voice.clearError()}
                    >
                      <X />
                    </Button>
                  </div>
                </div>
              )}
              {queuedPrompts.length > 0 && (
                <ul aria-label="排队消息" className="max-h-32 overflow-y-auto">
                  {queuedPrompts.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
                    >
                      <span className="shrink-0">
                        {entry.status === "failed"
                          ? "发送失败"
                          : entry.status === "sending"
                            ? "发送中"
                            : entry.priority === "steer"
                              ? "插话中"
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
                          onClick={() => onRetryQueuedPrompt(entry.id)}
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
                        onClick={() => onRemoveQueuedPrompt(entry.id)}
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
                    value={draft}
                    pendingRange={voice.pendingRange}
                    focusKey={composerFocus}
                    cursorOffset={composerCursorOffset}
                    onChange={changeDraft}
                    onCursorChange={handleCursorChange}
                    onSend={() => void send(undefined, preferences.codingFollowUp)}
                    onAlternateSend={() =>
                      void send(
                        undefined,
                        preferences.codingFollowUp === "queue" ? "steer" : "queue",
                      )
                    }
                    onStop={() => void stop()}
                    generating={Boolean(activeTurn)}
                    allowSteer={Boolean(sessionId)}
                    sendLabel={
                      activeTurn
                        ? preferences.codingFollowUp === "queue"
                          ? "排队"
                          : "插话"
                        : "发送"
                    }
                    sendPending={sending}
                    disabled={Boolean(loading) || Boolean(loadError)}
                    variant="coding"
                    hasAttachments={attachments.length > 0 || mentions.length > 0}
                    leadingAction={
                      <PopoverTrigger asChild>
                        <InputGroupButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="添加附件"
                          title="添加附件"
                          disabled={sending || Boolean(loading) || Boolean(loadError)}
                        >
                          <Plus />
                        </InputGroupButton>
                      </PopoverTrigger>
                    }
                    trailingAction={(focusInput) => (
                      <InputGroupButton
                        type="button"
                        variant={voice.status === "recording" ? "destructive" : "ghost"}
                        size="icon-sm"
                        className={voice.status === "recording" ? "rounded-full" : undefined}
                        aria-label={
                          voice.status === "recording"
                            ? "停止录音并转文字"
                            : voice.status === "idle"
                              ? "语音输入"
                              : "取消语音处理"
                        }
                        title={
                          voice.status === "recording"
                            ? "停止录音并转文字"
                            : voice.status === "idle"
                              ? "语音输入（中英混合，自动去口水词）"
                              : "正在处理语音，点击取消"
                        }
                        aria-pressed={voice.status !== "idle"}
                        disabled={Boolean(loading) || Boolean(loadError)}
                        onClick={() => {
                          voice.toggle();
                          focusInput();
                        }}
                      >
                        {voice.status === "recording" ? (
                          <Square className="size-3" aria-hidden="true" fill="currentColor" />
                        ) : voice.status === "transcribing" || voice.status === "polishing" ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Mic aria-hidden="true" />
                        )}
                      </InputGroupButton>
                    )}
                    placeholder={composerPlaceholder({
                      running: Boolean(activeTurn),
                      hasConversation: turns.length > 0 || Boolean(sessionId),
                      followUp: preferences.codingFollowUp,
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
                <div className="mr-auto flex min-w-0 max-w-full items-center gap-1">
                  <DropdownMenu
                    modal={false}
                    open={openMenu === "project"}
                    onOpenChange={handleMenuOpenChange("project")}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-w-0 max-w-48"
                        disabled={projectMenuDisabled || sending}
                        title={project}
                        aria-label={`聊天项目，${project ? projectName(project) : "无项目"}`}
                      >
                        <Folder aria-hidden="true" />
                        <span className="truncate">
                          {project ? projectName(project) : "无项目"}
                        </span>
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

                  {isDesktop && project && (
                    <CodingBranchPicker
                      project={project}
                      open={openMenu === "branch"}
                      onOpenChange={handleMenuOpenChange("branch")}
                      disabled={projectMenuDisabled || sending || Boolean(activeTurn)}
                      activeTurnRunning={Boolean(activeTurn)}
                      onBranchChange={setCurrentBranch}
                      onError={setActionError}
                    />
                  )}
                </div>

                {agentOptions && agentOptions.length > 0 && (
                  <DropdownMenu
                    modal={false}
                    open={openMenu === "agent"}
                    onOpenChange={handleMenuOpenChange("agent")}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={settingsDisabled || Boolean(syncing)}
                        title={
                          sessionId
                            ? `当前会话使用 ${agentOptions.find((a) => a.id === selectedAgentId)?.name ?? agentName}（新建聊天时可切换）`
                            : "切换或管理 Agent"
                        }
                        aria-label={`Agent，当前 ${agentOptions.find((a) => a.id === selectedAgentId)?.name ?? agentName}`}
                      >
                        <AgentIcon presetId={selectedAgentId} />
                        <span className="max-w-32 truncate">
                          {agentOptions.find((a) => a.id === selectedAgentId)?.name ?? agentName}
                        </span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start" className="w-max min-w-40">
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
                            管理 Agent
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
                        aria-label={`模型和思考等级，${currentModelOption?.name ?? "模型"}${currentThoughtOption ? `，${formatThoughtLevelLabel(currentThoughtOption)}` : ""}`}
                      >
                        {model && (
                          <ModelIcon
                            modelId={model.currentValue}
                            modelName={currentModelOption?.name}
                            presetId={selectedAgentId}
                          />
                        )}
                        <span className="max-w-44 truncate">
                          {currentModelOption?.name ?? model?.name ?? "模型"}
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
                      align="end"
                      className="max-h-96 min-w-48 overflow-y-auto"
                    >
                      {model && (
                        <DropdownMenuRadioGroup
                          value={model.currentValue}
                          onValueChange={(value) => void applyConfigOption(model.id, value)}
                        >
                          {modelGroups.map((group, groupIndex) => (
                            <DropdownMenuGroup key={group.group ?? `group-${groupIndex}`}>
                              {group.label && (
                                <DropdownMenuLabel className="text-xs text-muted-foreground">
                                  {group.label}
                                </DropdownMenuLabel>
                              )}
                              {collapseModelMenuEntries(group.options).map((item) => {
                                if (item.kind === "option") {
                                  const entry = item.option;
                                  return (
                                    <DropdownMenuRadioItem
                                      key={entry.value}
                                      value={entry.value}
                                      title={entry.description ?? undefined}
                                      onSelect={(event) => event.preventDefault()}
                                    >
                                      <ModelIcon
                                        modelId={entry.value}
                                        modelName={entry.name}
                                        presetId={selectedAgentId}
                                      />
                                      <span>{entry.name}</span>
                                    </DropdownMenuRadioItem>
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
                                      <span>{item.label}</span>
                                      {activeChild && (
                                        <span className="ml-auto max-w-24 truncate pl-2 text-xs text-muted-foreground">
                                          {activeChild.variantLabel}
                                        </span>
                                      )}
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent className="min-w-44">
                                      <DropdownMenuRadioGroup
                                        value={model.currentValue}
                                        onValueChange={(value) =>
                                          void applyConfigOption(model.id, value)
                                        }
                                      >
                                        {item.options.map(({ option: child, variantLabel }) => (
                                          <DropdownMenuRadioItem
                                            key={child.value}
                                            value={child.value}
                                            title={child.description ?? undefined}
                                            onSelect={(event) => event.preventDefault()}
                                          >
                                            <ModelIcon
                                              modelId={variantLabel}
                                              modelName={variantLabel}
                                              presetId={selectedAgentId}
                                            />
                                            <span>{variantLabel}</span>
                                          </DropdownMenuRadioItem>
                                        ))}
                                      </DropdownMenuRadioGroup>
                                    </DropdownMenuSubContent>
                                  </DropdownMenuSub>
                                );
                              })}
                              {groupIndex < modelGroups.length - 1 && <DropdownMenuSeparator />}
                            </DropdownMenuGroup>
                          ))}
                        </DropdownMenuRadioGroup>
                      )}
                      {model && (thoughtLevel || extras.length > 0) && <DropdownMenuSeparator />}
                      {thoughtLevel && thoughtStops.length > 0 && (
                        <div className="flex flex-col gap-2.5 px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-muted-foreground">思考强度</span>
                            {displayedThoughtOption && (
                              <span
                                className={`font-medium transition-colors duration-200 ${activeThoughtTheme.text}`}
                              >
                                {formatThoughtLevelLabel(displayedThoughtOption)}
                              </span>
                            )}
                          </div>
                          {thoughtStops.length > 1 && (
                            <div className="relative flex items-center">
                              <Slider
                                aria-label="思考强度"
                                min={0}
                                max={thoughtStops.length - 1}
                                step={1}
                                disabled={updatingConfig}
                                value={[displayedThoughtIndex]}
                                className={`cursor-pointer [&_[data-slot=slider-range]]:transition-colors [&_[data-slot=slider-range]]:duration-200 [&_[data-slot=slider-thumb]]:z-10 [&_[data-slot=slider-thumb]]:size-6 [&_[data-slot=slider-thumb]]:border-border [&_[data-slot=slider-thumb]]:bg-background [&_[data-slot=slider-thumb]]:shadow-sm [&_[data-slot=slider-thumb]]:transition-[transform,box-shadow] [&_[data-slot=slider-thumb]]:duration-150 active:[&_[data-slot=slider-thumb]]:scale-105 dark:[&_[data-slot=slider-thumb]]:bg-foreground [&_[data-slot=slider-track]]:h-6 [&_[data-slot=slider-track]]:rounded-full [&_[data-slot=slider-track]]:bg-muted ${activeThoughtTheme.range}`}
                                onPointerDown={(event) => event.stopPropagation()}
                                onKeyDown={(event) => {
                                  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                                    event.stopPropagation();
                                  }
                                }}
                                onValueChange={(values) => {
                                  const nextIndex = values[0];
                                  if (nextIndex !== undefined) setSlidingThoughtIndex(nextIndex);
                                }}
                                onValueCommit={(values) => {
                                  const nextIndex = values[0];
                                  setSlidingThoughtIndex(null);
                                  const target =
                                    nextIndex !== undefined ? thoughtStops[nextIndex] : undefined;
                                  if (target && target.value !== thoughtLevel.currentValue) {
                                    void applyConfigOption(thoughtLevel.id, target.value);
                                  }
                                }}
                              />
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 right-3 left-3 flex items-center justify-between"
                              >
                                {thoughtStops.map((entry, index) => (
                                  <span
                                    key={entry.value}
                                    className={`size-1 rounded-full transition-colors duration-200 ${
                                      index < displayedThoughtIndex
                                        ? "bg-background/70 dark:bg-foreground/65"
                                        : "bg-muted-foreground/45"
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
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
                            <DropdownMenuSubContent>
                              <DropdownMenuRadioGroup
                                value={option.currentValue}
                                onValueChange={(value) => void applyConfigOption(option.id, value)}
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
                        aria-label={`模式，${currentModeFormatted?.label ?? mode.currentValue}`}
                      >
                        {currentModeFormatted?.label ?? mode.currentValue}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="end"
                      className="w-72 min-w-0 max-w-(--radix-dropdown-menu-content-available-width) p-1.5"
                    >
                      <DropdownMenuLabel className="px-2 text-muted-foreground">
                        执行与审批模式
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
                    aria-label="上下文用量"
                    className="w-72 p-3.5"
                  >
                    <div className="flex flex-col gap-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <p className="m-0 font-medium">上下文用量</p>
                        {contextDetails && (
                          <span
                            className={`font-mono text-xs font-medium tabular-nums ${usageTextTone(contextDetails.percent)}`}
                          >
                            已用 {contextDetails.percent}%
                          </span>
                        )}
                      </div>

                      {contextDetails ? (
                        <>
                          {/* 窗口占用条与剩余量 */}
                          <div className="flex flex-col gap-1.5">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/12">
                              <div
                                className={`h-full rounded-full transition-[width] duration-300 ${usageBarTone(contextDetails.percent)}`}
                                style={{ width: `${contextDetails.percent}%` }}
                              />
                            </div>
                            <div className="flex items-baseline justify-between gap-2 font-mono text-xs tabular-nums">
                              <span className="text-foreground">
                                {formatTokens(contextDetails.used)} /{" "}
                                {formatTokens(contextDetails.size)}
                              </span>
                              <span className="text-muted-foreground">
                                剩余 {formatTokens(contextDetails.remaining)}（
                                {contextDetails.remainingPercent}%）
                              </span>
                            </div>
                            {contextDetails.deltaFromPrevious !== null && (
                              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                <span>
                                  {contextDetails.compacted ? "上下文已压缩" : "较上轮变化"}
                                </span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    contextDetails.compacted
                                      ? "text-green-600 dark:text-green-400"
                                      : ""
                                  }`}
                                >
                                  {formatTokenDelta(contextDetails.deltaFromPrevious, formatTokens)}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* 上下文增长迷你趋势条 */}
                          {contextDetails.trendPoints.length >= 2 && (
                            <div className="flex flex-col gap-1">
                              <span className="text-[11px] text-muted-foreground">
                                近期占用趋势
                              </span>
                              <div
                                aria-hidden="true"
                                className="flex h-6 items-end gap-1 rounded-md bg-muted/50 px-2 py-1"
                              >
                                {contextDetails.trendPoints.map((point, index) => (
                                  <div
                                    key={point.key}
                                    title={`第 ${index + 1} 轮：${point.percent}%`}
                                    className={`min-w-1 flex-1 rounded-xs transition-[height] ${
                                      index === contextDetails.trendPoints.length - 1
                                        ? usageBarTone(point.percent)
                                        : "bg-foreground/25"
                                    }`}
                                    style={{ height: `${Math.max(12, point.percent)}%` }}
                                  />
                                ))}
                              </div>
                            </div>
                          )}

                          {/* 最近一轮 Token 拆解 */}
                          {contextDetails.latestTurn && (
                            <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
                              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                <span>最近一轮拆解</span>
                                {contextDetails.latestTurn.cacheHitRate !== null && (
                                  <span className="font-mono tabular-nums">
                                    缓存命中{" "}
                                    {Math.round(contextDetails.latestTurn.cacheHitRate * 100)}%
                                  </span>
                                )}
                              </div>
                              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-md bg-muted/40 px-2.5 py-2 text-xs">
                                <div className="flex items-baseline justify-between gap-1">
                                  <span className="text-muted-foreground">新增输入</span>
                                  <span className="font-mono tabular-nums">
                                    {formatTokens(contextDetails.latestTurn.inputTokens)}
                                  </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-1">
                                  <span className="text-muted-foreground">缓存读取</span>
                                  <span className="font-mono tabular-nums">
                                    {formatTokens(contextDetails.latestTurn.cachedReadTokens)}
                                  </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-1">
                                  <span className="text-muted-foreground">输出</span>
                                  <span className="font-mono tabular-nums">
                                    {formatTokens(contextDetails.latestTurn.outputTokens)}
                                  </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-1">
                                  <span className="text-muted-foreground">思考</span>
                                  <span className="font-mono tabular-nums">
                                    {formatTokens(contextDetails.latestTurn.thoughtTokens)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* 本会话累计统计 */}
                          {(contextDetails.sessionTotals || contextDetails.cost) && (
                            <div className="flex flex-col gap-1 border-t border-border pt-2.5 text-xs">
                              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                <span>本会话累计</span>
                                {contextDetails.sessionTotals && (
                                  <span className="font-mono tabular-nums">
                                    {contextDetails.sessionTotals.turns} 轮
                                  </span>
                                )}
                              </div>
                              {contextDetails.sessionTotals && (
                                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
                                  <span>
                                    总计 {formatTokens(contextDetails.sessionTotals.totalTokens)}
                                  </span>
                                  <span className="text-muted-foreground">
                                    缓存{" "}
                                    {contextDetails.sessionTotals.cacheHitRate !== null
                                      ? `${Math.round(contextDetails.sessionTotals.cacheHitRate * 100)}%`
                                      : "—"}
                                  </span>
                                </div>
                              )}
                              {contextDetails.cost && (
                                <p className="m-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                                  参考费用：{contextDetails.cost.amount.toFixed(4)}{" "}
                                  {contextDetails.cost.currency}
                                </p>
                              )}
                            </div>
                          )}

                          {/* 快捷压缩上下文 */}
                          {supportsCompact && sessionId && (
                            <div className="border-t border-border pt-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={sending}
                                className="h-7 w-full gap-1.5 text-xs"
                                onClick={() => {
                                  setUsageOpen(false);
                                  void send([{ type: "text", text: "/compact" }]);
                                }}
                              >
                                <Minimize2 aria-hidden="true" className="size-3.5" />
                                压缩上下文（/compact）
                              </Button>
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="m-0 text-xs text-muted-foreground">
                          发送消息后显示当前会话的上下文占用与 Token 拆解。
                        </p>
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              <CodingStatusDialog
                open={statusOpen}
                onOpenChange={setStatusOpen}
                rows={[
                  ["Agent", agentName],
                  ["项目", project ?? "无项目"],
                  ...(currentBranch ? ([["分支", currentBranch]] as [string, string][]) : []),
                  ["模型", currentModelOption?.name ?? "—"],
                  [
                    "思考强度",
                    currentThoughtOption ? formatThoughtLevelLabel(currentThoughtOption) : "—",
                  ],
                  ["模式", currentModeFormatted?.label ?? "—"],
                  [
                    "上下文",
                    usage
                      ? `${usage.used.toLocaleString()} / ${usage.size.toLocaleString()} tokens`
                      : "暂无数据",
                  ],
                  ...resolvedLocalMcps.map((mcp): [string, string] => [
                    `${mcp.label} MCP`,
                    `${mcp.server}（${mcp.running ? "已连接" : "未启动"}）`,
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
