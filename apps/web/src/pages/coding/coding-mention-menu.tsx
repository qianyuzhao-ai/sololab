import { Brain, Globe, NotebookText, PenTool, Plug } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../../components/ui/command.tsx";
import type { LocalMcpServerId, MentionMenuEntry } from "../../lib/coding/agent-mentions.ts";
import { findLocalMcp, type LocalMcpIconName } from "../../lib/coding/local-mcps.ts";
import { useT } from "../../lib/i18n/index.ts";
import { PageIcon } from "../notes/page-icon.tsx";

// shadcn 的 CommandItem 选中时用 bg-muted，深色模式下看不出选中态；
// 末尾还会默认渲染一个带 ml-auto 的隐藏 CheckIcon，会抢占右侧空间并把路径标签挤偏，这里一并藏掉。
const itemClass =
  "data-selected:bg-accent data-selected:text-accent-foreground [&>svg:last-child]:hidden";

export function McpMentionIcon({
  server,
  icon,
  className = "size-4 shrink-0 text-muted-foreground",
}: {
  server: LocalMcpServerId;
  icon?: LocalMcpIconName;
  className?: string;
}) {
  const resolved = icon ?? findLocalMcp(server)?.icon ?? "plug";
  if (resolved === "notes") return <NotebookText aria-hidden="true" className={className} />;
  if (resolved === "memory") return <Brain aria-hidden="true" className={className} />;
  if (resolved === "canvas") return <PenTool aria-hidden="true" className={className} />;
  if (resolved === "browser") return <Globe aria-hidden="true" className={className} />;
  return <Plug aria-hidden="true" className={className} />;
}

/**
 * 输入框上方的 `@` 菜单：
 * 第一组是统一的本地 MCP 注册表（`@笔记`、`@个人记忆`、`@画布` 等），第二组是可直接搜选的 SoloLab 笔记页面。
 * 焦点留在输入框内，由方向键、Enter、Tab、Esc 驱动。
 */
export function CodingMentionMenu({
  mcps,
  notes,
  selected,
  onSelect,
  onPick,
}: {
  mcps: Extract<MentionMenuEntry, { kind: "mcp" }>[];
  notes: Extract<MentionMenuEntry, { kind: "note" }>[];
  selected?: string;
  onSelect: (key: string) => void;
  onPick: (entry: MentionMenuEntry) => void;
}) {
  const { t } = useT();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    list.current?.querySelector(`[data-value="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <Command
      shouldFilter={false}
      value={selected ?? ""}
      onValueChange={onSelect}
      className="h-auto rounded-xl border border-border shadow-elevation-floating"
      aria-label={t("coding.mention.menuAria")}
    >
      <CommandList ref={list} className="max-h-72">
        <CommandEmpty>{t("coding.mention.menuEmpty")}</CommandEmpty>
        {mcps.length > 0 && (
          <CommandGroup heading={t("coding.mention.localMcp")}>
            {mcps.map((entry) => (
              <CommandItem
                key={entry.key}
                value={entry.key}
                onSelect={() => onPick(entry)}
                title={entry.unavailable ?? entry.mcp.description}
                className={`${itemClass} ${entry.unavailable ? "opacity-50" : ""}`}
              >
                <McpMentionIcon server={entry.mcp.server} icon={entry.mcp.icon} />
                <span className="shrink-0 font-medium">@{entry.mcp.label}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                  {entry.unavailable ?? entry.mcp.description}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {mcps.length > 0 && notes.length > 0 && <CommandSeparator />}
        {notes.length > 0 && (
          <CommandGroup heading={t("coding.mention.menuNotesGroup")}>
            {notes.map((entry) => {
              const hint = entry.unavailable || entry.note.trail || entry.note.snippet;
              return (
                <CommandItem
                  key={entry.key}
                  value={entry.key}
                  onSelect={() => onPick(entry)}
                  title={
                    entry.note.trail
                      ? `${entry.note.trail} / ${entry.note.title}`
                      : entry.note.title
                  }
                  className={`${itemClass} ${entry.unavailable ? "opacity-50" : ""}`}
                >
                  <PageIcon icon={entry.note.icon} />
                  <span className="min-w-0 flex-1 truncate">{entry.note.title}</span>
                  {hint && (
                    <span className="max-w-56 shrink-0 truncate text-right text-xs text-muted-foreground">
                      {hint}
                    </span>
                  )}
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
