import {
  Camera,
  ChevronDown,
  ChevronRight,
  Columns2,
  Folder,
  FolderPlus,
  GitBranch,
  NotebookPen,
  PanelLeft,
  PanelRight,
  PenTool,
  Plus,
  Settings,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Composer } from "@/components/composer.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable.tsx";
import { codingContentWidthClass, usePreferences } from "@/lib/preferences.ts";
import { CodingTimeline } from "@/pages/coding/coding-timeline.tsx";
import { MOCK_PROJECTS, MOCK_SESSIONS, type MockSession, type RightToolId } from "./mock-data.ts";
import { RIGHT_TOOL_META, RIGHT_TOOL_ORDER, RightPanelPreview } from "./right-panel-preview.tsx";
import "./shell.css";

type FrameMode = "fill" | "macos-window";
type MainModule = "coding" | "notes" | "canvas";

/**
 * 1:1 复刻 SoloLab 主窗口外壳（AppShell + WindowTopBar + CodingWorkspace 三栏框架）。
 * 改外壳布局、圆角、外框留白、导航结构或配色层次时直接改这个目录，完全不碰 apps/web。
 */
export function AppShellPrototype() {
  const prefs = usePreferences();

  // 外壳交互状态（与 apps/web 保持一致）
  const [frameMode, setFrameMode] = useState<FrameMode>("fill");
  const [showTrafficLights, setShowTrafficLights] = useState(true);
  const [activeModule, setActiveModule] = useState<MainModule>("coding");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [splitMode, setSplitMode] = useState(false);

  // 左侧项目折叠与会话选中状态
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [activeSessionId, setActiveSessionId] = useState<string>(
    MOCK_SESSIONS[0]?.id ?? "sess-shell",
  );
  const [secondarySessionId] = useState<string>(MOCK_SESSIONS[1]?.id ?? "sess-refactor");

  // 右侧多标签页状态
  const [rightTabs, setRightTabs] = useState<RightToolId[]>(["terminal", "git", "files"]);
  const [activeRightTool, setActiveRightTool] = useState<RightToolId>("terminal");

  // 底部输入框草稿
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const activeSession = useMemo(
    () => MOCK_SESSIONS.find((s) => s.id === activeSessionId) ?? MOCK_SESSIONS[0],
    [activeSessionId],
  );
  const secondarySession = useMemo(
    () => MOCK_SESSIONS.find((s) => s.id === secondarySessionId) ?? MOCK_SESSIONS[1],
    [secondarySessionId],
  );
  const activeProject = useMemo(
    () => MOCK_PROJECTS.find((p) => p.id === activeSession?.projectId) ?? MOCK_PROJECTS[0],
    [activeSession],
  );

  const contentWidthClass = codingContentWidthClass(prefs.codingContentWidth);

  const handleOpenRightTool = (tool: RightToolId) => {
    setRightTabs((prev) => (prev.includes(tool) ? prev : [...prev, tool]));
    setActiveRightTool(tool);
    setRightOpen(true);
  };

  const handleCloseRightTab = (tool: RightToolId) => {
    setRightTabs((prev) => {
      const next = prev.filter((item) => item !== tool);
      if (next.length === 0) {
        setRightOpen(false);
        return ["terminal"];
      }
      if (activeRightTool === tool) {
        setActiveRightTool(next[next.length - 1] ?? "terminal");
      }
      return next;
    });
  };

  const renderChatPane = (session: MockSession | undefined, compactHeader: boolean) => {
    if (!session) return null;
    const project = MOCK_PROJECTS.find((p) => p.id === session.projectId);
    return (
      <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background">
        {/* 单屏 / 分屏卡片顶栏（与 apps/web 保持 h-10 = 40px） */}
        <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3.5 text-xs">
          <div className="flex min-w-0 items-center gap-1.5">
            {compactHeader ? (
              <span
                className={`size-1.5 shrink-0 rounded-full ${
                  session.status === "running" ? "bg-status-progress" : "bg-muted-foreground/40"
                }`}
              />
            ) : (
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="shrink-0 font-medium text-muted-foreground">{project?.name}</span>
            <span className="text-muted-foreground/50">/</span>
            <span className="truncate font-medium text-foreground">{session.title}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <span className="hidden items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-flex">
              <GitBranch className="size-3" />
              {session.branch}
            </span>
            {!compactHeader && (
              <Button
                size="icon-xs"
                variant={splitMode ? "secondary" : "ghost"}
                onClick={() => setSplitMode((prev) => !prev)}
                title="切换单屏 / 左右分屏"
              >
                <Columns2 className="size-3.5" />
              </Button>
            )}
          </div>
        </header>

        {/* 中央对话流 + 底部悬浮输入区 */}
        <section
          data-coding-text-scale=""
          className="@container relative flex min-h-0 min-w-0 flex-1 flex-col bg-background"
        >
          <div className="coding-message-viewport min-h-0 flex-1 overflow-y-auto">
            <div
              className={`mx-auto w-full px-9 pt-6 pb-40 transition-[max-width] ${contentWidthClass}`}
              data-selectable=""
            >
              <CodingTimeline items={session.items} isRunning={session.status === "running"} />
            </div>
          </div>

          {/* 底部渐隐遮罩 + 真实 Composer 输入框 + 模型/模式工具条 */}
          <footer className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center">
            <div className={`w-full px-9 pb-3 transition-[max-width] ${contentWidthClass}`}>
              <div className="h-8 bg-linear-to-t from-background to-transparent" />
              <div className="pointer-events-auto bg-background">
                <Composer
                  variant="coding"
                  value={draft}
                  onChange={(next) => setDraft(next)}
                  onSend={() => {
                    if (!draft.trim()) return;
                    setSending(true);
                    window.setTimeout(() => {
                      setSending(false);
                      setDraft("");
                    }, 600);
                  }}
                  onStop={() => setSending(false)}
                  generating={sending}
                  placeholder="输入指令或 @ 引用文件、/ 触发斜杠命令…"
                />
                <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-accent hover:text-foreground">
                      <Sparkles className="size-3" />
                      Antigravity
                    </span>
                    <span className="rounded-md px-1.5 py-0.5 hover:bg-accent hover:text-foreground">
                      Gemini 4 Neon · High
                    </span>
                    <span className="rounded-md px-1.5 py-0.5 hover:bg-accent hover:text-foreground">
                      Agent
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono">
                    <span className="inline-block size-2.5 rounded-full border-2 border-muted-foreground/40 border-t-foreground" />
                    <span>24%</span>
                  </div>
                </div>
              </div>
            </div>
          </footer>
        </section>
      </div>
    );
  };

  const shellContent = (
    <div
      data-window-shell=""
      className="flex h-full w-full flex-col overflow-hidden bg-sidebar text-sidebar-foreground"
    >
      {/* 1. 顶部全宽 WindowTopBar（h-11 = 44px） */}
      <div
        data-surface="sidebar"
        className="flex h-11 shrink-0 items-center justify-between gap-2 px-2.5 select-none"
      >
        <div className="flex items-center gap-1.5">
          {/* 模拟 macOS 红绿灯窗口控制区 */}
          {showTrafficLights && (
            <div className="mr-3 flex items-center gap-2 pl-1.5" aria-hidden="true">
              <span className="size-3 rounded-full bg-[#ff5f57] ring-1 ring-black/10" />
              <span className="size-3 rounded-full bg-[#febc2e] ring-1 ring-black/10" />
              <span className="size-3 rounded-full bg-[#28c840] ring-1 ring-black/10" />
            </div>
          )}

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setSidebarOpen((prev) => !prev)}
            title={sidebarOpen ? "收起左侧栏" : "展开左侧栏"}
          >
            <PanelLeft className="size-4" />
          </Button>

          {!sidebarOpen && (
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => setActiveModule("coding")}
              title="新对话"
            >
              <SquarePen className="size-4" />
            </Button>
          )}
        </div>

        {/* 右侧 6 个工具快捷按钮 + 竖线 + 右栏开关（复刻 CodingWorkspace） */}
        <div className="flex items-center gap-0.5">
          {RIGHT_TOOL_ORDER.map((toolId) => {
            const meta = RIGHT_TOOL_META[toolId];
            const Icon = meta.icon;
            const active = rightOpen && activeRightTool === toolId;
            return (
              <Button
                key={toolId}
                size="icon-sm"
                variant="ghost"
                aria-pressed={active}
                data-active={active ? "true" : undefined}
                onClick={() => handleOpenRightTool(toolId)}
                title={meta.label}
                className={active ? "bg-sidebar-accent text-sidebar-accent-foreground" : undefined}
              >
                <Icon className="size-4" />
              </Button>
            );
          })}
          <span className="mx-1 h-4 w-px bg-sidebar-border" />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-pressed={rightOpen}
            onClick={() => setRightOpen((prev) => !prev)}
            title={rightOpen ? "收起右侧工具栏" : "展开右侧工具栏"}
          >
            <PanelRight className="size-4" />
          </Button>
        </div>
      </div>

      {/* 2. 主体三栏 ResizablePanelGroup */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <ResizablePanelGroup orientation="horizontal">
          {/* 左栏：导航入口 + 项目会话列表 + 底部设置/截屏 */}
          {sidebarOpen && (
            <>
              <ResizablePanel defaultSize="256px" minSize="210px" maxSize="380px">
                <aside data-surface="sidebar" className="isolate flex h-full min-h-0 flex-col px-2">
                  {/* 顶部 3 个主模块入口（新对话 / 笔记 / 画布） */}
                  <header className="space-y-0.5 pb-2">
                    <button
                      type="button"
                      data-active={activeModule === "coding" ? "true" : undefined}
                      onClick={() => setActiveModule("coding")}
                      className={`flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm transition-colors ${
                        activeModule === "coding"
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "hover:bg-sidebar-accent/70"
                      }`}
                    >
                      <SquarePen className="size-4 shrink-0" />
                      <span>新对话</span>
                    </button>
                    <button
                      type="button"
                      data-active={activeModule === "notes" ? "true" : undefined}
                      onClick={() => setActiveModule("notes")}
                      className={`flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm transition-colors ${
                        activeModule === "notes"
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "hover:bg-sidebar-accent/70"
                      }`}
                    >
                      <NotebookPen className="size-4 shrink-0" />
                      <span>笔记</span>
                    </button>
                    <button
                      type="button"
                      data-active={activeModule === "canvas" ? "true" : undefined}
                      onClick={() => setActiveModule("canvas")}
                      className={`flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm transition-colors ${
                        activeModule === "canvas"
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "hover:bg-sidebar-accent/70"
                      }`}
                    >
                      <PenTool className="size-4 shrink-0" />
                      <span>画布</span>
                    </button>
                  </header>

                  {/* 项目与会话列表 */}
                  <div className="min-h-0 flex-1 overflow-y-auto pt-1">
                    <div className="mb-1 flex items-center justify-between px-2 text-xs text-muted-foreground">
                      <span>项目与对话</span>
                      <div className="flex items-center gap-0.5">
                        <Button size="icon-xs" variant="ghost" title="添加项目">
                          <FolderPlus className="size-3.5" />
                        </Button>
                        <Button size="icon-xs" variant="ghost" title="筛选与排序">
                          <SlidersHorizontal className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {MOCK_PROJECTS.map((project) => {
                        const collapsed = Boolean(collapsedProjects[project.id]);
                        const projectSessions = MOCK_SESSIONS.filter(
                          (item) => item.projectId === project.id,
                        );
                        return (
                          <div key={project.id}>
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedProjects((prev) => ({
                                  ...prev,
                                  [project.id]: !prev[project.id],
                                }))
                              }
                              className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                            >
                              {collapsed ? (
                                <ChevronRight className="size-3.5 shrink-0" />
                              ) : (
                                <ChevronDown className="size-3.5 shrink-0" />
                              )}
                              <Folder className="size-3.5 shrink-0" />
                              <span className="truncate">{project.name}</span>
                            </button>

                            {!collapsed && (
                              <div className="mt-0.5 space-y-0.5 pl-2">
                                {projectSessions.map((session) => {
                                  const selected =
                                    activeModule === "coding" && session.id === activeSessionId;
                                  return (
                                    <button
                                      key={session.id}
                                      type="button"
                                      onClick={() => {
                                        setActiveModule("coding");
                                        setActiveSessionId(session.id);
                                      }}
                                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                                        selected
                                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                                          : "hover:bg-sidebar-accent/60"
                                      }`}
                                    >
                                      <span className="flex min-w-0 items-center gap-1.5">
                                        {session.status === "running" && (
                                          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-status-progress" />
                                        )}
                                        {session.status === "unread" && (
                                          <span className="size-1.5 shrink-0 rounded-full bg-foreground/60" />
                                        )}
                                        <span className="truncate">{session.title}</span>
                                      </span>
                                      <span className="shrink-0 text-[11px] text-muted-foreground/70">
                                        {session.updatedAt}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 底部 SidebarFooterBar（h-11 = 44px） */}
                  <div className="flex h-11 shrink-0 items-center justify-between border-t border-sidebar-border/60 px-1">
                    <Button size="sm" variant="ghost" className="gap-1.5 text-xs">
                      <Settings className="size-3.5" />
                      <span>设置</span>
                      <span className="size-1.5 rounded-full bg-green-500" />
                    </Button>
                    <Button size="icon-sm" variant="ghost" title="截屏标注">
                      <Camera className="size-4" />
                    </Button>
                  </div>
                </aside>
              </ResizablePanel>
              <ResizableHandle className="w-1.5 bg-transparent" />
            </>
          )}

          {/* 中栏：主内容浮卡（带 6px 外围窄边 pb-1.5 + pl-1.5/pr-1.5） */}
          <ResizablePanel minSize="320px">
            <div
              className={`flex h-full min-h-0 flex-col pb-1.5 ${sidebarOpen ? "" : "pl-1.5"} ${
                rightOpen ? "" : "pr-1.5"
              }`}
            >
              {activeModule === "coding" ? (
                splitMode ? (
                  <ResizablePanelGroup orientation="horizontal">
                    <ResizablePanel minSize="260px">
                      {renderChatPane(activeSession, true)}
                    </ResizablePanel>
                    <ResizableHandle variant="gap" />
                    <ResizablePanel minSize="260px">
                      {renderChatPane(secondarySession, true)}
                    </ResizablePanel>
                  </ResizablePanelGroup>
                ) : (
                  renderChatPane(activeSession, false)
                )
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-border bg-background p-8 text-center">
                  <div className="text-sm font-medium text-foreground">
                    {activeModule === "notes"
                      ? "本地笔记主视图（占位）"
                      : "Excalidraw 画布主视图（占位）"}
                  </div>
                  <p className="max-w-md text-xs text-muted-foreground">
                    当前项目：{activeProject?.name} ·
                    这个占位用于检查切换主模块时外框留白、圆角与顶栏过渡。
                  </p>
                  <Button size="xs" variant="outline" onClick={() => setActiveModule("coding")}>
                    返回 Coding 对话
                  </Button>
                </div>
              )}
            </div>
          </ResizablePanel>

          {/* 右栏：可收起的圆角浮卡 + 多标签页顶栏 */}
          {rightOpen && (
            <>
              <ResizableHandle variant="gap" />
              <ResizablePanel defaultSize="360px" minSize="240px" maxSize="65%">
                <div className="flex h-full min-h-0 pb-1.5 pr-1.5">
                  <div className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background">
                    <header className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-border/60 px-2">
                      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
                        {rightTabs.map((toolId) => {
                          const meta = RIGHT_TOOL_META[toolId];
                          const Icon = meta.icon;
                          const active = toolId === activeRightTool;
                          return (
                            <div
                              key={toolId}
                              className={`group flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors ${
                                active
                                  ? "bg-accent font-medium text-foreground"
                                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setActiveRightTool(toolId)}
                                className="flex cursor-pointer items-center gap-1.5"
                              >
                                <Icon className="size-3.5" />
                                <span>{meta.label}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCloseRightTab(toolId)}
                                className="cursor-pointer rounded p-0.5 opacity-60 hover:bg-background/70 hover:opacity-100"
                                title={`关闭 ${meta.label}`}
                              >
                                <X className="size-3" />
                              </button>
                            </div>
                          );
                        })}
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => {
                            const next = RIGHT_TOOL_ORDER.find((id) => !rightTabs.includes(id));
                            if (next) handleOpenRightTool(next);
                          }}
                          title="新建工具标签"
                        >
                          <Plus className="size-3.5" />
                        </Button>
                      </div>
                    </header>

                    <div className="min-h-0 flex-1 overflow-hidden">
                      <RightPanelPreview activeTool={activeRightTool} />
                    </div>
                  </div>
                </div>
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
    </div>
  );

  return (
    <div className="ui-lab-shell-stage flex h-full min-h-0 flex-col">
      {/* 原型局部微调条 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card/50 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant={frameMode === "fill" ? "default" : "outline"}
            onClick={() => setFrameMode("fill")}
          >
            铺满画布
          </Button>
          <Button
            size="xs"
            variant={frameMode === "macos-window" ? "default" : "outline"}
            onClick={() => setFrameMode("macos-window")}
          >
            拟真桌面窗口
          </Button>
          <span className="mx-1 h-3.5 w-px bg-border" />
          <Button
            size="xs"
            variant={sidebarOpen ? "secondary" : "outline"}
            onClick={() => setSidebarOpen((prev) => !prev)}
          >
            左栏：{sidebarOpen ? "开" : "关"}
          </Button>
          <Button
            size="xs"
            variant={rightOpen ? "secondary" : "outline"}
            onClick={() => setRightOpen((prev) => !prev)}
          >
            右栏：{rightOpen ? "开" : "关"}
          </Button>
          <Button
            size="xs"
            variant={splitMode ? "secondary" : "outline"}
            onClick={() => setSplitMode((prev) => !prev)}
          >
            中栏：{splitMode ? "双分屏" : "单屏"}
          </Button>
          <Button
            size="xs"
            variant={showTrafficLights ? "secondary" : "outline"}
            onClick={() => setShowTrafficLights((prev) => !prev)}
          >
            红绿灯：{showTrafficLights ? "显示" : "隐藏"}
          </Button>
        </div>

        <span className="font-mono text-[11px] text-muted-foreground">
          apps/ui-lab/src/prototypes/app-shell
        </span>
      </div>

      {/* 预览舞台 */}
      {frameMode === "macos-window" ? (
        <div className="ui-lab-wallpaper-frame flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          <div className="h-full max-h-[820px] w-full max-w-[1360px] overflow-hidden rounded-2xl border border-black/15 shadow-2xl dark:border-white/15">
            {shellContent}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden">{shellContent}</div>
      )}
    </div>
  );
}
