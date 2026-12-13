import { FileCode2, Folder, GitBranch, Globe, NotebookPen, PenTool, Terminal } from "lucide-react";
import { MOCK_FILE_TREE, MOCK_GIT_CHANGES, type RightToolId } from "./mock-data.ts";

export function RightPanelPreview({ activeTool }: { activeTool: RightToolId }) {
  if (activeTool === "terminal") {
    return (
      <div className="flex h-full flex-col bg-background p-4 font-mono text-xs leading-relaxed">
        <div className="text-muted-foreground">
          hugo@macbook ~/Developer/sololab (style/agent-output-ui)
        </div>
        <div className="mt-2 text-foreground">$ pnpm dev:ui</div>
        <div className="mt-1 text-green-600 dark:text-green-400">VITE v8.3.5 ready in 138 ms</div>
        <div className="text-muted-foreground"> ➜ Local: http://localhost:5174/</div>
        <div className="mt-3 text-foreground">$ pnpm --filter @sololab/ui-lab typecheck</div>
        <div className="mt-1 text-green-600 dark:text-green-400">✓ 0 errors</div>
        <div className="mt-3 flex items-center gap-1.5 text-foreground">
          <span>$</span>
          <span className="inline-block h-3.5 w-1.5 animate-pulse bg-foreground/70" />
        </div>
      </div>
    );
  }

  if (activeTool === "git") {
    return (
      <div className="flex h-full flex-col overflow-y-auto p-3 text-xs">
        <div className="mb-2 flex items-center justify-between px-1 text-muted-foreground">
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <GitBranch className="size-3.5" />
            style/agent-output-ui
          </span>
          <span>{MOCK_GIT_CHANGES.length} 个变更文件</span>
        </div>
        <div className="space-y-1">
          {MOCK_GIT_CHANGES.map((file) => (
            <div
              key={file.path}
              className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
            >
              <span className="min-w-0 truncate font-mono text-foreground">{file.path}</span>
              <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
                <span className="text-green-600 dark:text-green-400">+{file.added}</span>
                {file.removed > 0 && (
                  <span className="text-red-600 dark:text-red-400">-{file.removed}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (activeTool === "files") {
    return (
      <div className="flex h-full flex-col overflow-y-auto p-3 text-xs">
        <div className="mb-2 px-1 text-muted-foreground">项目文件树（示例）</div>
        <div className="space-y-0.5 font-mono">
          {MOCK_FILE_TREE.map((item) => (
            <div
              key={item.name}
              style={{ paddingLeft: `${item.depth * 14 + 8}px` }}
              className="flex items-center gap-1.5 rounded-md py-1 pr-2 hover:bg-accent"
            >
              {item.kind === "dir" ? (
                <Folder className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate text-foreground">{item.name}</span>
              {"modified" in item && item.modified && (
                <span className="ml-auto text-[10px] font-sans text-amber-600 dark:text-amber-400">
                  M
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (activeTool === "browser") {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
          <Globe className="size-3.5" />
          <span className="flex-1 truncate rounded-md bg-muted px-2 py-1 font-mono text-foreground">
            http://localhost:5174/
          </span>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
          <Globe className="size-7 opacity-40" />
          <div className="font-medium text-foreground">内置浏览器占位视图</div>
          <div>用于观察右侧栏加载网页时的顶栏、边距与分栏比例</div>
        </div>
      </div>
    );
  }

  if (activeTool === "notes") {
    return (
      <div className="flex h-full flex-col overflow-y-auto p-5 text-sm">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <NotebookPen className="size-3.5" />
          <span>关联笔记</span>
        </div>
        <h3 className="mt-2 text-base font-semibold text-foreground">外壳改版要点记录</h3>
        <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
          <li>顶部通栏高度与红绿灯对齐关系（当前 44px）</li>
          <li>左栏 / 中栏 / 右栏的 6px 外框留白与 12px 圆角浮卡对比</li>
          <li>深浅色模式下 sidebar 背景与主内容区背景的层次反差</li>
        </ul>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 bg-muted/20 p-6 text-center text-xs text-muted-foreground">
      <PenTool className="size-7 opacity-40" />
      <div className="font-medium text-foreground">画布占位视图（Excalidraw）</div>
      <div>用于核对右侧栏展开画布时的容器边框与留白</div>
    </div>
  );
}

export const RIGHT_TOOL_META: Record<RightToolId, { label: string; icon: typeof Terminal }> = {
  browser: { label: "浏览器", icon: Globe },
  git: { label: "Git", icon: GitBranch },
  files: { label: "文件", icon: FileCode2 },
  terminal: { label: "终端", icon: Terminal },
  notes: { label: "笔记", icon: NotebookPen },
  canvas: { label: "画布", icon: PenTool },
};

export const RIGHT_TOOL_ORDER: RightToolId[] = [
  "browser",
  "git",
  "files",
  "terminal",
  "notes",
  "canvas",
];
