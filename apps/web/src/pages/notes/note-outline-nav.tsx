import { ListTree } from "lucide-react";
import { useState } from "react";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import type { NoteHeading } from "./note-outline.ts";

export function NoteOutlineNav({
  headings,
  onNavigate,
}: {
  headings: NoteHeading[];
  onNavigate: (id: string) => void;
}) {
  return (
    <ScrollShadow className="min-h-0 flex-1" aria-label="目录滚动区域">
      <nav aria-label="笔记标题目录">
        {headings.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">添加标题后，会在这里显示目录。</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {headings.map((heading) => (
              <li key={heading.id}>
                <Button
                  variant="ghost"
                  className="h-auto min-h-8 w-full justify-start py-1.5 text-left font-normal whitespace-normal text-muted-foreground"
                  style={{ paddingInlineStart: `${8 + (heading.level - 1) * 12}px` }}
                  title={heading.text}
                  onClick={() => {
                    onNavigate(heading.id);
                  }}
                >
                  <span className="line-clamp-2 break-words">{heading.text}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </nav>
    </ScrollShadow>
  );
}

export function NoteOutlineButton({
  headings,
  onNavigate,
  expanded,
  onExpandedChange,
  panelId,
}: {
  headings: NoteHeading[];
  onNavigate: (id: string) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  panelId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={expanded ? "收起标题目录" : "展开标题目录"}
        aria-expanded={expanded}
        aria-controls={panelId}
        title={expanded ? "收起标题目录" : "展开标题目录"}
        className="hidden @[900px]:inline-flex"
        onClick={() => onExpandedChange(!expanded)}
      >
        <ListTree aria-hidden="true" />
      </Button>
      <div className="@[900px]:hidden">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="打开标题目录" title="标题目录">
              <ListTree aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="flex max-h-[70dvh] w-64 flex-col p-2 [--scroll-shadow-color:var(--popover)]"
          >
            <p className="px-2 py-1 text-xs text-muted-foreground">目录</p>
            <NoteOutlineNav
              headings={headings}
              onNavigate={(id) => {
                onNavigate(id);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
    </>
  );
}
