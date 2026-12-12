import type { TrashedPage } from "@sololab/desktop/api";
import { Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty.tsx";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "../../components/ui/item.tsx";
import { formatLocaleDate, useT } from "../../lib/i18n/index.ts";
import { PageIcon } from "./page-icon.tsx";
import { pageTitle } from "./page-tree.ts";

/** 进废纸篓多久以后自动清掉（天）。要跟主进程 notes-store.ts 里的一致。 */
const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 还有几天会被自动清掉。不到一天的算 1 天；已经到期的（等下次启动清）算 0。 */
export function daysLeft(deletedAt: string, now = Date.now()): number {
  const left = TRASH_DAYS - (now - Date.parse(deletedAt)) / DAY_MS;
  return Math.max(0, Math.ceil(left));
}

/**
 * 废纸篓页面：占着正文的位置，列出删掉的页面，能放回去，也能彻底删除。
 *
 * 只列被直接删的那一页，跟着它一起删的子页面不单独列，恢复时一起回来。
 * 打开时、每次操作完、外面的页面有变化（revision 变了）时都重新查一遍。
 */
export function NotesTrashPage({
  load,
  revision,
  onRestore,
  onPurge,
  headerActions,
}: {
  load: () => Promise<TrashedPage[]>;
  /** 外面的页面一有变化就换一个值（比如直接传页面树），这里跟着重新查。 */
  revision?: unknown;
  onRestore: (id: string) => Promise<void>;
  /** 彻底删除，回不来。这里已经问过确认了。 */
  onPurge: (id: string) => Promise<void>;
  /** 外层容器（如 Coding 右侧笔记面板）附加在顶栏最右侧的按钮。 */
  headerActions?: ReactNode;
}) {
  const { t, locale } = useT();
  // undefined 是还在查，null 是没查出来。
  const [pages, setPages] = useState<TrashedPage[] | null>();
  // 每做完一次操作加一，列表跟着重新查。
  const [version, setVersion] = useState(0);
  const [purging, setPurging] = useState<TrashedPage>();
  const [error, setError] = useState<string>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision、version 变了就是要重新查。
  useEffect(() => {
    let cancelled = false;
    load().then(
      (next) => !cancelled && setPages(next),
      () => !cancelled && setPages(null),
    );
    return () => {
      cancelled = true;
    };
  }, [load, revision, version]);

  const run = async (action: Promise<void>) => {
    try {
      await action;
      setError(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
    setVersion((count) => count + 1);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4">
        <h1 className="text-sm font-medium">{t("notes.trash.title")}</h1>
        {headerActions && <div className="flex shrink-0 items-center gap-1">{headerActions}</div>}
      </header>
      <ScrollShadow className="flex-1" aria-label={t("notes.trash.title")}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 pt-10 pb-10">
          <p className="text-sm text-muted-foreground">
            {t("notes.trash.hint", { days: TRASH_DAYS })}
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {pages === null ? (
            <p className="text-sm text-destructive">{t("notes.trash.loadError")}</p>
          ) : pages?.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Trash2 />
                </EmptyMedia>
                <EmptyTitle>{t("notes.trash.emptyTitle")}</EmptyTitle>
                <EmptyDescription>{t("notes.trash.emptyDescription")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ItemGroup aria-label={t("notes.trash.listAria")}>
              {pages?.map((page) => {
                const title = pageTitle(page.title);
                const deletedDate = formatLocaleDate(
                  page.deletedAt,
                  { month: "long", day: "numeric" },
                  locale,
                );
                return (
                  <Item key={page.id} variant="outline" size="sm">
                    <ItemMedia variant="icon">
                      <PageIcon icon={page.icon} />
                    </ItemMedia>
                    <ItemContent className="min-w-0">
                      <ItemTitle className="w-full">
                        <span className="truncate" title={title}>
                          {title}
                        </span>
                      </ItemTitle>
                      <ItemDescription>
                        {t("notes.trash.deletedMeta", {
                          date: deletedDate,
                          days: daysLeft(page.deletedAt),
                        })}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={t("notes.trash.restoreAria", { title })}
                        onClick={() => void run(onRestore(page.id))}
                      >
                        {t("notes.trash.restore")}
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        aria-label={t("notes.trash.purgeAria", { title })}
                        onClick={() => setPurging(page)}
                      >
                        {t("notes.trash.purge")}
                      </Button>
                    </ItemActions>
                  </Item>
                );
              })}
            </ItemGroup>
          )}
        </div>
      </ScrollShadow>
      <AlertDialog
        open={Boolean(purging)}
        onOpenChange={(next) => {
          if (!next) setPurging(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("notes.trash.purgeTitle", {
                title: purging ? pageTitle(purging.title) : "",
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("notes.trash.purgeDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (purging) void run(onPurge(purging.id));
              }}
            >
              {t("notes.trash.purge")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
