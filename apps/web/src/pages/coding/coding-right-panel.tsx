import {
  FolderOpen,
  GitBranch,
  Globe,
  LayoutGrid,
  LoaderCircle,
  type LucideIcon,
  NotebookText,
  PenTool,
  Plus,
  Terminal,
  X,
} from "lucide-react";
import {
  lazy,
  type ReactNode,
  type Ref,
  Suspense,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Button } from "../../components/ui/button.tsx";
import { cn } from "../../lib/utils.ts";
import { PageIcon } from "../notes/page-icon.tsx";
import { CodingCanvasPanel } from "./coding-canvas-panel.tsx";
import { CodingGitPanel } from "./coding-git-panel.tsx";
import { CodingNotesPanel } from "./coding-notes-panel.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const CodingTerminal = lazy(() => import("./coding-terminal.tsx"));
const CodingBrowserPanel = lazy(() =>
  import("./coding-browser-panel.tsx").then((module) => ({ default: module.CodingBrowserPanel })),
);
const CodingFilesPanel = lazy(() =>
  import("./coding-files-panel.tsx").then((module) => ({ default: module.CodingFilesPanel })),
);

export type RightTabKind = "blank" | "terminal" | "git" | "browser" | "files" | "notes" | "canvas";

export type RightTab =
  | { id: string; kind: "blank" }
  | { id: string; kind: "terminal"; project: string; title?: string; command?: string }
  | { id: string; kind: "git"; refreshNonce: number; initialView?: "uncommitted" | "history" }
  | {
      id: string;
      kind: "browser";
      project?: string;
      initialUrl?: string;
      title?: string;
      url?: string;
      loading?: boolean;
    }
  | { id: string; kind: "files"; project: string }
  | { id: string; kind: "notes"; title?: string; icon?: string | null }
  | { id: string; kind: "canvas"; title?: string };

export type OpenFeatureOptions = {
  id?: string;
  project?: string;
  url?: string;
  title?: string;
  command?: string;
  activate?: boolean;
  initialView?: "uncommitted" | "history";
};

export type CodingRightPanelHandle = {
  openFeature: (kind: Exclude<RightTabKind, "blank">, options?: OpenFeatureOptions) => void;
  focusTab: (id: string) => boolean;
  closeTab: (id: string) => void;
};

type PanelState = {
  tabs: RightTab[];
  activeTabId: string;
};

function createBlankTab(): Extract<RightTab, { kind: "blank" }> {
  return { id: crypto.randomUUID(), kind: "blank" };
}

function hostOf(url: string) {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function revealTab(trigger: HTMLButtonElement | null) {
  trigger?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function replaceActiveBlankOrAppend(
  prev: PanelState,
  newTab: RightTab,
  activate: boolean,
): PanelState {
  const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
  if (activate && activeTab?.kind === "blank") {
    return {
      tabs: prev.tabs.map((tab) => (tab.id === activeTab.id ? newTab : tab)),
      activeTabId: newTab.id,
    };
  }
  return {
    tabs: [...prev.tabs, newTab],
    activeTabId: activate ? newTab.id : prev.activeTabId,
  };
}

function focusExistingTab(
  prev: PanelState,
  existingId: string,
  activate: boolean,
  updatedTab?: RightTab,
): PanelState {
  const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
  const dropBlankId =
    activate && activeTab?.kind === "blank" && activeTab.id !== existingId && prev.tabs.length > 1
      ? activeTab.id
      : undefined;
  const tabs = prev.tabs
    .filter((tab) => tab.id !== dropBlankId)
    .map((tab) => (tab.id === existingId && updatedTab ? updatedTab : tab));
  return {
    tabs,
    activeTabId: activate ? existingId : prev.activeTabId,
  };
}

export function CodingRightPanel({
  panelRef,
  open,
  expanded,
  currentProject,
  titlebar,
  onToggleExpand,
  onClose,
  onOpenInTerminal,
}: {
  panelRef?: Ref<CodingRightPanelHandle>;
  open: boolean;
  expanded: boolean;
  currentProject?: string;
  titlebar: HTMLDivElement | null;
  onToggleExpand: () => void;
  onClose: () => void;
  onOpenInTerminal: (project: string, dir: string) => void;
}) {
  const [state, setState] = useState<PanelState>(() => {
    const initial = createBlankTab();
    return { tabs: [initial], activeTabId: initial.id };
  });
  const tabsRef = useRef(state.tabs);
  tabsRef.current = state.tabs;

  const openFeature = useCallback(
    (kind: Exclude<RightTabKind, "blank">, options?: OpenFeatureOptions) => {
      const targetProject = options?.project ?? currentProject;
      const activate = options?.activate !== false;
      setState((prev) => {
        if (kind === "terminal") {
          if (!targetProject) return prev;
          if (options?.command) {
            return replaceActiveBlankOrAppend(
              prev,
              {
                id: crypto.randomUUID(),
                kind: "terminal",
                project: targetProject,
                title: options.title,
                command: options.command,
              },
              activate,
            );
          }
          const existing = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "terminal" }> =>
              tab.kind === "terminal" && tab.project === targetProject,
          );
          if (existing) return focusExistingTab(prev, existing.id, activate);
          return replaceActiveBlankOrAppend(
            prev,
            {
              id: crypto.randomUUID(),
              kind: "terminal",
              project: targetProject,
              title: options?.title,
            },
            activate,
          );
        }

        if (kind === "browser") {
          const requestedId = options?.id;
          const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
          if (requestedId) {
            const existing = prev.tabs.find((tab) => tab.id === requestedId);
            if (existing) {
              const updated =
                existing.kind === "browser" && options?.url && !existing.url && !existing.initialUrl
                  ? { ...existing, initialUrl: options.url }
                  : undefined;
              return focusExistingTab(prev, existing.id, activate, updated);
            }
            if (
              activate &&
              activeTab?.kind === "browser" &&
              !activeTab.url &&
              !activeTab.initialUrl
            ) {
              const replacement: RightTab = {
                id: requestedId,
                kind: "browser",
                project: targetProject,
                initialUrl: options?.url,
              };
              return {
                tabs: prev.tabs.map((tab) => (tab.id === activeTab.id ? replacement : tab)),
                activeTabId: requestedId,
              };
            }
            return replaceActiveBlankOrAppend(
              prev,
              {
                id: requestedId,
                kind: "browser",
                project: targetProject,
                initialUrl: options?.url,
              },
              activate,
            );
          }

          if (
            options?.url &&
            activeTab?.kind === "browser" &&
            activeTab.project === targetProject &&
            !activeTab.url &&
            !activeTab.initialUrl
          ) {
            return {
              ...prev,
              tabs: prev.tabs.map((tab) =>
                tab.id === activeTab.id && tab.kind === "browser"
                  ? { ...tab, initialUrl: options.url }
                  : tab,
              ),
            };
          }
          return replaceActiveBlankOrAppend(
            prev,
            {
              id: crypto.randomUUID(),
              kind: "browser",
              project: targetProject,
              initialUrl: options?.url,
            },
            activate,
          );
        }

        if (kind === "files") {
          if (!targetProject) return prev;
          const existing = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "files" }> =>
              tab.kind === "files" && tab.project === targetProject,
          );
          if (existing) return focusExistingTab(prev, existing.id, activate);
          return replaceActiveBlankOrAppend(
            prev,
            { id: crypto.randomUUID(), kind: "files", project: targetProject },
            activate,
          );
        }

        if (kind === "git") {
          const existing = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "git" }> => tab.kind === "git",
          );
          if (existing) {
            return focusExistingTab(prev, existing.id, activate, {
              ...existing,
              refreshNonce: existing.refreshNonce + 1,
              ...(options?.initialView ? { initialView: options.initialView } : {}),
            });
          }
          return replaceActiveBlankOrAppend(
            prev,
            {
              id: crypto.randomUUID(),
              kind: "git",
              refreshNonce: 1,
              ...(options?.initialView ? { initialView: options.initialView } : {}),
            },
            activate,
          );
        }

        if (kind === "notes") {
          // notes 单例，避免多个笔记编辑器实例互相覆盖。
          const existingNotes = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "notes" }> => tab.kind === "notes",
          );
          if (existingNotes) return focusExistingTab(prev, existingNotes.id, activate);
          return replaceActiveBlankOrAppend(
            prev,
            { id: crypto.randomUUID(), kind: "notes" },
            activate,
          );
        }

        // canvas 单例，避免多个 Excalidraw 实例同时编辑同一张画布互相覆盖。
        const existingCanvas = prev.tabs.find(
          (tab): tab is Extract<RightTab, { kind: "canvas" }> => tab.kind === "canvas",
        );
        if (existingCanvas) return focusExistingTab(prev, existingCanvas.id, activate);
        return replaceActiveBlankOrAppend(
          prev,
          { id: crypto.randomUUID(), kind: "canvas" },
          activate,
        );
      });
    },
    [currentProject],
  );

  const focusTab = useCallback((id: string) => {
    if (!tabsRef.current.some((tab) => tab.id === id)) return false;
    setState((prev) =>
      prev.tabs.some((tab) => tab.id === id) ? { ...prev, activeTabId: id } : prev,
    );
    return true;
  }, []);

  const closeTab = useCallback((id: string) => {
    setState((prev) => {
      const index = prev.tabs.findIndex((tab) => tab.id === id);
      if (index < 0) return prev;
      const remaining = prev.tabs.filter((tab) => tab.id !== id);
      if (remaining.length === 0) {
        if (prev.tabs[0]?.kind === "blank") return prev;
        const blank = createBlankTab();
        return { tabs: [blank], activeTabId: blank.id };
      }
      const nextActiveId =
        prev.activeTabId === id
          ? (remaining[index]?.id ?? remaining.at(-1)?.id ?? prev.activeTabId)
          : prev.activeTabId;
      return { tabs: remaining, activeTabId: nextActiveId };
    });
  }, []);

  useImperativeHandle(panelRef, () => ({ openFeature, focusTab, closeTab }), [
    openFeature,
    focusTab,
    closeTab,
  ]);

  const addBlankTab = () => {
    setState((prev) => {
      const active = prev.tabs.find((tab) => tab.id === prev.activeTabId);
      if (active?.kind === "blank") return prev;
      const blank = createBlankTab();
      return { tabs: [...prev.tabs, blank], activeTabId: blank.id };
    });
  };

  const { tabs, activeTabId } = state;
  const terminalTabs = tabs.filter((tab) => tab.kind === "terminal");
  const terminalCount = terminalTabs.length;
  const canCloseAny = !(tabs.length === 1 && tabs[0]?.kind === "blank");

  const tabMeta = (tab: RightTab): { label: string; title: string; icon: ReactNode } => {
    switch (tab.kind) {
      case "blank":
        return {
          label: "新标签页",
          title: "新标签页",
          icon: <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      case "terminal": {
        const index = terminalTabs.findIndex((item) => item.id === tab.id) + 1;
        const label = tab.title ?? (terminalCount > 1 ? `终端 ${index}` : "终端");
        return {
          label,
          title: label,
          icon: <Terminal aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      }
      case "git":
        return {
          label: "Git",
          title: "Git",
          icon: <GitBranch aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      case "browser": {
        const label = tab.url ? tab.title || hostOf(tab.url) : "浏览器";
        return {
          label,
          title: tab.url || "浏览器",
          icon:
            tab.loading && tab.url ? (
              <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
            ) : (
              <Globe aria-hidden="true" className="size-3.5 shrink-0" />
            ),
        };
      }
      case "files":
        return {
          label: "文件",
          title: "文件",
          icon: <FolderOpen aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      case "notes": {
        const label = tab.title || "笔记";
        return {
          label,
          title: label,
          icon: tab.icon ? (
            <PageIcon icon={tab.icon} />
          ) : (
            <NotebookText aria-hidden="true" className="size-3.5 shrink-0" />
          ),
        };
      }
      case "canvas": {
        const label = tab.title || "画布";
        return {
          label,
          title: label,
          icon: <PenTool aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      }
    }
  };

  const headerTabs = (
    <>
      <div
        role="tablist"
        aria-label="右边栏标签"
        className="flex min-w-0 items-center gap-1 overflow-x-auto"
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const { label, title, icon } = tabMeta(tab);
          return (
            <div
              key={tab.id}
              className={cn(
                "flex max-w-44 shrink-0 items-center rounded-md",
                canCloseAny && "pr-1",
                isActive && "bg-accent",
              )}
            >
              <button
                ref={isActive ? revealTab : undefined}
                type="button"
                role="tab"
                aria-selected={isActive}
                title={title}
                onClick={() => setState((prev) => ({ ...prev, activeTabId: tab.id }))}
                onKeyDown={(event) => {
                  if (event.key !== "Delete" || !canCloseAny) return;
                  event.preventDefault();
                  closeTab(tab.id);
                }}
                className="flex h-6 min-w-0 items-center gap-1.5 px-2 text-sm outline-none focus-visible:underline"
              >
                {icon}
                <span className="truncate">{label}</span>
              </button>
              {canCloseAny && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`关闭 ${label}`}
                  onClick={() => closeTab(tab.id)}
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </div>
          );
        })}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="新建标签页"
        title="新建标签页"
        onClick={addBlankTab}
      >
        <Plus aria-hidden="true" />
      </Button>
    </>
  );

  const controls: CodingPanelControls = {
    expanded,
    titlebar,
    onToggleExpand,
    onClose,
  };

  return (
    <div id="coding-right-panel" className="h-full min-h-0 bg-background">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const activeTitlebar = isActive ? titlebar : null;
        const tabControls: CodingPanelControls = {
          ...controls,
          titlebar: activeTitlebar,
        };

        if (tab.kind === "blank") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <RightPanelLauncher
                showHeader={isActive}
                headerTabs={headerTabs}
                currentProject={currentProject}
                onSelect={(kind) => openFeature(kind)}
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "git") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <CodingGitPanel
                key={currentProject}
                project={currentProject}
                refreshNonce={tab.refreshNonce}
                initialView={tab.initialView}
                showHeader={isActive}
                headerTabs={headerTabs}
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "notes") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <CodingNotesPanel
                showHeader={isActive}
                headerTabs={headerTabs}
                onNoteChange={(note) =>
                  setState((prev) => {
                    const nextTitle = note?.title;
                    const nextIcon = note?.icon;
                    const target = prev.tabs.find(
                      (item): item is Extract<RightTab, { kind: "notes" }> =>
                        item.id === tab.id && item.kind === "notes",
                    );
                    if (!target || (target.title === nextTitle && target.icon === nextIcon)) {
                      return prev;
                    }
                    return {
                      ...prev,
                      tabs: prev.tabs.map((item) =>
                        item.id === tab.id && item.kind === "notes"
                          ? { ...item, title: nextTitle, icon: nextIcon }
                          : item,
                      ),
                    };
                  })
                }
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "canvas") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <CodingCanvasPanel
                visible={open && isActive}
                showHeader={isActive}
                headerTabs={headerTabs}
                onCanvasChange={(canvas) =>
                  setState((prev) => {
                    const nextTitle = canvas?.title;
                    const target = prev.tabs.find(
                      (item): item is Extract<RightTab, { kind: "canvas" }> =>
                        item.id === tab.id && item.kind === "canvas",
                    );
                    if (!target || target.title === nextTitle) return prev;
                    return {
                      ...prev,
                      tabs: prev.tabs.map((item) =>
                        item.id === tab.id && item.kind === "canvas"
                          ? { ...item, title: nextTitle }
                          : item,
                      ),
                    };
                  })
                }
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "terminal") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <Suspense
                fallback={
                  <LoadingTabFallback
                    title="终端"
                    showHeader={isActive}
                    headerTabs={headerTabs}
                    {...tabControls}
                  >
                    正在加载终端…
                  </LoadingTabFallback>
                }
              >
                <CodingTerminal
                  project={tab.project}
                  command={tab.command}
                  visible={open && isActive}
                  showHeader={isActive}
                  headerTabs={headerTabs}
                  {...tabControls}
                />
              </Suspense>
            </div>
          );
        }

        if (tab.kind === "browser") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <Suspense
                fallback={
                  <LoadingTabFallback
                    title="浏览器"
                    showHeader={isActive}
                    headerTabs={headerTabs}
                    {...tabControls}
                  >
                    正在加载浏览器…
                  </LoadingTabFallback>
                }
              >
                <CodingBrowserPanel
                  tabId={tab.id}
                  project={tab.project}
                  initialUrl={tab.initialUrl}
                  visible={open && isActive}
                  showHeader={isActive}
                  headerTabs={headerTabs}
                  onRunCommand={
                    tab.project
                      ? (title, command) =>
                          openFeature("terminal", {
                            project: tab.project,
                            title,
                            command,
                            activate: false,
                          })
                      : undefined
                  }
                  onOpenUrl={(url) =>
                    openFeature("browser", {
                      ...(tab.project ? { project: tab.project } : {}),
                      url,
                      activate: true,
                    })
                  }
                  onMetaChange={(meta) =>
                    setState((prev) => {
                      const target = prev.tabs.find(
                        (item): item is Extract<RightTab, { kind: "browser" }> =>
                          item.id === tab.id && item.kind === "browser",
                      );
                      if (
                        !target ||
                        (target.url === meta.url &&
                          target.title === meta.title &&
                          target.loading === meta.loading)
                      ) {
                        return prev;
                      }
                      return {
                        ...prev,
                        tabs: prev.tabs.map((item) =>
                          item.id === tab.id && item.kind === "browser"
                            ? { ...item, ...meta }
                            : item,
                        ),
                      };
                    })
                  }
                  {...tabControls}
                />
              </Suspense>
            </div>
          );
        }

        return (
          <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
            <Suspense
              fallback={
                <LoadingTabFallback
                  title="文件"
                  showHeader={isActive}
                  headerTabs={headerTabs}
                  {...tabControls}
                >
                  正在加载文件面板…
                </LoadingTabFallback>
              }
            >
              <CodingFilesPanel
                project={tab.project}
                showHeader={isActive}
                headerTabs={headerTabs}
                onOpenInTerminal={(dir) => onOpenInTerminal(tab.project, dir)}
                {...tabControls}
              />
            </Suspense>
          </div>
        );
      })}
    </div>
  );
}

function LoadingTabFallback({
  title,
  showHeader,
  headerTabs,
  children,
  ...controls
}: {
  title: string;
  showHeader: boolean;
  headerTabs: ReactNode;
  children: string;
} & CodingPanelControls) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {showHeader && (
        <CodingPanelHeader title={title} closeLabel="收起右边栏" tabs={headerTabs} {...controls} />
      )}
      <p role="status" className="p-3 text-sm text-muted-foreground">
        {children}
      </p>
    </div>
  );
}

type LauncherItem = {
  kind: Exclude<RightTabKind, "blank">;
  title: string;
  description: string;
  icon: LucideIcon;
  requiresProject: boolean;
};

const LAUNCHER_ITEMS: LauncherItem[] = [
  {
    kind: "terminal",
    title: "终端",
    description: "在项目目录中运行命令",
    icon: Terminal,
    requiresProject: true,
  },
  {
    kind: "git",
    title: "Git",
    description: "查看分支、提交与改动",
    icon: GitBranch,
    requiresProject: false,
  },
  {
    kind: "browser",
    title: "浏览器",
    description: "预览本地服务或打开网页",
    icon: Globe,
    requiresProject: false,
  },
  {
    kind: "files",
    title: "文件",
    description: "浏览本地目录并编辑文件",
    icon: FolderOpen,
    requiresProject: true,
  },
  {
    kind: "notes",
    title: "笔记",
    description: "边聊边看、边记本地笔记",
    icon: NotebookText,
    requiresProject: false,
  },
  {
    kind: "canvas",
    title: "画布",
    description: "边聊边画、编辑本地画布",
    icon: PenTool,
    requiresProject: false,
  },
];

function RightPanelLauncher({
  showHeader,
  headerTabs,
  currentProject,
  onSelect,
  ...controls
}: {
  showHeader: boolean;
  headerTabs: ReactNode;
  currentProject?: string;
  onSelect: (kind: Exclude<RightTabKind, "blank">) => void;
} & CodingPanelControls) {
  return (
    <aside aria-label="右边栏" className="flex h-full min-h-0 flex-col bg-background">
      {showHeader && (
        <CodingPanelHeader title="右边栏" closeLabel="收起右边栏" tabs={headerTabs} {...controls} />
      )}
      <div className="@container flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
        <div className="flex w-full max-w-md flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-medium text-foreground">添加功能页</h2>
            <p className="text-xs text-muted-foreground">
              {currentProject
                ? "选择一个功能添加到当前标签页，也可继续点击右上角 + 新建更多标签页。"
                : "当前未选择项目，项目相关功能需先在左侧选择项目后可用。"}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 @sm:grid-cols-2">
            {LAUNCHER_ITEMS.map((item) => {
              const Icon = item.icon;
              const disabled = item.requiresProject && !currentProject;
              return (
                <button
                  key={item.kind}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelect(item.kind)}
                  className="flex items-start gap-3 rounded-lg border border-border bg-card/50 p-3 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
                >
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                    <Icon aria-hidden="true" className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-foreground">{item.title}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {disabled ? "需先选择项目" : item.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
