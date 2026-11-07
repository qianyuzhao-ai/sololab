import { FolderOpen } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";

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
  project,
  disabled,
  onPick,
  onSelect,
}: {
  projects: string[];
  project?: string;
  disabled: boolean;
  onPick: () => void;
  onSelect: (path: string) => void;
}) {
  return (
    <section aria-label="项目" className="flex min-w-0 flex-col gap-2">
      <Button variant="outline" disabled={disabled} onClick={onPick}>
        <FolderOpen /> 选择目录
      </Button>
      {projects.length > 0 && (
        <ul className="flex max-h-40 flex-col gap-1 overflow-auto">
          {projects.map((path) => (
            <li key={path}>
              <Button
                className="w-full justify-start"
                variant={path === project ? "secondary" : "ghost"}
                aria-pressed={path === project}
                title={path}
                disabled={disabled}
                onClick={() => onSelect(path)}
              >
                <span className="truncate">{projectName(path)}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
