import { Copy, Ellipsis, Folder, FolderOpen, RefreshCw, SquarePen } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";

const STORAGE_KEY = "sololab.coding.recentProjects";
const MAX_PROJECTS = 20;

export function readRecentProjects(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return [
      ...new Set(
        stored.filter((path): path is string => typeof path === "string" && path.startsWith("/")),
      ),
    ].slice(0, MAX_PROJECTS);
  } catch {
    return [];
  }
}

export function rememberProject(projects: string[], path: string): string[] {
  const next = [path, ...projects.filter((project) => project !== path)].slice(0, MAX_PROJECTS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 浏览器禁止写入时，当前窗口仍然可以选项目。
  }
  return next;
}

export function projectName(path: string) {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

export function ProjectPicker({
  projects,
  expandedProjects,
  disabled,
  onToggle,
  onNewThread,
  onRefresh,
  onCopyPath,
  renderThreads,
}: {
  projects: string[];
  expandedProjects: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (path: string) => void;
  onNewThread: (path: string) => void;
  onRefresh: (path: string) => void;
  onCopyPath: (path: string) => void;
  renderThreads: (path: string) => ReactNode;
}) {
  return (
    <ul aria-label="项目目录" className="flex min-w-0 flex-col gap-1">
      {projects.map((path) => (
        <li key={path} className="min-w-0">
          <div className="group/project flex min-w-0 items-center rounded-lg hover:bg-foreground/20 has-[[data-state=open]]:bg-foreground/20">
            <Button
              className="min-w-0 flex-1 justify-start gap-2 enabled:hover:cursor-pointer! hover:bg-transparent! aria-expanded:bg-transparent!"
              variant="ghost"
              aria-expanded={expandedProjects.has(path)}
              title={path}
              disabled={disabled}
              onClick={() => onToggle(path)}
            >
              {expandedProjects.has(path) ? <FolderOpen /> : <Folder />}
              <span className="min-w-0 flex-1 truncate text-left">{projectName(path)}</span>
            </Button>
            <div className="flex shrink-0 items-center pr-1 opacity-0 group-hover/project:opacity-100 has-[:focus-visible]:opacity-100 has-[[data-state=open]]:opacity-100">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="hover:bg-foreground/20! aria-expanded:bg-foreground/20!"
                    aria-label={`${projectName(path)}的项目选项`}
                    title="更多"
                    disabled={disabled}
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-max! whitespace-nowrap">
                  <DropdownMenuItem onSelect={() => onRefresh(path)}>
                    <RefreshCw /> 刷新项目会话
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onCopyPath(path)}>
                    <Copy /> 复制项目路径
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                variant="ghost"
                size="icon-xs"
                className="hover:bg-foreground/20!"
                aria-label={`在 ${projectName(path)} 新建聊天`}
                title="从项目新建聊天"
                disabled={disabled}
                onClick={() => onNewThread(path)}
              >
                <SquarePen />
              </Button>
            </div>
          </div>
          {expandedProjects.has(path) && renderThreads(path)}
        </li>
      ))}
    </ul>
  );
}
