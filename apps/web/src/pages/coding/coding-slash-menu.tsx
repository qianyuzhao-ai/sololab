import type { AvailableCommand, SkillEntry } from "@sololab/desktop/api";
import { useEffect, useRef } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../../components/ui/command.tsx";
import {
  formatAgentCommandDescription,
  type LocalSlashCommand,
} from "../../lib/coding/agent-slash.ts";
import { useT } from "../../lib/i18n/index.ts";

// shadcn 的 CommandItem 选中时用 bg-muted，深色模式下比弹层底色还暗，看不出来。
// 跟下拉菜单一样用 accent（悬停、选中时的浅底）。
const itemClass = "data-selected:bg-accent data-selected:text-accent-foreground";

export type SlashEntry =
  | { kind: "local"; key: string; command: LocalSlashCommand; unavailable?: string }
  | { kind: "localSkill"; key: string; skill: SkillEntry; nativeCommand?: AvailableCommand }
  | { kind: "agent"; tier: "core" | "skill"; key: string; command: AvailableCommand };

/** 把 Agent 核心命令、工作台命令、Skills 排成一列，键统一用小写防止 cmdk 大小写比较错位。 */
export function slashEntries(
  core: AvailableCommand[],
  local: LocalSlashCommand[],
  skills: AvailableCommand[],
  unavailable: (command: LocalSlashCommand) => string | undefined,
  localSkills: readonly { skill: SkillEntry; nativeCommand?: AvailableCommand }[] = [],
): SlashEntry[] {
  return [
    ...core.map(
      (command, index): SlashEntry => ({
        kind: "agent",
        tier: "core",
        key: `core-${index}-${command.name.toLowerCase()}`,
        command,
      }),
    ),
    ...local.map(
      (command): SlashEntry => ({
        kind: "local",
        key: `local-${command.id}`,
        command,
        unavailable: unavailable(command),
      }),
    ),
    ...localSkills.map(
      (item, index): SlashEntry => ({
        kind: "localSkill",
        key: `local-skill-${index}-${item.skill.dirName.toLowerCase()}`,
        skill: item.skill,
        nativeCommand: item.nativeCommand,
      }),
    ),
    ...skills.map(
      (command, index): SlashEntry => ({
        kind: "agent",
        tier: "skill",
        key: `skill-${index}-${command.name.toLowerCase()}`,
        command,
      }),
    ),
  ];
}

function renderAgentItem(
  entry: Extract<SlashEntry, { kind: "agent" }>,
  onPick: (entry: SlashEntry) => void,
) {
  const description = formatAgentCommandDescription(entry.command);
  return (
    <CommandItem
      key={entry.key}
      value={entry.key}
      onSelect={() => onPick(entry)}
      title={entry.command.description || description}
      className={itemClass}
    >
      <span className="shrink-0">/{entry.command.name}</span>
      {entry.command.input?.hint && (
        <span className="shrink-0 text-muted-foreground">[{entry.command.input.hint}]</span>
      )}
      <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
        {description}
      </span>
    </CommandItem>
  );
}

/**
 * 输入框上方的 / 命令面板（三层结构：当前 Agent 核心命令 → 工作台命令 → Skills）。
 * 焦点一直留在输入框里：方向键、Enter、Tab、Esc 由输入框转给这里。
 */
export function CodingSlashMenu({
  entries,
  selected,
  agentName,
  hiddenSkillCount = 0,
  onSelect,
  onPick,
}: {
  entries: SlashEntry[];
  selected?: string;
  agentName?: string;
  hiddenSkillCount?: number;
  onSelect: (key: string) => void;
  onPick: (entry: SlashEntry) => void;
}) {
  const { t } = useT();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    list.current?.querySelector(`[data-value="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const core = entries.filter(
    (entry): entry is Extract<SlashEntry, { kind: "agent" }> =>
      entry.kind === "agent" && entry.tier === "core",
  );
  const local = entries.filter(
    (entry): entry is Extract<SlashEntry, { kind: "local" }> => entry.kind === "local",
  );
  const localSkills = entries.filter(
    (entry): entry is Extract<SlashEntry, { kind: "localSkill" }> => entry.kind === "localSkill",
  );
  const skills = entries.filter(
    (entry): entry is Extract<SlashEntry, { kind: "agent" }> =>
      entry.kind === "agent" && entry.tier === "skill",
  );
  const hasAnySkills = localSkills.length > 0 || skills.length > 0;
  const hasAboveSkills = core.length > 0 || local.length > 0;

  return (
    <Command
      shouldFilter={false}
      value={selected ?? ""}
      onValueChange={onSelect}
      className="h-auto rounded-xl border border-border shadow-elevation-floating"
      aria-label={t("coding.slashMenu.aria")}
    >
      <CommandList ref={list} className="max-h-72">
        <CommandEmpty>{t("coding.slashMenu.empty")}</CommandEmpty>
        {core.length > 0 && (
          <CommandGroup
            heading={t("coding.slashMenu.agentCommands", { name: agentName ?? "Agent" })}
          >
            {core.map((entry) => renderAgentItem(entry, onPick))}
          </CommandGroup>
        )}
        {core.length > 0 && local.length > 0 && <CommandSeparator />}
        {local.length > 0 && (
          <CommandGroup heading={t("coding.slashMenu.workbench")}>
            {local.map((entry) => (
              <CommandItem
                key={entry.key}
                value={entry.key}
                onSelect={() => onPick(entry)}
                className={`${itemClass} ${entry.unavailable ? "opacity-50" : ""}`}
              >
                <span className="shrink-0">/{entry.command.name}</span>
                {entry.command.argument && (
                  <span className="shrink-0 text-muted-foreground">
                    {entry.command.argument.required
                      ? `<${entry.command.argument.placeholder}>`
                      : `[${entry.command.argument.placeholder}]`}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                  {entry.unavailable ?? entry.command.description}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {hasAboveSkills && (hasAnySkills || hiddenSkillCount > 0) && <CommandSeparator />}
        {hasAnySkills && (
          <CommandGroup heading="Skills">
            {localSkills.map((entry) => (
              <CommandItem
                key={entry.key}
                value={entry.key}
                onSelect={() => onPick(entry)}
                title={entry.skill.description || entry.skill.skillFilePath}
                className={itemClass}
              >
                <span className="shrink-0">/{entry.skill.name}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                  {entry.skill.description || entry.skill.dirName}
                </span>
              </CommandItem>
            ))}
            {skills.map((entry) => renderAgentItem(entry, onPick))}
          </CommandGroup>
        )}
        {hiddenSkillCount > 0 && (
          <p className="px-3 py-1.5 text-xs text-muted-foreground">
            {hasAnySkills
              ? t("coding.slashMenu.moreSkillsWithVisible", { count: hiddenSkillCount })
              : t("coding.slashMenu.moreSkills", { count: hiddenSkillCount })}
          </p>
        )}
      </CommandList>
    </Command>
  );
}
