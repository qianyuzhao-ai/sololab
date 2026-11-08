import { Folder, FolderOpen, SquarePen } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import { type RowAction, RowContextMenu, RowMenuButton } from "./row-actions.tsx";

const STORAGE_KEY = "sololab.coding.recentProjects";
const HIDDEN_KEY = "sololab.coding.hiddenProjects";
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
  // 重新选了这个目录，就不再藏着它。
  writeHiddenProjects(readHiddenProjects().filter((hidden) => hidden !== path));
  return next;
}

/** 「从列表中移除」的项目。Codex 里这个目录的会话还在，只是左栏不再列出来。 */
export function readHiddenProjects(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
}

function writeHiddenProjects(paths: string[]) {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(paths));
  } catch {
    // 存不了就只在这次生效。
  }
}

/** 把项目从左栏移除：从最近列表里删掉，并记进隐藏列表（免得从会话记录里又被找回来）。 */
export function forgetProject(projects: string[], path: string): string[] {
  const next = projects.filter((project) => project !== path);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 同上。
  }
  writeHiddenProjects([...new Set([...readHiddenProjects(), path])]);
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
  actions,
  renderThreads,
}: {
  projects: string[];
  expandedProjects: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (path: string) => void;
  onNewThread: (path: string) => void;
  /** 项目的操作，「…」菜单和右键菜单共用。 */
  actions: (path: string) => RowAction[];
  renderThreads: (path: string) => ReactNode;
}) {
  return (
    <ul aria-label="项目目录" className="flex min-w-0 flex-col gap-1">
      {projects.map((path) => (
        <li key={path} className="min-w-0">
          <RowContextMenu actions={actions(path)} disabled={disabled}>
            <div className="group/project flex min-w-0 items-center rounded-lg hover:bg-foreground/20 has-[[data-state=open]]:bg-foreground/20">
              <Button
                className="min-w-0 flex-1 justify-start gap-2 hover:bg-transparent! aria-expanded:bg-transparent!"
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
                <RowMenuButton
                  actions={actions(path)}
                  label={`${projectName(path)}的项目选项`}
                  disabled={disabled}
                />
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
          </RowContextMenu>
          {expandedProjects.has(path) && renderThreads(path)}
        </li>
      ))}
    </ul>
  );
}
