import type { AvailableCommand } from "@sololab/desktop/api";
import { useEffect, useRef } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../../components/ui/command.tsx";
import type { LocalSlashCommand } from "../../lib/coding/agent-slash.ts";

// shadcn 的 CommandItem 选中时用 bg-muted，深色模式下比弹层底色还暗，看不出来。
// 跟下拉菜单一样用 accent（悬停、选中时的浅底）。
const itemClass = "data-selected:bg-accent data-selected:text-accent-foreground";

export type SlashEntry =
  | { kind: "local"; key: string; command: LocalSlashCommand; unavailable?: string }
  | { kind: "agent"; key: string; command: AvailableCommand };

/** 把本地命令与 ACP 下发命令排成一列，键统一用小写防止 cmdk 大小写比较错位。 */
export function slashEntries(
  local: LocalSlashCommand[],
  agent: AvailableCommand[],
  unavailable: (command: LocalSlashCommand) => string | undefined,
): SlashEntry[] {
  return [
    ...local.map(
      (command): SlashEntry => ({
        kind: "local",
        key: `local-${command.id}`,
        command,
        unavailable: unavailable(command),
      }),
    ),
    ...agent.map(
      (command, index): SlashEntry => ({
        kind: "agent",
        key: `agent-${index}-${command.name.toLowerCase()}`,
        command,
      }),
    ),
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
}: {
  entries: SlashEntry[];
  selected?: string;
  onSelect: (key: string) => void;
  onPick: (entry: SlashEntry) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    list.current?.querySelector(`[data-value="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const local = entries.filter((entry) => entry.kind === "local");
  const agent = entries.filter((entry) => entry.kind === "agent");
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
        {local.length > 0 && (
          <CommandGroup heading="工作台命令">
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
        {local.length > 0 && agent.length > 0 && <CommandSeparator />}
        {agent.length > 0 && (
          <CommandGroup heading="Agent 命令与 Skill">
            {agent.map((entry) => (
              <CommandItem
                key={entry.key}
                value={entry.key}
                onSelect={() => onPick(entry)}
                title={entry.command.description}
                className={itemClass}
              >
                <span className="shrink-0">/{entry.command.name}</span>
                {entry.command.input?.hint && (
                  <span className="shrink-0 text-muted-foreground">
                    [{entry.command.input.hint}]
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                  {entry.command.description}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
