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
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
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
import { useT } from "../../lib/i18n/index.ts";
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
  const { t } = useT();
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
            title={
              globalDirExists
                ? t("plugins.skills.openDirTitle", { dir: globalDir })
                : t("plugins.skills.dirNotCreated")
            }
            onClick={() => onRevealDir(globalDir)}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <FolderOpen aria-hidden="true" /> {t("plugins.skills.openDir")}
          </Button>
        )}
      </div>

      <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-initial">
        <Select
          value={statusFilter}
          onValueChange={(value) => onStatusFilterChange(value as SkillStatusFilter)}
        >
          <SelectTrigger
            size="sm"
            aria-label={t("plugins.skills.filterStatusAria")}
            className="h-8 w-28 text-xs"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="all" className="text-xs">
              {t("plugins.skills.filterAll", { count: totalCount })}
            </SelectItem>
            <SelectItem value="enabled" className="text-xs">
              {t("plugins.skills.filterEnabled", { count: enabledCount })}
            </SelectItem>
            <SelectItem value="disabled" className="text-xs">
              {t("plugins.skills.filterDisabled", { count: disabledCount })}
            </SelectItem>
          </SelectContent>
        </Select>

        <div className="relative min-w-44 flex-1 sm:w-64 sm:flex-initial">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t("plugins.skills.searchAria")}
            placeholder={t("plugins.skills.searchPlaceholder")}
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
            className="h-8 bg-surface-elevated/60 pl-8 text-xs"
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
  const { t } = useT();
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
    <section aria-label={t("plugins.skills.sectionAria")} className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" /> {t("plugins.skills.scanning")}
        </p>
      ) : skills.length === 0 ? (
        <Empty className="rounded-xl border border-dashed border-border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Sparkles aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{t("plugins.skills.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("plugins.skills.emptyDesc")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            {onOpenCreate && (
              <Button type="button" size="sm" disabled={!canMutate} onClick={onOpenCreate}>
                <Plus aria-hidden="true" /> {t("plugins.page.newSkill")}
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
                <Upload aria-hidden="true" /> {t("plugins.page.importFolder")}
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : filteredSkills.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{t("plugins.skills.noMatches")}</p>
      ) : (
        <Card className="gap-0 overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
          <ul className="m-0 flex list-none flex-col divide-y divide-border/60 p-0">
            {filteredSkills.map((skill) => {
              const busy = busyIds.has(skill.id);
              const actions: RowAction[] = [
                ...(onOpenDetail
                  ? [
                      {
                        key: "detail",
                        label: t("plugins.skills.actionDetail"),
                        icon: Eye,
                        onSelect: () => onOpenDetail(skill),
                      },
                    ]
                  : []),
                ...(onRevealPath
                  ? [
                      {
                        key: "reveal",
                        label: t("plugins.skills.actionReveal"),
                        icon: FolderOpen,
                        onSelect: () => onRevealPath(skill.dirPath),
                      },
                    ]
                  : []),
                ...(onCopyCommand
                  ? [
                      {
                        key: "copy-cmd",
                        label: t("plugins.skills.actionCopyCmd"),
                        icon: Copy,
                        onSelect: () => onCopyCommand(skill),
                      },
                    ]
                  : []),
                ...(onCopyPath
                  ? [
                      {
                        key: "copy-path",
                        label: t("plugins.skills.actionCopyPath"),
                        icon: Copy,
                        onSelect: () => onCopyPath(skill),
                      },
                    ]
                  : []),
                ...(onRemove
                  ? [
                      {
                        key: "remove",
                        label: skill.isSymlink
                          ? t("plugins.skills.actionRemoveSymlink")
                          : t("common.delete"),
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
                  className="group flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-accent/45"
                >
                  <button
                    type="button"
                    onClick={() => onOpenDetail?.(skill)}
                    className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      skill.enabled ? "" : "opacity-55"
                    } ${onOpenDetail ? "cursor-pointer" : "cursor-default"}`}
                  >
                    <span className="shrink-0 text-sm font-medium text-foreground">
                      /{skill.name}
                    </span>
                    {skill.isSymlink && (
                      <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                        {t("plugins.skills.badgeSymlink")}
                      </Badge>
                    )}
                    {!skill.enabled && (
                      <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
                        {t("common.disabled")}
                      </Badge>
                    )}
                    {skill.extraFileCount > 0 && (
                      <span
                        title={t("plugins.skills.extraFilesTitle", { count: skill.extraFileCount })}
                        className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground/80"
                      >
                        <FileText aria-hidden="true" className="size-3.5" />
                        <span>{skill.extraFileCount}</span>
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
                      {skill.description || skill.dirName}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {skill.indexTokens !== undefined && (
                      <Badge
                        variant="secondary"
                        title={
                          skill.fullTokens !== undefined
                            ? t("plugins.skills.tokensTitleWithFull", {
                                index: skill.indexTokens,
                                full: skill.fullTokens,
                              })
                            : t("plugins.skills.tokensTitleIndexOnly", { index: skill.indexTokens })
                        }
                        className="rounded-md px-1.5 py-0 font-mono text-[11px] font-normal text-muted-foreground tabular-nums"
                      >
                        ~{skill.indexTokens}
                      </Badge>
                    )}
                    <Switch
                      aria-label={t("plugins.skills.enableAria", { name: skill.name })}
                      checked={skill.enabled}
                      disabled={busy || !onToggleEnabled}
                      onCheckedChange={(checked) => onToggleEnabled?.(skill, checked)}
                    />
                    <RowMenuButton
                      actions={actions}
                      label={t("plugins.page.itemActionsAria", { name: skill.name })}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </section>
  );
}
