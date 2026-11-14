import type { PageBacklink } from "@sololab/desktop/api";
import { Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { PageIcon } from "./page-icon.tsx";
import { pageTitle } from "./page-tree.ts";

/**
 * 反向链接按钮：点开列出哪些页面链到了这一页，点一行就打开那一页。
 *
 * 每次点开都重新查一遍，所以别的笔记刚加的、刚删的链接都对得上，不用盯着笔记库的变化。
 */
export function NoteBacklinksButton({
  load,
  onSelect,
}: {
  load: () => Promise<PageBacklink[]>;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  // undefined 是还在查，null 是没查出来。
  const [backlinks, setBacklinks] = useState<PageBacklink[] | null>();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setBacklinks(undefined);
    load().then(
      (next) => !cancelled && setBacklinks(next),
      () => !cancelled && setBacklinks(null),
    );
    return () => {
      cancelled = true;
    };
  }, [open, load]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="打开反向链接" title="反向链接">
          <Link2 aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex max-h-[70dvh] w-64 flex-col p-2 [--scroll-shadow-color:var(--popover)]"
      >
        <p className="px-2 py-1 text-xs text-muted-foreground">链接到这里的笔记</p>
        <ScrollShadow className="min-h-0 flex-1" aria-label="反向链接滚动区域">
          <nav aria-label="反向链接">
            {backlinks === null ? (
              <p className="px-2 py-3 text-sm text-destructive">没查出来，关掉再点开试试。</p>
            ) : backlinks?.length === 0 ? (
              <p className="px-2 py-3 text-sm text-muted-foreground">
                还没有笔记链接到这里。在别的笔记里打 @ 可以链过来。
              </p>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {backlinks?.map((backlink) => (
                  <li key={backlink.id}>
                    <Button
                      variant="ghost"
                      className="h-auto min-h-8 w-full justify-start py-1.5 text-left font-normal whitespace-normal text-muted-foreground"
                      onClick={() => {
                        setOpen(false);
                        onSelect(backlink.id);
                      }}
                    >
                      <PageIcon icon={backlink.icon} />
                      <span className="line-clamp-2 break-words">{pageTitle(backlink.title)}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </nav>
        </ScrollShadow>
      </PopoverContent>
    </Popover>
  );
}
