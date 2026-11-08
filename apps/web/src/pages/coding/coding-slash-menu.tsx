import type { v2 } from "@sololab/codex-protocol";
import { useEffect, useRef } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../../components/ui/command.tsx";
import type { SlashCommand } from "../../lib/coding/slash-commands.ts";

// shadcn 的 CommandItem 选中时用 bg-muted，深色模式下比弹层底色还暗，看不出来。
// 跟下拉菜单一样用 accent（悬停、选中时的浅底）。
const itemClass = "data-selected:bg-accent data-selected:text-accent-foreground";

export type SlashEntry =
  | { kind: "command"; key: string; command: SlashCommand; unavailable?: string }
  | { kind: "skill"; key: string; skill: v2.SkillMetadata };

/** 把过滤结果排成一列，键用小写的 id 或序号（cmdk 的 value 会被拿来比较，避免大小写和路径里的特殊字符）。 */
export function slashEntries(
  commands: SlashCommand[],
  skills: v2.SkillMetadata[],
  unavailable: (command: SlashCommand) => string | undefined,
): SlashEntry[] {
  return [
    ...commands.map(
      (command): SlashEntry => ({
        kind: "command",
        key: `command-${command.id}`,
        command,
        unavailable: unavailable(command),
      }),
    ),
    ...skills.map((skill, index): SlashEntry => ({ kind: "skill", key: `skill-${index}`, skill })),
  ];
}

/**
 * 输入框上方的 / 命令面板。焦点一直留在输入框里：方向键、Enter、Tab、Esc 由输入框转给这里，
 * 所以这里只负责显示和鼠标点选，当前选中项由外面控制。
 */
export function CodingSlashMenu({
  entries,
  selected,
  onSelect,
  onPick,
  skillsLoading,
}: {
  entries: SlashEntry[];
  selected?: string;
  onSelect: (key: string) => void;
  onPick: (entry: SlashEntry) => void;
  skillsLoading: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    list.current?.querySelector(`[data-value="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const commands = entries.filter((entry) => entry.kind === "command");
  const skills = entries.filter((entry) => entry.kind === "skill");
  return (
    <Command
      shouldFilter={false}
      value={selected ?? ""}
      onValueChange={onSelect}
      className="h-auto border border-border shadow-md"
      aria-label="命令"
    >
      <CommandList ref={list} className="max-h-72">
        <CommandEmpty>没有匹配的命令，按 ↩ 会当成普通消息发送</CommandEmpty>
        {commands.length > 0 && (
          <CommandGroup heading="命令">
            {commands.map((entry) => (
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
        {commands.length > 0 && skills.length > 0 && <CommandSeparator />}
        {skills.length > 0 && (
          <CommandGroup heading="Skill">
            {skills.map((entry) => (
              <CommandItem
                key={entry.key}
                value={entry.key}
                onSelect={() => onPick(entry)}
                title={entry.skill.description}
                className={itemClass}
              >
                <span className="shrink-0">{entry.skill.name}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                  {entry.skill.shortDescription || entry.skill.description}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {skillsLoading && (
          <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
            正在读取 Skill…
          </p>
        )}
      </CommandList>
    </Command>
  );
}
