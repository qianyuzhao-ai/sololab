import { useNavigate } from "@tanstack/react-router";
import { List, MessageSquareQuote } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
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
  type NotesListPosition,
  readNotesPanelPrefs,
  resolveNotesListSide,
  writeNotesPanelPrefs,
} from "../../lib/coding/notes-panel-prefs.ts";
import { browserRequests, mentionRequests } from "../../lib/coding/panel-requests.ts";
import { useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { useActiveModule } from "../app-shell.tsx";
import { NotesWorkspace, writeLastPage } from "../notes/notes-page.tsx";
import { PageIcon } from "../notes/page-icon.tsx";
import { pageTitle } from "../notes/page-tree.ts";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const listPositionListeners = new Set<(position: NotesListPosition) => void>();

/**
 * Coding 右侧的「笔记」面板：对话在中间，笔记在右边，边聊边看、边改。
 *
 * 里面就是笔记页那套「页面树 + 编辑器」，开的是同一批页面，支持在右侧多开多个笔记标签页。
 * 笔记不属于任何项目，所以不管现在在哪个项目的会话里都能开。
 */
export function CodingNotesPanel({
  visible = true,
  showHeader = true,
  headerTabs,
  initialPageId,
  initialListOpen,
  onOpenInNewTab,
  onNoteChange,
  ...controls
}: CodingPanelControls & {
  visible?: boolean;
  showHeader?: boolean;
  headerTabs?: ReactNode;
  initialPageId?: string | null;
  initialListOpen?: boolean;
  onOpenInNewTab?: (id: string) => void;
  onNoteChange?: (note?: { id: string; title: string; icon?: string | null }) => void;
}) {
  const { t } = useT();
  const module = useActiveModule();
  const navigate = useNavigate();
  const [listOpen, setListOpen] = useState(() => initialListOpen ?? readNotesPanelPrefs().listOpen);
  const [listPosition, setListPosition] = useState<NotesListPosition>(
    () => readNotesPanelPrefs().listPosition,
  );

  useEffect(() => {
    listPositionListeners.add(setListPosition);
    return () => {
      listPositionListeners.delete(setListPosition);
    };
  }, []);

  const updateListOpen = (nextOpen: boolean) => {
    setListOpen(nextOpen);
    writeNotesPanelPrefs({ ...readNotesPanelPrefs(), listOpen: nextOpen });
  };

  const updateListPosition = (nextPosition: NotesListPosition) => {
    writeNotesPanelPrefs({ ...readNotesPanelPrefs(), listPosition: nextPosition });
    for (const listener of listPositionListeners) {
      listener(nextPosition);
    }
  };

  const listSide = resolveNotesListSide(listPosition);
  const lastPageIdRef = useRef<string | null | undefined>(initialPageId);
  const [current, setCurrent] = useState<{ id: string; title: string; icon?: string | null }>();
  const title = current?.title;

  return (
    <aside
      id={showHeader ? "coding-notes" : undefined}
      aria-label={t("coding.notesPanel.title")}
      className="h-full min-h-0 bg-background"
    >
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title={t("coding.notesPanel.title")}
            closeLabel={t("coding.panelHeader.collapseRight")}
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
                  size="icon-sm"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={t("coding.notesPanel.mentionAria")}
                  title={t("coding.notesPanel.mentionTitle")}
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
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("coding.notesPanel.list")}
                  aria-pressed={listOpen}
                  title={t("coding.notesPanel.list")}
                  className={cn(
                    "text-muted-foreground hover:text-foreground",
                    listOpen && "bg-accent text-foreground",
                  )}
                  onClick={() => updateListOpen(!listOpen)}
                >
                  <List aria-hidden="true" />
                </Button>
              </>
            }
            menu={
              <>
                <DropdownMenuCheckboxItem
                  checked={listOpen}
                  onCheckedChange={(checked) => updateListOpen(checked === true)}
                >
                  {t("coding.notesPanel.showList")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    {t("coding.notesPanel.listPosition")}
                    <span className="flex-1 pl-4 text-right text-muted-foreground">
                      {NOTES_LIST_POSITION_LABEL[listPosition]}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={listPosition}
                      onValueChange={(value) =>
                        updateListPosition(value === "left" || value === "right" ? value : "auto")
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
                <DropdownMenuItem
                  onSelect={() => {
                    if (current?.id) writeLastPage(current.id);
                    void navigate({ to: "/notes" });
                  }}
                >
                  {t("coding.notesPanel.openInPage")}
                </DropdownMenuItem>
              </>
            }
          />
        )}
        {!isDesktop ? (
          <p className="p-3 text-sm text-muted-foreground">{t("coding.notesPanel.macOnly")}</p>
        ) : (
          // 切到笔记页时这里不渲染：Coding 页只是藏起来、没卸载，
          // 两个编辑器同时开着同一篇会各存各的、互相盖掉。切回来时按本标签记住的页面重读最新内容。
          module === "coding" && (
            <NotesWorkspace
              sidebarOpen={listOpen}
              sidebarPosition={listSide}
              sidebarClassName={cn(
                "w-52 border-border/60",
                listSide === "right" ? "border-l" : "border-r",
              )}
              visible={visible}
              initialPageId={lastPageIdRef.current}
              onOpenInNewTab={onOpenInNewTab}
              onOpenExternalLink={(url) => browserRequests.send({ url })}
              onSelectedChange={(note) => {
                lastPageIdRef.current = note?.id ?? null;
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
