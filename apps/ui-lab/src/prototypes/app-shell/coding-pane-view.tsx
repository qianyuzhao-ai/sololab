import type {
  AgentPresetId,
  AgentPromptInput,
  PendingPermission,
  RequestPermissionOutcome,
} from "@sololab/desktop/api";
import {
  ChevronDown,
  Folder,
  GitBranch,
  Mic,
  Paperclip,
  Shield,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Composer } from "@/components/composer.tsx";
import { AgentIcon, ModelIcon } from "@/components/provider-icon.tsx";
import { SoloLabMascot } from "@/components/sololab-mascot.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { Slider } from "@/components/ui/slider.tsx";
import {
  type CodingMention,
  type MentionMenuEntry,
  mentionKey,
} from "@/lib/coding/agent-mentions.ts";
import { buildContextWindowBreakdown } from "@/lib/coding/context-usage.ts";
import { projectDisplayName } from "@/lib/coding/project-grouping.ts";
import type { AgentSessionState } from "@/lib/coding/session-reducer.ts";
import type { ChatPane } from "@/lib/coding/split-layout.ts";
import { codingContentWidthClass, usePreferences } from "@/lib/preferences.ts";
import { CodingAttachmentCard } from "@/pages/coding/coding-attachment-card.tsx";
import { CodingContextPopoverCard } from "@/pages/coding/coding-context-popover.tsx";
import { CodingMentionCard } from "@/pages/coding/coding-mention-card.tsx";
import { CodingMentionMenu } from "@/pages/coding/coding-mention-menu.tsx";
import { CodingSlashMenu, type SlashEntry } from "@/pages/coding/coding-slash-menu.tsx";
import { CodingTimeline } from "@/pages/coding/coding-timeline.tsx";
import { CodingTurnNav, extractTurnNavItems } from "@/pages/coding/coding-turn-nav.tsx";
import {
  MOCK_AGENT_LABELS,
  MOCK_AVAILABLE_AGENTS,
  MOCK_BRANCHES,
  MOCK_CONTEXT_BUDGET,
  MOCK_MENTION_MCPS,
  MOCK_MENTION_NOTES,
  MOCK_MODELS,
  MOCK_MODES,
  MOCK_PROJECTS,
  MOCK_SLASH_ENTRIES,
} from "./mock-data.ts";

const EFFORT_LEVELS = ["Low", "Medium", "High", "Max"] as const;

type CodingPaneViewProps = {
  pane: ChatPane;
  sessionState?: AgentSessionState;
  approvals?: PendingPermission[];
  onRespondPermission?: (requestId: string, outcome: RequestPermissionOutcome) => Promise<void>;
  onSendMessage?: (text: string) => void;
  onChangeDraftProject?: (project: string | null) => void;
  onChangeDraftAgent?: (presetId: AgentPresetId) => void;
};

/**
 * Coding 中栏真实聊天窗格：
 * 组装主应用里的 MessageScroller、CodingTurnNav、CodingTimeline、SoloLabMascot、
 * Composer、Slash/Mention 菜单、附件/引用卡片、模型/思考强度下拉与上下文占用 Popover。
 */
export function CodingPaneView({
  pane,
  sessionState,
  approvals = [],
  onRespondPermission,
  onSendMessage,
  onChangeDraftProject,
  onChangeDraftAgent,
}: CodingPaneViewProps) {
  const prefs = usePreferences();
  const viewportRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState("");
  const [generating, setGenerating] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<AgentPresetId>(
    pane.content.kind === "draft"
      ? pane.content.presetId
      : pane.content.kind === "session" && pane.content.presetId
        ? pane.content.presetId
        : "agy",
  );
  const [selectedModel, setSelectedModel] = useState<string>(MOCK_MODELS[0].id);
  const [selectedMode, setSelectedMode] = useState<string>(MOCK_MODES[0].id);
  const [selectedBranch, setSelectedBranch] = useState<string>(MOCK_BRANCHES[0]);
  const [effortIndex, setEffortIndex] = useState<number>(2);
  const [slashSelected, setSlashSelected] = useState<string | undefined>(undefined);
  const [mentionSelected, setMentionSelected] = useState<string | undefined>(undefined);
  const [attachments, setAttachments] = useState<
    Array<{ id: string; name: string; path: string; kind: "file" | "folder" }>
  >([]);
  const [mentions, setMentions] = useState<CodingMention[]>([]);

  const contentWidthClass = codingContentWidthClass(prefs.codingContentWidth);
  const turns = sessionState?.turns ?? [];
  const turnNavItems = useMemo(() => extractTurnNavItems(turns), [turns]);
  const isDraft = pane.content.kind === "draft";
  const isEmpty = pane.content.kind === "empty";
  const currentProjectPath =
    pane.content.kind === "draft"
      ? pane.content.project
      : pane.content.kind === "session"
        ? (pane.content.project ?? pane.content.cwd)
        : null;

  const breakdown = useMemo(
    () =>
      buildContextWindowBreakdown({
        sessionState,
        contextBudget: MOCK_CONTEXT_BUDGET,
        presetId: selectedPreset,
      }),
    [selectedPreset, sessionState],
  );

  // 输入以 / 开头弹出真实 Slash 菜单；以 @ 结尾弹出真实 Mention 菜单
  const showSlashMenu = draft.startsWith("/") && !draft.includes(" ");
  const showMentionMenu = /(?:^|\s)@[^\s]*$/.test(draft);

  const currentModel = MOCK_MODELS.find((m) => m.id === selectedModel) ?? MOCK_MODELS[0];
  const currentMode = MOCK_MODES.find((m) => m.id === selectedMode) ?? MOCK_MODES[0];
  const usagePercent = Math.round(breakdown?.percentExact ?? 0);

  const handlePickSlash = (entry: SlashEntry) => {
    const cmdName =
      entry.kind === "agent"
        ? entry.command.name
        : entry.kind === "local"
          ? entry.command.id
          : entry.skill.name;
    setDraft(`/${cmdName} `);
  };

  const handlePickMention = (entry: MentionMenuEntry) => {
    if (entry.kind === "mcp") {
      setMentions((prev) =>
        prev.some((m) => m.kind === "mcp" && m.server === entry.mcp.server)
          ? prev
          : [...prev, { kind: "mcp", server: entry.mcp.server, label: entry.mcp.label }],
      );
    } else if (entry.kind === "note") {
      setMentions((prev) =>
        prev.some((m) => m.kind === "note" && m.id === entry.note.id)
          ? prev
          : [
              ...prev,
              {
                kind: "note",
                id: entry.note.id,
                title: entry.note.title,
                trail: entry.note.trail,
                icon: entry.note.icon,
              },
            ],
      );
    }
    setDraft((prev) => prev.replace(/(?:^|\s)@[^\s]*$/, " ").trimStart());
  };

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed && attachments.length === 0 && mentions.length === 0) return;
    setGenerating(true);
    onSendMessage?.(trimmed || "（带附件/引用的消息）");
    setDraft("");
    setAttachments([]);
    setMentions([]);
    window.setTimeout(() => setGenerating(false), 500);
  };

  const handleTimelineResend = async (input: AgentPromptInput[]) => {
    const text = input
      .map((block) => (block.type === "text" ? block.text : ""))
      .join(" ")
      .trim();
    if (text) onSendMessage?.(text);
    return true;
  };

  const handleSelectTurn = (turnId: string) => {
    const el = viewportRef.current?.querySelector(`[data-turn-id="${turnId}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (isEmpty) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center bg-background p-6 text-center">
        <div className="m-auto flex max-w-80 flex-col items-center gap-2 text-center">
          <span className="grid size-10 place-items-center rounded-full border border-border bg-card shadow-xs">
            <SoloLabMascot className="size-5" />
          </span>
          <h2 className="text-base font-semibold tracking-tight text-foreground">暂无打开的会话</h2>
          <p className="text-xs text-muted-foreground">
            从左侧栏点选会话，或拖拽会话到此窗格即可开始预览。
          </p>
        </div>
      </div>
    );
  }

  return (
    <MessageScrollerProvider>
      <section
        data-coding-text-scale=""
        className="@container relative flex min-h-0 min-w-0 flex-1 flex-col bg-background"
      >
        <MessageScroller className="relative min-h-0 flex-1">
          {!isDraft && turnNavItems.length > 0 && (
            <CodingTurnNav
              items={turnNavItems}
              viewportRef={viewportRef}
              onSelect={handleSelectTurn}
            />
          )}

          <MessageScrollerViewport ref={viewportRef} className="coding-message-viewport">
            <MessageScrollerContent
              className={`mx-auto flex min-h-full w-full flex-col px-9 pt-6 pb-44 transition-[max-width] ${contentWidthClass}`}
              data-selectable=""
            >
              {isDraft || turns.length === 0 ? (
                <div className="m-auto flex flex-col items-center gap-3 text-center">
                  <span className="grid size-10 place-items-center rounded-full border border-border bg-card shadow-xs">
                    <SoloLabMascot animated className="size-5" />
                  </span>
                  <h2 className="text-xl font-semibold tracking-tight text-foreground">
                    今天想一起做点什么？
                  </h2>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    支持输入 <code className="rounded bg-muted px-1 py-0.5">/</code>{" "}
                    查看斜杠命令，或输入 <code className="rounded bg-muted px-1 py-0.5">@</code>{" "}
                    引用笔记与内置 MCP。
                  </p>
                </div>
              ) : (
                <div className="space-y-8">
                  {turns.map((turn, idx) => {
                    const isLast = idx === turns.length - 1;
                    const turnRunning = turn.status === "inProgress";
                    return (
                      <MessageScrollerItem key={turn.id} data-turn-id={turn.id}>
                        <CodingTimeline
                          items={turn.items}
                          isRunning={turnRunning}
                          approvals={isLast ? approvals : undefined}
                          onRespondPermission={onRespondPermission}
                          startedAtMs={turn.startedAtMs}
                          completedAtMs={turn.completedAtMs}
                          answerable={isLast}
                          onResend={handleTimelineResend}
                          projectPath={currentProjectPath ?? undefined}
                        />
                      </MessageScrollerItem>
                    );
                  })}
                </div>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>

          <MessageScrollerButton className="bottom-40" />
        </MessageScroller>

        {/* 底部悬浮输入区（严格沿用 coding-main.tsx 的结构与渐隐遮罩） */}
        <footer className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center">
          <div
            className={`pointer-events-auto relative w-full bg-background px-9 pt-3 pb-4 transition-[max-width] ${contentWidthClass}`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-linear-to-t from-background to-transparent"
            />

            {/* Slash / Mention 浮层菜单 */}
            {showSlashMenu && (
              <div className="mb-2">
                <CodingSlashMenu
                  entries={MOCK_SLASH_ENTRIES}
                  selected={slashSelected}
                  agentName={MOCK_AGENT_LABELS[selectedPreset]}
                  onSelect={setSlashSelected}
                  onPick={handlePickSlash}
                />
              </div>
            )}
            {!showSlashMenu && showMentionMenu && (
              <div className="mb-2">
                <CodingMentionMenu
                  mcps={MOCK_MENTION_MCPS}
                  notes={MOCK_MENTION_NOTES}
                  selected={mentionSelected}
                  onSelect={setMentionSelected}
                  onPick={handlePickMention}
                />
              </div>
            )}

            {/* 新对话项目与分支选择行 */}
            {isDraft && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="xs" variant="outline" className="gap-1.5 font-normal">
                      <Folder className="size-3.5 text-muted-foreground" />
                      <span>
                        {currentProjectPath ? projectDisplayName(currentProjectPath) : "无项目对话"}
                      </span>
                      <ChevronDown className="size-3 text-muted-foreground" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuLabel>选择项目目录</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={currentProjectPath ?? "__none__"}
                      onValueChange={(val) =>
                        onChangeDraftProject?.(val === "__none__" ? null : val)
                      }
                    >
                      {MOCK_PROJECTS.map((proj) => (
                        <DropdownMenuRadioItem key={proj.path} value={proj.path}>
                          {projectDisplayName(proj.path)}
                        </DropdownMenuRadioItem>
                      ))}
                      <DropdownMenuRadioItem value="__none__">无项目对话</DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>

                {currentProjectPath && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="gap-1 font-mono text-muted-foreground"
                      >
                        <GitBranch className="size-3.5" />
                        <span>{selectedBranch}</span>
                        <ChevronDown className="size-3" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuRadioGroup
                        value={selectedBranch}
                        onValueChange={setSelectedBranch}
                      >
                        {MOCK_BRANCHES.map((branch) => (
                          <DropdownMenuRadioItem key={branch} value={branch}>
                            {branch}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )}

            {/* 真实 Composer 输入框（含附件与 @ 引用卡片槽位） */}
            <Composer
              variant="coding"
              value={draft}
              onChange={(next) => setDraft(next)}
              onSend={handleSend}
              onStop={() => setGenerating(false)}
              generating={generating}
              hasAttachments={attachments.length > 0 || mentions.length > 0}
              attachments={
                attachments.length > 0 || mentions.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 px-2 pt-2">
                    {mentions.map((mention) => {
                      const key = mentionKey(mention);
                      return (
                        <CodingMentionCard
                          key={key}
                          mention={mention}
                          onRemove={() =>
                            setMentions((prev) => prev.filter((item) => mentionKey(item) !== key))
                          }
                        />
                      );
                    })}
                    {attachments.map((file) => (
                      <CodingAttachmentCard
                        key={file.id}
                        name={file.name}
                        path={file.path}
                        kind={file.kind}
                        onRemove={() =>
                          setAttachments((prev) => prev.filter((item) => item.id !== file.id))
                        }
                      />
                    ))}
                  </div>
                ) : undefined
              }
              leadingAction={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  title="添加示例附件"
                  onClick={() =>
                    setAttachments((prev) => [
                      ...prev,
                      {
                        id: `att-${Date.now()}`,
                        name: prev.length % 2 === 0 ? "app-shell.tsx" : "ui-screenshot.png",
                        path: "/Users/hugo/Developer/sololab/apps/web/src/pages/app-shell.tsx",
                        kind: "file",
                      },
                    ])
                  }
                >
                  <Paperclip className="size-3.5" />
                </Button>
              }
              trailingDivider
              trailingAction={() => (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  title="语音输入（占位）"
                >
                  <Mic className="size-3.5" />
                </Button>
              )}
              placeholder="输入消息，/ 唤起命令，@ 引用笔记或 MCP…"
            />

            {/* 底部工具行：Agent / 模型与思考强度 / 模式 / 分支 / 真实上下文占用圆环 Popover */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-1">
                {/* Agent 选择 */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-6 gap-1.5 px-1.5 text-xs font-normal text-muted-foreground hover:text-foreground"
                    >
                      <AgentIcon presetId={selectedPreset} className="size-3.5" />
                      <span>{MOCK_AGENT_LABELS[selectedPreset]}</span>
                      <ChevronDown className="size-3 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuLabel>切换 Agent</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={selectedPreset}
                      onValueChange={(val) => {
                        const preset = val as AgentPresetId;
                        setSelectedPreset(preset);
                        onChangeDraftAgent?.(preset);
                      }}
                    >
                      {MOCK_AVAILABLE_AGENTS.map((agent) => (
                        <DropdownMenuRadioItem key={agent.id} value={agent.id}>
                          <AgentIcon presetId={agent.id} className="mr-1.5 size-3.5" />
                          {agent.label}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* 模型与思考强度 */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-6 gap-1.5 px-1.5 text-xs font-normal text-muted-foreground hover:text-foreground"
                    >
                      <ModelIcon
                        modelId={currentModel.id}
                        modelName={currentModel.label}
                        presetId={selectedPreset}
                        className="size-3.5"
                      />
                      <span>{currentModel.label}</span>
                      <span className="text-[11px] opacity-65">· {EFFORT_LEVELS[effortIndex]}</span>
                      <ChevronDown className="size-3 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-60">
                    <DropdownMenuLabel>模型选择</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={selectedModel} onValueChange={setSelectedModel}>
                      {MOCK_MODELS.map((model) => (
                        <DropdownMenuRadioItem key={model.id} value={model.id}>
                          <ModelIcon
                            modelId={model.id}
                            modelName={model.label}
                            className="mr-1.5 size-3.5"
                          />
                          {model.label}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                    <DropdownMenuSeparator />
                    <div className="px-2.5 py-2">
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <SlidersHorizontal className="size-3" />
                          思考强度
                        </span>
                        <span className="font-medium text-foreground">
                          {EFFORT_LEVELS[effortIndex]}
                        </span>
                      </div>
                      <Slider
                        min={0}
                        max={EFFORT_LEVELS.length - 1}
                        step={1}
                        value={[effortIndex]}
                        onValueChange={(vals) => setEffortIndex(vals[0] ?? 2)}
                      />
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* 权限模式 */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-6 gap-1 px-1.5 text-xs font-normal text-muted-foreground hover:text-foreground"
                    >
                      <Shield className="size-3 opacity-70" />
                      <span>{currentMode.label}</span>
                      <ChevronDown className="size-3 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuLabel>执行模式</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={selectedMode} onValueChange={setSelectedMode}>
                      {MOCK_MODES.map((mode) => (
                        <DropdownMenuRadioItem key={mode.id} value={mode.id}>
                          <div className="flex flex-col">
                            <span>{mode.label}</span>
                            <span className="text-[11px] text-muted-foreground">
                              {mode.description}
                            </span>
                          </div>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* 右侧：真实上下文占用圆环 + CodingContextPopoverCard */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    title="查看上下文窗口占用拆解"
                  >
                    <svg viewBox="0 0 20 20" className="size-4 -rotate-90" aria-hidden="true">
                      <circle
                        cx="10"
                        cy="10"
                        r="8"
                        fill="none"
                        stroke="currentColor"
                        strokeOpacity="0.2"
                        strokeWidth="2"
                      />
                      <circle
                        cx="10"
                        cy="10"
                        r="8"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        pathLength={100}
                        strokeDasharray={`${Math.min(100, usagePercent)} 100`}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="font-mono tabular-nums">{usagePercent}%</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" side="top" className="w-80 p-3">
                  <CodingContextPopoverCard breakdown={breakdown} />
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </footer>
      </section>
    </MessageScrollerProvider>
  );
}
