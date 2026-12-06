import { useNavigate } from "@tanstack/react-router";
import { List, MessageSquareQuote } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import {
  NOTES_LIST_POSITION_LABEL,
  type NotesPanelPrefs,
  readNotesPanelPrefs,
  resolveNotesListSide,
  writeNotesPanelPrefs,
} from "../../lib/coding/notes-panel-prefs.ts";
import { mentionRequests } from "../../lib/coding/panel-requests.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { useActiveModule } from "../app-shell.tsx";
import { NotesWorkspace } from "../notes/notes-page.tsx";
import { PageIcon } from "../notes/page-icon.tsx";
import { pageTitle } from "../notes/page-tree.ts";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

/**
 * Coding 右侧的「笔记」面板：对话在中间，笔记在右边，边聊边看、边改。
 *
 * 里面就是笔记页那套「页面树 + 编辑器」，开的是同一批页面、同一页。
 * 笔记不属于任何项目，所以不管现在在哪个项目的会话里都能开。
 */
export function CodingNotesPanel({
  showHeader = true,
  headerTabs,
  onNoteChange,
  ...controls
}: CodingPanelControls & {
  showHeader?: boolean;
  headerTabs?: ReactNode;
  onNoteChange?: (note?: { id: string; title: string; icon?: string | null }) => void;
}) {
  const module = useActiveModule();
  const navigate = useNavigate();
  const [prefs, setPrefs] = useState(readNotesPanelPrefs);
  const setPref = <K extends keyof NotesPanelPrefs>(key: K, value: NotesPanelPrefs[K]) =>
    setPrefs((previous) => ({ ...previous, [key]: value }));
  useEffect(() => {
    writeNotesPanelPrefs(prefs);
  }, [prefs]);
  const listSide = resolveNotesListSide(prefs.listPosition);
  const [current, setCurrent] = useState<{ id: string; title: string; icon?: string | null }>();
  const title = current?.title;

  return (
    <aside id="coding-notes" aria-label="笔记" className="h-full min-h-0 bg-background">
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title="笔记"
            closeLabel="收起右边栏"
            {...controls}
            tabs={
              headerTabs ??
              (title ? (
                <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-medium" title={title}>
                  <PageIcon icon={current?.icon} />
                  <span className="truncate">{title}</span>
                </h2>
              ) : undefined)
            }
            actions={
              <>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="把这篇笔记引用到对话"
                  title="引用到对话"
                  disabled={!current}
                  onClick={() => {
                    // 把当前笔记作为 @ 内联标签插入到输入框正文，发送时自动带上页面 id 让 Agent 走笔记 MCP 读写。
                    if (current) {
                      mentionRequests.send({
                        kind: "note",
                        id: current.id,
                        title: pageTitle(current.title),
                        ...(current.icon !== undefined ? { icon: current.icon } : {}),
                      });
                    }
                  }}
                >
                  <MessageSquareQuote aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="笔记列表"
                  aria-pressed={prefs.listOpen}
                  title="笔记列表"
                  className={cn(prefs.listOpen && "bg-accent")}
                  onClick={() => setPref("listOpen", !prefs.listOpen)}
                >
                  <List aria-hidden="true" />
                </Button>
              </>
            }
            menu={
              <>
                <DropdownMenuCheckboxItem
                  checked={prefs.listOpen}
                  onCheckedChange={(checked) => setPref("listOpen", checked === true)}
                >
                  显示笔记列表
                </DropdownMenuCheckboxItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    笔记列表位置
                    <span className="flex-1 pl-4 text-right text-muted-foreground">
                      {NOTES_LIST_POSITION_LABEL[prefs.listPosition]}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={prefs.listPosition}
                      onValueChange={(value) =>
                        setPref(
                          "listPosition",
                          value === "left" || value === "right" ? value : "auto",
                        )
                      }
                    >
                      {(["auto", "left", "right"] as const).map((position) => (
                        <DropdownMenuRadioItem key={position} value={position}>
                          {NOTES_LIST_POSITION_LABEL[position]}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void navigate({ to: "/notes" })}>
                  在笔记页里打开
                </DropdownMenuItem>
              </>
            }
          />
        )}
        {!isDesktop ? (
          <p className="p-3 text-sm text-muted-foreground">笔记只在 Mac App 里可用</p>
        ) : (
          // 切到笔记页时这里不渲染：Coding 页只是藏起来、没卸载，
          // 两个编辑器同时开着同一篇会各存各的、互相盖掉。切回来时重新读一遍，内容是最新的。
          module === "coding" && (
            <NotesWorkspace
              sidebarOpen={prefs.listOpen}
              sidebarPosition={listSide}
              sidebarClassName={cn(
                "w-52 border-border",
                listSide === "right" ? "border-l" : "border-r",
              )}
              onSelectedChange={(note) => {
                setCurrent((prev) =>
                  prev?.id === note?.id && prev?.title === note?.title && prev?.icon === note?.icon
                    ? prev
                    : note,
                );
                onNoteChange?.(note);
              }}
            />
          )
        )}
      </div>
    </aside>
  );
}
