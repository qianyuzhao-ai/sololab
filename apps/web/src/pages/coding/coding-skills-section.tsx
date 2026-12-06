import type { SkillEntry, SkillsSnapshot } from "@sololab/desktop/api";
import {
  Copy,
  Eye,
  FileText,
  FolderOpen,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty.tsx";
import { Input } from "../../components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { type RowAction, RowMenuButton } from "./row-actions.tsx";

export type SkillStatusFilter = "all" | "enabled" | "disabled";

function shortenHome(targetPath: string): string {
  return targetPath.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

/** Skills 子工具栏：左侧显示全局目录与打开入口，右侧状态筛选 + 搜索框。 */
export function CodingSkillsToolbar({
  globalDir,
  globalDirExists,
  statusFilter,
  onStatusFilterChange,
  totalCount,
  enabledCount,
  disabledCount,
  keyword,
  onKeywordChange,
  onRevealDir,
}: {
  globalDir?: string;
  globalDirExists: boolean;
  statusFilter: SkillStatusFilter;
  onStatusFilterChange: (filter: SkillStatusFilter) => void;
  totalCount: number;
  enabledCount: number;
  disabledCount: number;
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  onRevealDir?: (dirPath: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <code data-selectable className="truncate font-mono">
          {globalDir ? shortenHome(globalDir) : "~/.agents/skills"}
        </code>
        {globalDir && onRevealDir && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!globalDirExists}
            title={globalDirExists ? `在 Finder 中打开 ${globalDir}` : "目录尚未创建"}
            onClick={() => onRevealDir(globalDir)}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <FolderOpen aria-hidden="true" /> 打开目录
          </Button>
        )}
      </div>

      <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-initial">
        <Select
          value={statusFilter}
          onValueChange={(value) => onStatusFilterChange(value as SkillStatusFilter)}
        >
          <SelectTrigger size="sm" aria-label="筛选 Skill 状态" className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="all" className="text-xs">
              全部 ({totalCount})
            </SelectItem>
            <SelectItem value="enabled" className="text-xs">
              已启用 ({enabledCount})
            </SelectItem>
            <SelectItem value="disabled" className="text-xs">
              已停用 ({disabledCount})
            </SelectItem>
          </SelectContent>
        </Select>

        <div className="relative min-w-44 flex-1 sm:w-64 sm:flex-initial">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="搜索 Skill"
            placeholder="搜索 Skill 名称或描述…"
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
            className="h-8 pl-8 text-sm"
          />
        </div>
      </div>
    </div>
  );
}

/** 插件页内的全局 `~/.agents/skills/` 高密度单行列表。 */
export function CodingSkillsSection({
  snapshot,
  loading = false,
  error = "",
  statusFilter,
  keyword,
  busyIds = new Set<string>(),
  canMutate = true,
  onToggleEnabled,
  onOpenDetail,
  onRevealPath,
  onCopyCommand,
  onCopyPath,
  onRemove,
  onOpenCreate,
  onOpenImport,
}: {
  snapshot?: SkillsSnapshot;
  loading?: boolean;
  error?: string;
  statusFilter: SkillStatusFilter;
  keyword: string;
  busyIds?: ReadonlySet<string>;
  canMutate?: boolean;
  onToggleEnabled?: (skill: SkillEntry, enabled: boolean) => void;
  onOpenDetail?: (skill: SkillEntry) => void;
  onRevealPath?: (targetPath: string) => void;
  onCopyCommand?: (skill: SkillEntry) => void;
  onCopyPath?: (skill: SkillEntry) => void;
  onRemove?: (skill: SkillEntry) => void;
  onOpenCreate?: () => void;
  onOpenImport?: () => void;
}) {
  const skills = snapshot?.skills ?? [];
  const normalizedQuery = keyword.trim().toLowerCase();

  const filteredSkills = useMemo(() => {
    return skills.filter((item) => {
      if (statusFilter === "enabled" && !item.enabled) return false;
      if (statusFilter === "disabled" && item.enabled) return false;
      if (!normalizedQuery) return true;
      return [item.name, item.dirName, item.description]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [normalizedQuery, skills, statusFilter]);

  return (
    <section aria-label="全局 Skills" className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" /> 正在扫描 ~/.agents/skills/ 目录…
        </p>
      ) : skills.length === 0 ? (
        <Card className="border-dashed border-border bg-muted/20 py-0 ring-0">
          <CardContent className="p-0">
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Sparkles aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>~/.agents/skills/ 中还没有全局 Skill</EmptyTitle>
                <EmptyDescription>
                  新建标准 SKILL.md 或导入本地文件夹后，所有项目与兼容 ACP Agent 都能共用。
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center">
                {onOpenCreate && (
                  <Button type="button" size="sm" disabled={!canMutate} onClick={onOpenCreate}>
                    <Plus aria-hidden="true" /> 新建 Skill
                  </Button>
                )}
                {onOpenImport && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canMutate}
                    onClick={onOpenImport}
                  >
                    <Upload aria-hidden="true" /> 导入文件夹
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
      ) : filteredSkills.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">没有匹配的全局 Skill。</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {filteredSkills.map((skill) => {
            const busy = busyIds.has(skill.id);
            const actions: RowAction[] = [
              ...(onOpenDetail
                ? [
                    {
                      key: "detail",
                      label: "查看详情",
                      icon: Eye,
                      onSelect: () => onOpenDetail(skill),
                    },
                  ]
                : []),
              ...(onRevealPath
                ? [
                    {
                      key: "reveal",
                      label: "在 Finder 中显示",
                      icon: FolderOpen,
                      onSelect: () => onRevealPath(skill.dirPath),
                    },
                  ]
                : []),
              ...(onCopyCommand
                ? [
                    {
                      key: "copy-cmd",
                      label: "复制 /命令",
                      icon: Copy,
                      onSelect: () => onCopyCommand(skill),
                    },
                  ]
                : []),
              ...(onCopyPath
                ? [
                    {
                      key: "copy-path",
                      label: "复制路径",
                      icon: Copy,
                      onSelect: () => onCopyPath(skill),
                    },
                  ]
                : []),
              ...(onRemove
                ? [
                    {
                      key: "remove",
                      label: skill.isSymlink ? "移除软链" : "删除",
                      icon: Trash2,
                      destructive: true,
                      separatorBefore: true,
                      onSelect: () => onRemove(skill),
                    },
                  ]
                : []),
            ];

            return (
              <li
                key={skill.id}
                className="group flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-muted/60"
              >
                <button
                  type="button"
                  onClick={() => onOpenDetail?.(skill)}
                  className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    skill.enabled ? "" : "opacity-55"
                  } ${onOpenDetail ? "cursor-pointer" : "cursor-default"}`}
                >
                  <span className="shrink-0 text-sm font-semibold text-foreground">
                    /{skill.name}
                  </span>
                  {skill.isSymlink && (
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      软链
                    </span>
                  )}
                  {!skill.enabled && (
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      已停用
                    </span>
                  )}
                  {skill.extraFileCount > 0 && (
                    <span
                      title={`含 ${skill.extraFileCount} 个附属文件`}
                      className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground/80"
                    >
                      <FileText aria-hidden="true" className="size-3.5" />
                      <span>{skill.extraFileCount}</span>
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                    {skill.description || skill.dirName}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  {skill.indexTokens !== undefined && (
                    <span
                      title={
                        skill.fullTokens !== undefined
                          ? `索引约 ${skill.indexTokens} tokens · 完整 SKILL.md 约 ${skill.fullTokens} tokens`
                          : `索引约 ${skill.indexTokens} tokens`
                      }
                      className="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
                    >
                      ~{skill.indexTokens}
                    </span>
                  )}
                  <Switch
                    aria-label={`启用 Skill ${skill.name}`}
                    checked={skill.enabled}
                    disabled={busy || !onToggleEnabled}
                    onCheckedChange={(checked) => onToggleEnabled?.(skill, checked)}
                  />
                  <RowMenuButton actions={actions} label={`${skill.name} 的操作`} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
