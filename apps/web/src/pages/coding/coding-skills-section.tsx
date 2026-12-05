import type { SkillEntry, SkillScope, SkillsSnapshot } from "@sololab/desktop/api";
import {
  Check,
  Copy,
  Eye,
  FolderOpen,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo } from "react";
import { Badge } from "../../components/ui/badge.tsx";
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
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { projectName } from "./project-picker.tsx";
import { type RowAction, RowMenuButton } from "./row-actions.tsx";

function shortenHome(targetPath: string): string {
  return targetPath.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

/** Skills 子工具栏（作用域筛选 + 项目选择 + 右对齐搜索框）。 */
export function CodingSkillsToolbar({
  scopeFilter,
  onScopeFilterChange,
  globalCount,
  projectCount,
  selectedProjectPath,
  projects,
  onSelectProjectPath,
  keyword,
  onKeywordChange,
}: {
  scopeFilter: SkillScope;
  onScopeFilterChange: (scope: SkillScope) => void;
  globalCount: number;
  projectCount: number;
  selectedProjectPath?: string;
  projects: readonly string[];
  onSelectProjectPath?: (projectPath: string) => void;
  keyword: string;
  onKeywordChange: (keyword: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="筛选 Skill 作用域"
          value={scopeFilter}
          onValueChange={(value) => {
            if (value === "global" || value === "project") {
              onScopeFilterChange(value);
            }
          }}
        >
          <ToggleGroupItem value="global">全局 ({globalCount})</ToggleGroupItem>
          <ToggleGroupItem value="project">项目 ({projectCount})</ToggleGroupItem>
        </ToggleGroup>

        {scopeFilter === "project" && projects.length > 0 && selectedProjectPath && (
          <Select value={selectedProjectPath} onValueChange={onSelectProjectPath}>
            <SelectTrigger size="sm" aria-label="选择项目" className="h-8 max-w-52 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              {projects.map((item) => (
                <SelectItem key={item} value={item} className="text-xs">
                  {projectName(item)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="relative ml-auto min-w-52 flex-1 sm:max-w-72">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          aria-label="搜索 Skill"
          placeholder="搜索 Skill 名称、目录或描述…"
          value={keyword}
          onChange={(event) => onKeywordChange(event.target.value)}
          className="h-8 pl-8 text-sm"
        />
      </div>
    </div>
  );
}

/** 插件页内的 `.agents/skills/` 管理主体内容（全局与项目级隔离浏览，只读预览）。 */
export function CodingSkillsSection({
  snapshot,
  loading = false,
  error = "",
  scopeFilter,
  keyword,
  copiedKey = null,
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
  scopeFilter: SkillScope;
  keyword: string;
  copiedKey?: string | null;
  busyIds?: ReadonlySet<string>;
  canMutate?: boolean;
  onToggleEnabled?: (skill: SkillEntry, enabled: boolean) => void;
  onOpenDetail?: (skill: SkillEntry) => void;
  onRevealPath?: (targetPath: string) => void;
  onCopyCommand?: (skill: SkillEntry) => void;
  onCopyPath?: (skill: SkillEntry) => void;
  onRemove?: (skill: SkillEntry) => void;
  onOpenCreate?: (scope: SkillScope) => void;
  onOpenImport?: (scope: SkillScope) => void;
}) {
  const skills = snapshot?.skills ?? [];
  const normalizedQuery = keyword.trim().toLowerCase();

  const scopedSkills = useMemo(
    () => skills.filter((item) => item.scope === scopeFilter),
    [scopeFilter, skills],
  );

  const filteredSkills = useMemo(() => {
    if (!normalizedQuery) return scopedSkills;
    return scopedSkills.filter((item) =>
      [item.name, item.dirName, item.description, item.dirPath]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [normalizedQuery, scopedSkills]);

  const activeDir = scopeFilter === "global" ? snapshot?.globalDir : snapshot?.projectDir;
  const activeDirExists =
    scopeFilter === "global"
      ? Boolean(snapshot?.globalDirExists)
      : Boolean(snapshot?.projectDirExists);
  const missingProject = scopeFilter === "project" && !snapshot?.projectPath;

  return (
    <section
      aria-label={scopeFilter === "global" ? "全局 Skills" : "项目 Skills"}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="m-0 text-base font-medium">
            {scopeFilter === "global" ? "全局 Skills · 所有项目共享" : "项目 Skills · 当前项目优先"}
          </h2>
          <p className="m-0 text-xs text-muted-foreground">
            {activeDir ? (
              <>
                扫描目录：
                <code data-selectable className="font-mono">
                  {shortenHome(activeDir)}
                </code>
                {scopeFilter === "project" && "（同名时优先于全局 Skill 生效）"}
              </>
            ) : (
              "请先在左侧打开或选择一个项目目录。"
            )}
          </p>
        </div>

        {activeDir && onRevealPath && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!activeDirExists}
            title={activeDirExists ? `在 Finder 中打开 ${activeDir}` : "该目录尚未创建"}
            onClick={() => onRevealPath(activeDir)}
          >
            <FolderOpen aria-hidden="true" /> 在 Finder 中显示目录
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" /> 正在扫描 .agents/skills/ 目录…
        </p>
      ) : missingProject ? (
        <Card className="border-dashed border-border bg-muted/20 py-0 ring-0">
          <CardContent className="p-0">
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Sparkles aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>当前未选中项目</EmptyTitle>
                <EmptyDescription>
                  在左侧添加或打开任意项目后，这里会展示该项目的 .agents/skills/
                  目录并支持导入与新建。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </CardContent>
        </Card>
      ) : scopedSkills.length === 0 ? (
        <Card className="border-dashed border-border bg-muted/20 py-0 ring-0">
          <CardContent className="p-0">
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Sparkles aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  {scopeFilter === "global"
                    ? "~/.agents/skills/ 中还没有 Skill"
                    : "当前项目还没有 .agents/skills/"}
                </EmptyTitle>
                <EmptyDescription>
                  可以新建标准 SKILL.md，或导入本地现成的 Skill 文件夹；其他兼容 Agent Skills 的 CLI
                  工具也能直接使用。
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center">
                {onOpenCreate && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canMutate}
                    onClick={() => onOpenCreate(scopeFilter)}
                  >
                    <Plus aria-hidden="true" /> 新建 Skill
                  </Button>
                )}
                {onOpenImport && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canMutate}
                    onClick={() => onOpenImport(scopeFilter)}
                  >
                    <Upload aria-hidden="true" /> 导入文件夹
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
      ) : filteredSkills.length === 0 ? (
        <p className="text-sm text-muted-foreground">没有匹配的 Skill。</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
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
              <Card
                key={skill.id}
                className={`gap-0 py-0 ring-0 transition-colors ${
                  skill.enabled ? "border-foreground/15 bg-muted/60" : "border-border bg-muted/25"
                }`}
              >
                <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Sparkles
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate text-sm font-medium">{skill.name}</span>
                    {skill.isSymlink && (
                      <Badge variant="outline" className="shrink-0 gap-1 px-1.5 py-0 text-[10px]">
                        <Link2 aria-hidden="true" className="size-2.5" /> 软链
                      </Badge>
                    )}
                    {skill.shadowedByProject && (
                      <Badge
                        variant="outline"
                        className="shrink-0 border-amber-600/50 px-1.5 py-0 text-[10px] text-amber-600 dark:border-amber-400/50 dark:text-amber-400"
                      >
                        已被项目覆盖
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Switch
                      aria-label={`启用 Skill ${skill.name}`}
                      checked={skill.enabled}
                      disabled={busy || !onToggleEnabled}
                      onCheckedChange={(checked) => onToggleEnabled?.(skill, checked)}
                    />
                    <RowMenuButton actions={actions} label={`${skill.name} 的操作`} />
                  </div>
                </div>

                <CardContent className="flex flex-col gap-3 px-4 py-3">
                  <p className="m-0 line-clamp-2 text-xs text-muted-foreground">
                    {skill.description || "暂无描述，点击查看详情阅读完整 SKILL.md。"}
                  </p>

                  <div className="flex items-center gap-2 text-xs">
                    <span
                      aria-hidden="true"
                      className={`size-2 rounded-full ${
                        skill.enabled
                          ? skill.shadowedByProject
                            ? "bg-amber-500"
                            : "bg-emerald-600 dark:bg-emerald-400"
                          : "bg-muted-foreground/50"
                      }`}
                    />
                    <span
                      className={
                        skill.enabled
                          ? skill.shadowedByProject
                            ? "font-medium text-amber-600 dark:text-amber-400"
                            : "font-medium text-emerald-600 dark:text-emerald-400"
                          : "text-muted-foreground"
                      }
                    >
                      {skill.enabled
                        ? skill.shadowedByProject
                          ? "已启用 · 当前被同名项目 Skill 覆盖"
                          : skill.scope === "project"
                            ? "已启用 · 仅当前项目生效"
                            : "已启用 · 所有项目自动可用"
                        : "已停用"}
                    </span>
                    {skill.extraFileCount > 0 && (
                      <span className="ml-auto text-muted-foreground">
                        含 {skill.extraFileCount} 个附属文件
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 rounded-md border border-border bg-background/70 px-2.5 py-1.5">
                    <code
                      data-selectable
                      title={skill.dirPath}
                      className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                    >
                      {shortenHome(skill.dirPath)}
                    </code>
                    {onCopyPath && (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`复制 ${skill.name} 路径`}
                        title="复制路径"
                        onClick={() => onCopyPath(skill)}
                      >
                        {copiedKey === `skill-path-${skill.id}` ? <Check /> : <Copy />}
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2">
                    {onOpenDetail && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => onOpenDetail(skill)}
                      >
                        <Eye aria-hidden="true" /> 查看详情
                      </Button>
                    )}
                    {onRevealPath && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => onRevealPath(skill.dirPath)}
                      >
                        <FolderOpen aria-hidden="true" /> Finder
                      </Button>
                    )}
                    {onCopyCommand && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => onCopyCommand(skill)}
                      >
                        {copiedKey === `skill-cmd-${skill.id}` ? (
                          <>
                            <Check aria-hidden="true" /> 已复制 /{skill.name}
                          </>
                        ) : (
                          <>
                            <Copy aria-hidden="true" /> 复制 /{skill.name}
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
