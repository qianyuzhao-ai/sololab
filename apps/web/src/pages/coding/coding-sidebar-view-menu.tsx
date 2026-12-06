import type { AgentPresetId } from "@sololab/desktop/api";
import { Check, ChevronDown, ChevronUp, Info, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";
import {
  hasActiveSidebarFilters,
  type SidebarGroupBy,
  type SidebarLastActivityFilter,
  type SidebarSortBy,
  type SidebarViewPrefs,
} from "../../lib/coding/sidebar-view.ts";

const GROUP_BY_OPTIONS: ReadonlyArray<{ value: SidebarGroupBy; label: string }> = [
  { value: "project", label: "项目" },
  { value: "repo", label: "Git 仓库" },
  { value: "agent", label: "Agent" },
  { value: "status", label: "状态" },
  { value: "none", label: "不分组" },
];

const SORT_BY_OPTIONS: ReadonlyArray<{ value: SidebarSortBy; label: string }> = [
  { value: "lastUpdated", label: "最近更新" },
  { value: "lastPrompt", label: "最后提问" },
  { value: "manual", label: "手动排序" },
];

const LAST_ACTIVITY_OPTIONS: ReadonlyArray<{ value: SidebarLastActivityFilter; label: string }> = [
  { value: "any", label: "不限时间" },
  { value: "today", label: "今天" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
];

function MenuSwitchRow({
  label,
  checked,
  onCheckedChange,
  tooltip,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  tooltip?: string;
}) {
  return (
    <DropdownMenuItem
      className="justify-between gap-4"
      onSelect={(event) => {
        event.preventDefault();
        onCheckedChange(!checked);
      }}
    >
      <span className="flex items-center gap-1.5">
        <span>{label}</span>
        {tooltip && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="查看自动置顶说明"
                className="inline-flex text-muted-foreground hover:text-foreground"
                onClick={(event) => event.stopPropagation()}
              >
                <Info className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-56">
              {tooltip}
            </TooltipContent>
          </Tooltip>
        )}
      </span>
      <Switch
        size="sm"
        aria-label={label}
        checked={checked}
        onCheckedChange={onCheckedChange}
        onClick={(event) => event.stopPropagation()}
      />
    </DropdownMenuItem>
  );
}

export function CodingSidebarViewMenu({
  prefs,
  onChange,
  availableAgents,
  unreadCount,
  disabled = false,
  onMarkAllRead,
  onRefresh,
}: {
  prefs: SidebarViewPrefs;
  onChange: (updater: (prev: SidebarViewPrefs) => SidebarViewPrefs) => void;
  availableAgents: ReadonlyArray<{ id: AgentPresetId; label: string }>;
  unreadCount: number;
  disabled?: boolean;
  onMarkAllRead: () => void;
  onRefresh: () => void;
}) {
  const groupLabel = GROUP_BY_OPTIONS.find((item) => item.value === prefs.groupBy)?.label ?? "项目";
  const sortLabel =
    SORT_BY_OPTIONS.find((item) => item.value === prefs.sortBy)?.label ?? "最近更新";
  const lastActivityLabel =
    LAST_ACTIVITY_OPTIONS.find((item) => item.value === prefs.filters.lastActivity)?.label ??
    "不限时间";
  const agentFilterLabel =
    prefs.filters.agent === "all"
      ? "全部"
      : (availableAgents.find((a) => a.id === prefs.filters.agent)?.label ?? prefs.filters.agent);
  const filterActive = hasActiveSidebarFilters(prefs);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="relative hover:bg-foreground/20! aria-expanded:bg-foreground/20!"
          aria-label="视图与排序选项"
          title="视图与筛选选项"
          disabled={disabled}
        >
          <SlidersHorizontal />
          {filterActive && (
            <span
              aria-hidden="true"
              className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary"
            />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <span className="flex-1">分组方式</span>
            <span className="text-xs text-muted-foreground">{groupLabel}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            {GROUP_BY_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.value}
                onSelect={() => onChange((prev) => ({ ...prev, groupBy: option.value }))}
              >
                <span className="flex-1">{option.label}</span>
                {prefs.groupBy === option.value && <Check className="size-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <span className="flex-1">排序方式</span>
            <span className="text-xs text-muted-foreground">{sortLabel}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            {SORT_BY_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.value}
                onSelect={() => onChange((prev) => ({ ...prev, sortBy: option.value }))}
              >
                <span className="flex-1">{option.label}</span>
                {prefs.sortBy === option.value && <Check className="size-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <MenuSwitchRow
          label="仅看已归档"
          checked={prefs.archivedOnly}
          onCheckedChange={(archivedOnly) => onChange((prev) => ({ ...prev, archivedOnly }))}
        />

        <DropdownMenuSeparator />

        <DropdownMenuItem
          className="justify-between text-muted-foreground"
          onSelect={(event) => {
            event.preventDefault();
            onChange((prev) => ({ ...prev, advancedOpen: !prev.advancedOpen }));
          }}
        >
          <span>高级选项</span>
          {prefs.advancedOpen ? (
            <ChevronUp className="size-3.5" />
          ) : (
            <ChevronDown className="size-3.5" />
          )}
        </DropdownMenuItem>

        {prefs.advancedOpen && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="flex-1">筛选</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-56">
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <span className="flex-1">最近活跃</span>
                    <span className="text-xs text-muted-foreground">{lastActivityLabel}</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-40">
                    {LAST_ACTIVITY_OPTIONS.map((option) => (
                      <DropdownMenuItem
                        key={option.value}
                        onSelect={() =>
                          onChange((prev) => ({
                            ...prev,
                            filters: { ...prev.filters, lastActivity: option.value },
                          }))
                        }
                      >
                        <span className="flex-1">{option.label}</span>
                        {prefs.filters.lastActivity === option.value && (
                          <Check className="size-3.5" />
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <span className="flex-1">Agent</span>
                    <span className="text-xs text-muted-foreground">{agentFilterLabel}</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-44">
                    <DropdownMenuItem
                      onSelect={() =>
                        onChange((prev) => ({
                          ...prev,
                          filters: { ...prev.filters, agent: "all" },
                        }))
                      }
                    >
                      <span className="flex-1">全部</span>
                      {prefs.filters.agent === "all" && <Check className="size-3.5" />}
                    </DropdownMenuItem>
                    {availableAgents.map((agent) => (
                      <DropdownMenuItem
                        key={agent.id}
                        onSelect={() =>
                          onChange((prev) => ({
                            ...prev,
                            filters: { ...prev.filters, agent: agent.id },
                          }))
                        }
                      >
                        <span className="flex-1">{agent.label}</span>
                        {prefs.filters.agent === agent.id && <Check className="size-3.5" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                <MenuSwitchRow
                  label="显示插件入口"
                  checked={prefs.filters.showPlugins}
                  onCheckedChange={(showPlugins) =>
                    onChange((prev) => ({
                      ...prev,
                      filters: { ...prev.filters, showPlugins },
                    }))
                  }
                />
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="flex-1">副标题</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48">
                <MenuSwitchRow
                  label="分支 / Worktree"
                  checked={prefs.subtitle.worktree}
                  onCheckedChange={(worktree) =>
                    onChange((prev) => ({
                      ...prev,
                      subtitle: { ...prev.subtitle, worktree },
                    }))
                  }
                />
                <MenuSwitchRow
                  label="所属 Agent"
                  checked={prefs.subtitle.agent}
                  onCheckedChange={(agent) =>
                    onChange((prev) => ({
                      ...prev,
                      subtitle: { ...prev.subtitle, agent },
                    }))
                  }
                />
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="flex-1">装饰信息</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48">
                <MenuSwitchRow
                  label="相对时间"
                  checked={prefs.decorations.relativeTime}
                  onCheckedChange={(relativeTime) =>
                    onChange((prev) => ({
                      ...prev,
                      decorations: { ...prev.decorations, relativeTime },
                    }))
                  }
                />
                <MenuSwitchRow
                  label="Agent 图标"
                  checked={prefs.decorations.agentBadge}
                  onCheckedChange={(agentBadge) =>
                    onChange((prev) => ({
                      ...prev,
                      decorations: { ...prev.decorations, agentBadge },
                    }))
                  }
                />
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <MenuSwitchRow
              label="自动置顶"
              checked={prefs.autoPin}
              tooltip="开启后，等待审批、正在回复或有未读回复的对话与项目会自动置顶到最上方。"
              onCheckedChange={(autoPin) => onChange((prev) => ({ ...prev, autoPin }))}
            />

            <DropdownMenuItem disabled={unreadCount === 0} onSelect={onMarkAllRead}>
              全部标为已读
            </DropdownMenuItem>
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onRefresh}>
          <RefreshCw /> 刷新本机项目与会话
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
