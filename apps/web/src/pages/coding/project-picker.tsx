import { Folder, FolderOpen, SquarePen } from "lucide-react";
import type { DragEvent, ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import { projectDisplayName } from "../../lib/coding/project-grouping.ts";
import { type RowAction, RowContextMenu, RowMenuButton } from "./row-actions.tsx";

export { projectDisplayName as projectName };

export function ProjectPicker({
  projects,
  expandedProjects,
  disabled,
  onToggle,
  onNewThread,
  onNewThreadDragStart,
  onNewThreadDragEnd,
  actions,
  renderThreads,
}: {
  projects: string[];
  expandedProjects: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (path: string) => void;
  onNewThread: (path: string) => void;
  onNewThreadDragStart?: (path: string, event: DragEvent<HTMLElement>) => void;
  onNewThreadDragEnd?: () => void;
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
                <span className="min-w-0 flex-1 truncate text-left">
                  {projectDisplayName(path)}
                </span>
              </Button>
              <div className="flex shrink-0 items-center pr-1 opacity-0 group-hover/project:opacity-100 has-[:focus-visible]:opacity-100 has-[[data-state=open]]:opacity-100">
                <RowMenuButton
                  actions={actions(path)}
                  label={`${projectDisplayName(path)}的项目选项`}
                  disabled={disabled}
                />
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="hover:bg-foreground/20!"
                  aria-label={`在 ${projectDisplayName(path)} 新建聊天`}
                  title="从项目新建聊天（可拖入右侧分屏）"
                  disabled={disabled}
                  draggable={!disabled && Boolean(onNewThreadDragStart)}
                  onDragStart={
                    onNewThreadDragStart ? (event) => onNewThreadDragStart(path, event) : undefined
                  }
                  onDragEnd={onNewThreadDragEnd}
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
