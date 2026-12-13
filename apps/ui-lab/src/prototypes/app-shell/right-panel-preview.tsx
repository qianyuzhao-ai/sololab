import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileCode2,
  GitBranch,
  Globe,
  NotebookPen,
  PenTool,
  Plus,
  RotateCw,
  Terminal,
  WrapText,
  X,
} from "lucide-react";
import { useState } from "react";
import {
  DEFAULT_DIFF_VIEW,
  DiffFileSection,
  DiffStat,
  type DiffViewOptions,
} from "@/components/diff-view.tsx";
import { FileTreeRow } from "@/components/file-tree.tsx";
import { Button } from "@/components/ui/button.tsx";
import { CodingPanelHeader } from "@/pages/coding/coding-panel-header.tsx";
import { MOCK_DIFF_ITEMS, MOCK_FILE_ENTRIES, type RightToolId } from "./mock-data.ts";

export type RightTab = {
  id: string;
  kind: RightToolId;
};

export const RIGHT_TOOL_META: Record<
  Exclude<RightToolId, "blank">,
  { label: string; description: string; icon: typeof Terminal }
> = {
  browser: { label: "浏览器", description: "预览与调试本地网页", icon: Globe },
  git: { label: "Git", description: "查看变更 Diff 与分支状态", icon: GitBranch },
  files: { label: "文件", description: "浏览项目目录与源码", icon: FileCode2 },
  terminal: { label: "终端", description: "运行命令与开发服务", icon: Terminal },
  notes: { label: "笔记", description: "关联项目文档与记录", icon: NotebookPen },
  canvas: { label: "画布", description: "架构草图与流程图", icon: PenTool },
};

export const RIGHT_TOOL_ORDER: Exclude<RightToolId, "blank">[] = [
  "browser",
  "git",
  "files",
  "terminal",
  "notes",
  "canvas",
];

function RightPanelLauncher({
  onSelect,
}: {
  onSelect: (kind: Exclude<RightToolId, "blank">) => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="@container flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
        <div className="w-full max-w-md space-y-3">
          <div className="text-center">
            <h3 className="text-sm font-medium text-foreground">打开工作区工具</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              选择一个面板在此标签页打开，或点击顶栏 + 新建更多标签
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2.5 @sm:grid-cols-2">
            {RIGHT_TOOL_ORDER.map((kind) => {
              const meta = RIGHT_TOOL_META[kind];
              const Icon = meta.icon;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onSelect(kind)}
                  className="flex cursor-pointer items-center gap-3 rounded-xl border border-border/80 bg-surface-elevated/60 p-3 text-left transition-colors hover:border-foreground/20 hover:bg-accent"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border/60 bg-background text-muted-foreground">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {meta.label}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {meta.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function GitPanelMock() {
  const [openFiles, setOpenFiles] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(MOCK_DIFF_ITEMS.map((item) => [item.file.path, true])),
  );
  const [options, setOptions] = useState<DiffViewOptions>(DEFAULT_DIFF_VIEW);

  const totalAdditions = MOCK_DIFF_ITEMS.reduce((sum, item) => sum + item.parsed.additions, 0);
  const totalDeletions = MOCK_DIFF_ITEMS.reduce((sum, item) => sum + item.parsed.deletions, 0);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <GitBranch className="size-3.5 text-muted-foreground" />
            style/agent-output-ui
          </span>
          <DiffStat additions={totalAdditions} deletions={totalDeletions} />
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon-xs"
            variant={options.sideBySide ? "secondary" : "ghost"}
            onClick={() => setOptions((prev) => ({ ...prev, sideBySide: !prev.sideBySide }))}
            title="切换并排 / 统一视图"
          >
            <Columns2 className="size-3.5" />
          </Button>
          <Button
            size="icon-xs"
            variant={options.wrap ? "secondary" : "ghost"}
            onClick={() => setOptions((prev) => ({ ...prev, wrap: !prev.wrap }))}
            title="切换自动换行"
          >
            <WrapText className="size-3.5" />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {MOCK_DIFF_ITEMS.map(({ file, parsed }) => (
          <DiffFileSection
            key={file.path}
            file={file}
            diff={parsed}
            open={Boolean(openFiles[file.path])}
            onOpenChange={(open) => setOpenFiles((prev) => ({ ...prev, [file.path]: open }))}
            options={options}
          />
        ))}
      </div>
    </div>
  );
}

function FilesPanelMock() {
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(
    () => new Set(["apps", "apps/web", "apps/ui-lab"]),
  );
  const [selectedPath, setSelectedPath] = useState("apps/web/src/pages/app-shell.tsx");

  const visibleEntries = MOCK_FILE_ENTRIES.filter((entry) => {
    if (entry.depth === 0) return true;
    const parts = entry.path.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      const parentPath = parts.slice(0, i).join("/");
      const parentEntry = MOCK_FILE_ENTRIES.find((item) => item.path === parentPath);
      if (parentEntry?.isDirectory && !expandedDirs.has(parentPath)) return false;
    }
    return true;
  });

  const activeFile = MOCK_FILE_ENTRIES.find((item) => item.path === selectedPath);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 text-xs text-muted-foreground">
        <span className="truncate font-mono text-foreground">{selectedPath}</span>
        <span>UTF-8</span>
      </div>
      <div className="@container flex min-h-0 flex-1 overflow-hidden">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-foreground">
          <pre className="whitespace-pre-wrap">{activeFile?.content ?? "// 选择文件查看源码"}</pre>
        </div>
        <nav className="hidden w-56 shrink-0 overflow-y-auto border-l border-border/60 p-1.5 @md:block">
          {visibleEntries.map((entry) => (
            <FileTreeRow
              key={entry.path}
              name={entry.name}
              path={entry.path}
              depth={entry.depth}
              isDirectory={entry.isDirectory}
              expanded={expandedDirs.has(entry.path)}
              selected={entry.path === selectedPath}
              mark={entry.mark}
              changed={entry.changed}
              onClick={() => {
                if (entry.isDirectory) {
                  setExpandedDirs((prev) => {
                    const next = new Set(prev);
                    if (next.has(entry.path)) next.delete(entry.path);
                    else next.add(entry.path);
                    return next;
                  });
                } else {
                  setSelectedPath(entry.path);
                }
              }}
            />
          ))}
        </nav>
      </div>
    </div>
  );
}

/**
 * 右侧栏真实外壳视图：
 * 使用主应用的 CodingPanelHeader、真实标签胶囊样式、6 宫格启动页、
 * 真实 DiffFileSection（Git）和真实 FileTreeRow（文件树）。
 */
export function RightPanelView({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onAddBlankTab,
  onReplaceTabKind,
}: {
  tabs: RightTab[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onAddBlankTab: () => void;
  onReplaceTabKind: (id: string, kind: Exclude<RightToolId, "blank">) => void;
}) {
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  const activeKind = activeTab?.kind ?? "blank";
  const activeTitle = activeKind === "blank" ? "新标签页" : RIGHT_TOOL_META[activeKind].label;

  return (
    <div id="coding-right-panel" className="flex h-full min-h-0 flex-col bg-background">
      <CodingPanelHeader
        title={activeTitle}
        tabs={
          <div
            role="tablist"
            className="no-scrollbar relative flex min-w-0 items-center gap-1 overflow-x-auto"
          >
            {tabs.map((tab) => {
              const active = tab.id === activeTab?.id;
              const meta = tab.kind === "blank" ? null : RIGHT_TOOL_META[tab.kind];
              const Icon = meta?.icon;
              return (
                <div
                  key={tab.id}
                  className={`group flex h-[26px] max-w-44 shrink-0 touch-none items-center gap-1 rounded-[7px] pr-1 pl-2 text-xs transition-colors select-none ${
                    active
                      ? "bg-muted/85 font-medium text-foreground shadow-[inset_0_0_0_1px_var(--border)] dark:bg-surface-elevated"
                      : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectTab(tab.id)}
                    className="flex min-w-0 cursor-pointer items-center gap-1.5"
                  >
                    {Icon ? <Icon className="size-3.5 shrink-0" /> : null}
                    <span className="truncate">{meta?.label ?? "新标签"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloseTab(tab.id)}
                    className="cursor-pointer rounded p-0.5 opacity-60 hover:bg-background/70 hover:opacity-100"
                    title="关闭标签"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              );
            })}
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={onAddBlankTab}
              title="新建工具标签页"
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </Button>
          </div>
        }
      />

      <div className="min-h-0 flex-1 overflow-hidden border-t border-border/60">
        {activeKind === "blank" && activeTab && (
          <RightPanelLauncher onSelect={(kind) => onReplaceTabKind(activeTab.id, kind)} />
        )}
        {activeKind === "git" && <GitPanelMock />}
        {activeKind === "files" && <FilesPanelMock />}
        {activeKind === "terminal" && (
          <div className="flex h-full min-h-0 flex-col bg-background px-3 py-2 font-mono text-xs leading-relaxed">
            <div className="text-muted-foreground">
              hugo@macbook ~/Developer/sololab (style/agent-output-ui)
            </div>
            <div className="mt-2 text-foreground">$ pnpm dev:ui</div>
            <div className="mt-1 text-green-600 dark:text-green-400">
              VITE v8.3.5 ready in 138 ms
            </div>
            <div className="text-muted-foreground"> ➜ Local: http://localhost:5174/</div>
            <div className="mt-3 text-foreground">$ pnpm --filter @sololab/ui-lab typecheck</div>
            <div className="mt-1 text-green-600 dark:text-green-400">✓ 0 errors</div>
            <div className="mt-3 flex items-center gap-1.5 text-foreground">
              <span>$</span>
              <span className="inline-block h-3.5 w-1.5 animate-pulse bg-foreground/70" />
            </div>
          </div>
        )}
        {activeKind === "browser" && (
          <div className="flex h-full min-h-0 flex-col bg-background">
            <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border/60 px-2">
              <Button size="icon-xs" variant="ghost" disabled>
                <ChevronLeft className="size-3.5" />
              </Button>
              <Button size="icon-xs" variant="ghost" disabled>
                <ChevronRight className="size-3.5" />
              </Button>
              <Button size="icon-xs" variant="ghost">
                <RotateCw className="size-3.5" />
              </Button>
              <div className="flex h-7 min-w-0 flex-1 items-center justify-center rounded-lg border border-border/75 bg-surface-elevated/60 px-3 text-[13px] text-foreground">
                <span className="truncate font-mono text-xs">http://localhost:5174/</span>
              </div>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
              <Globe className="size-7 opacity-40" />
              <div className="font-medium text-foreground">内置浏览器面板</div>
              <div>用于观察地址栏、边框层次与右侧分栏比例</div>
            </div>
          </div>
        )}
        {activeKind === "notes" && (
          <div className="flex h-full min-h-0 bg-background">
            <aside className="hidden w-44 shrink-0 border-r border-border/60 p-2 text-xs @md:block">
              <div className="mb-1.5 px-2 text-[11px] font-medium text-muted-foreground">
                项目笔记
              </div>
              <div className="rounded-md bg-accent px-2 py-1.5 font-medium text-foreground">
                📐 外壳改版要点
              </div>
              <div className="mt-0.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent/50">
                📝 排版细节清单
              </div>
            </aside>
            <div className="min-w-0 flex-1 overflow-y-auto p-5 text-sm">
              <h3 className="text-base font-semibold text-foreground">主窗口外壳改版记录</h3>
              <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
                <li>顶栏已精简：移除右侧 6 个快捷入口，左右开关更换为大圆角短竖线图标</li>
                <li>中栏与右栏均为 12px 圆角浮卡 + 6px 外框留白</li>
                <li>左侧栏已接入真实 CodingSidebarList，中栏已接入真实 CodingSplitView</li>
              </ul>
            </div>
          </div>
        )}
        {activeKind === "canvas" && (
          <div className="flex h-full min-h-0 flex-col bg-background">
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-border/60 px-3 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">架构草图 · Excalidraw</span>
              <span>100%</span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-muted/15 p-6 text-center text-xs text-muted-foreground">
              <PenTool className="size-7 opacity-40" />
              <div className="font-medium text-foreground">画布面板占位</div>
              <div>用于观察右侧栏加载画布时的容器留白与顶栏协调性</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
