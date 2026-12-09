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
import { type MessageKey, useT } from "../../lib/i18n/index.ts";

const GROUP_BY_OPTIONS: ReadonlyArray<{ value: SidebarGroupBy; labelKey: MessageKey }> = [
  { value: "project", labelKey: "coding.sidebar.header.project" },
  { value: "repo", labelKey: "coding.sidebar.header.repo" },
  { value: "agent", labelKey: "coding.sidebar.header.agent" },
  { value: "status", labelKey: "coding.sidebar.header.status" },
  { value: "none", labelKey: "coding.sidebar.view.groupBy.none" },
];

const SORT_BY_OPTIONS: ReadonlyArray<{ value: SidebarSortBy; labelKey: MessageKey }> = [
  { value: "lastUpdated", labelKey: "coding.sidebar.view.sortBy.lastUpdated" },
  { value: "lastPrompt", labelKey: "coding.sidebar.view.sortBy.lastPrompt" },
  { value: "manual", labelKey: "coding.sidebar.view.sortBy.manual" },
];

const LAST_ACTIVITY_OPTIONS: ReadonlyArray<{
  value: SidebarLastActivityFilter;
  labelKey: MessageKey;
}> = [
  { value: "any", labelKey: "coding.sidebar.view.activity.any" },
  { value: "today", labelKey: "coding.sidebar.view.activity.today" },
  { value: "7d", labelKey: "coding.sidebar.view.activity.7d" },
  { value: "30d", labelKey: "coding.sidebar.view.activity.30d" },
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
  const { t } = useT();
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
                aria-label={t("coding.sidebar.view.autoPinInfoAria")}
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
  const { t } = useT();
  const groupOption = GROUP_BY_OPTIONS.find((item) => item.value === prefs.groupBy);
  const groupLabel = t(groupOption?.labelKey ?? "coding.sidebar.header.project");
  const sortOption = SORT_BY_OPTIONS.find((item) => item.value === prefs.sortBy);
  const sortLabel = t(sortOption?.labelKey ?? "coding.sidebar.view.sortBy.lastUpdated");
  const lastActivityOption = LAST_ACTIVITY_OPTIONS.find(
    (item) => item.value === prefs.filters.lastActivity,
  );
  const lastActivityLabel = t(lastActivityOption?.labelKey ?? "coding.sidebar.view.activity.any");
  const agentFilterLabel =
    prefs.filters.agent === "all"
      ? t("coding.sidebar.view.all")
      : (availableAgents.find((a) => a.id === prefs.filters.agent)?.label ?? prefs.filters.agent);
  const filterActive = hasActiveSidebarFilters(prefs);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="relative text-text-tertiary hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-accent-foreground"
          aria-label={t("coding.sidebar.view.triggerAria")}
          title={t("coding.sidebar.view.triggerTitle")}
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
            <span className="flex-1">{t("coding.sidebar.view.groupBy")}</span>
            <span className="text-xs text-muted-foreground">{groupLabel}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            {GROUP_BY_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.value}
                onSelect={() => onChange((prev) => ({ ...prev, groupBy: option.value }))}
              >
                <span className="flex-1">{t(option.labelKey)}</span>
                {prefs.groupBy === option.value && <Check className="size-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <span className="flex-1">{t("coding.sidebar.view.sortBy")}</span>
            <span className="text-xs text-muted-foreground">{sortLabel}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            {SORT_BY_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.value}
                onSelect={() => onChange((prev) => ({ ...prev, sortBy: option.value }))}
              >
                <span className="flex-1">{t(option.labelKey)}</span>
                {prefs.sortBy === option.value && <Check className="size-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <MenuSwitchRow
          label={t("coding.sidebar.view.archivedOnly")}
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
          <span>{t("coding.sidebar.view.advanced")}</span>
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
                <span className="flex-1">{t("coding.sidebar.view.filter")}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-56">
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <span className="flex-1">{t("coding.sidebar.view.lastActivity")}</span>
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
                        <span className="flex-1">{t(option.labelKey)}</span>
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
                      <span className="flex-1">{t("coding.sidebar.view.all")}</span>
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
                  label={t("coding.sidebar.view.showPlugins")}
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
                <span className="flex-1">{t("coding.sidebar.view.subtitle")}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48">
                <MenuSwitchRow
                  label={t("coding.sidebar.view.subtitleWorktree")}
                  checked={prefs.subtitle.worktree}
                  onCheckedChange={(worktree) =>
                    onChange((prev) => ({
                      ...prev,
                      subtitle: { ...prev.subtitle, worktree },
                    }))
                  }
                />
                <MenuSwitchRow
                  label={t("coding.sidebar.view.subtitleAgent")}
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
                <span className="flex-1">{t("coding.sidebar.view.decorations")}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48">
                <MenuSwitchRow
                  label={t("coding.sidebar.view.relativeTime")}
                  checked={prefs.decorations.relativeTime}
                  onCheckedChange={(relativeTime) =>
                    onChange((prev) => ({
                      ...prev,
                      decorations: { ...prev.decorations, relativeTime },
                    }))
                  }
                />
                <MenuSwitchRow
                  label={t("coding.sidebar.view.agentBadge")}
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
              label={t("coding.sidebar.view.autoPin")}
              checked={prefs.autoPin}
              tooltip={t("coding.sidebar.view.autoPinTooltip")}
              onCheckedChange={(autoPin) => onChange((prev) => ({ ...prev, autoPin }))}
            />

            <DropdownMenuItem disabled={unreadCount === 0} onSelect={onMarkAllRead}>
              {t("coding.sidebar.view.markAllRead")}
            </DropdownMenuItem>
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onRefresh}>
          <RefreshCw /> {t("coding.sidebar.view.refresh")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
