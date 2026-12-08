import type { PageTreeNode } from "@sololab/desktop/api";
import { useEffect, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { canMovePage, findTrail, flattenPages, pageTitle, parentIdOf } from "./page-tree.ts";
import { PageTreeRow } from "./page-tree-row.tsx";

/** 「移到…」弹窗：列出能去的页面，点一个就挪到它下面。 */
export function MoveDialog({
  pageId,
  tree,
  onMove,
  onOpenChange,
}: {
  /** 要挪的页面。不传就是关着。 */
  pageId?: string;
  tree: PageTreeNode[];
  onMove: (id: string, parentId: string | null) => Promise<void>;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useT();
  const [error, setError] = useState<string>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换一个要挪的页面就清掉上次的报错。
  useEffect(() => setError(undefined), [pageId]);

  const page = pageId ? findTrail(tree, pageId)?.at(-1) : undefined;
  const current = pageId ? parentIdOf(tree, pageId) : undefined;
  const move = async (parentId: string | null) => {
    if (!pageId) return;
    try {
      await onMove(pageId, parentId);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <Dialog
      open={Boolean(page)}
      onOpenChange={onOpenChange}
      size="s"
      title={
        page
          ? t("notes.moveDialog.title", { title: pageTitle(page.title) })
          : t("notes.moveDialog.fallbackTitle")
      }
      footer={
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          {t("common.cancel")}
        </Button>
      }
    >
      <div className="flex max-h-80 flex-col overflow-auto">
        {pageId &&
          [
            { id: null, title: t("notes.moveDialog.topLevel"), depth: 0, icon: null },
            ...flattenPages(tree).map((target) => ({ ...target, depth: target.depth + 1 })),
          ].map((target) => (
            <PageTreeRow
              key={target.id ?? ""}
              title={target.title}
              icon={target.icon}
              depth={target.depth}
              hasChildren={false}
              // 已经在那下面的不用挪；不能挪进自己或者自己下面。
              disabled={target.id === current || !canMovePage(tree, pageId, target.id)}
              onOpen={() => void move(target.id)}
            />
          ))}
      </div>
      {error && <p className="pt-2 text-sm text-destructive">{error}</p>}
    </Dialog>
  );
}
