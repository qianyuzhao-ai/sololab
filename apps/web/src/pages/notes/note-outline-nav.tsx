import { ListTree } from "lucide-react";
import { useState } from "react";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { useT } from "../../lib/i18n/index.ts";
import type { NoteHeading } from "./note-outline.ts";

export function NoteOutlineNav({
  headings,
  onNavigate,
}: {
  headings: NoteHeading[];
  onNavigate: (id: string) => void;
}) {
  const { t } = useT();
  return (
    <ScrollShadow className="min-h-0 flex-1" aria-label={t("notes.outline.scrollAria")}>
      <nav aria-label={t("notes.outline.navAria")}>
        {headings.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{t("notes.outline.empty")}</p>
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
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={expanded ? t("notes.outline.collapse") : t("notes.outline.expand")}
        aria-expanded={expanded}
        aria-controls={panelId}
        title={expanded ? t("notes.outline.collapse") : t("notes.outline.expand")}
        className="hidden @[900px]:inline-flex"
        onClick={() => onExpandedChange(!expanded)}
      >
        <ListTree aria-hidden="true" />
      </Button>
      <div className="@[900px]:hidden">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("notes.outline.open")}
              title={t("notes.outline.title")}
            >
              <ListTree aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="flex max-h-[70dvh] w-64 flex-col p-2 [--scroll-shadow-color:var(--popover)]"
          >
            <p className="px-2 py-1 text-xs text-muted-foreground">{t("notes.outline.heading")}</p>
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
