import type { PageTreeNode } from "@sololab/desktop/api";

/** 标题可以是空的，界面上显示成「未命名」。 */
export const pageTitle = (title: string) => title.trim() || "未命名";

/** 从最外层一路到这一页：前面是上级页面，最后一个是它自己。找不到返回 undefined。 */
export function findTrail(tree: PageTreeNode[], id: string): PageTreeNode[] | undefined {
  for (const node of tree) {
    if (node.id === id) return [node];
    const rest = findTrail(node.children, id);
    if (rest) return [node, ...rest];
  }
  return undefined;
}

/** 把树摊平，按显示的顺序。trail 是上级页面的标题，用「 / 」连起来；最外层是空的。 */
export function flattenPages(
  tree: PageTreeNode[],
  depth = 0,
  parents: string[] = [],
): { id: string; title: string; icon?: string | null; depth: number; trail: string }[] {
  return tree.flatMap((node) => [
    {
      id: node.id,
      title: pageTitle(node.title),
      icon: node.icon,
      depth,
      trail: parents.join(" / "),
    },
    ...flattenPages(node.children, depth + 1, [...parents, pageTitle(node.title)]),
  ]);
}

/** 这一页的上级页面的 id。最外层是 null；找不到这一页是 undefined。 */
export function parentIdOf(tree: PageTreeNode[], id: string): string | null | undefined {
  const trail = findTrail(tree, id);
  if (!trail) return undefined;
  return trail.at(-2)?.id ?? null;
}

/** 能不能把这一页挪到 parentId 下面（null 是最外层）：不能挪进自己或者自己下面。 */
export function canMovePage(tree: PageTreeNode[], id: string, parentId: string | null): boolean {
  if (parentId === null) return true;
  const trail = findTrail(tree, parentId);
  return trail !== undefined && !trail.some((node) => node.id === id);
}

/** 拖到一行上时落在哪：上边缘是排到它前面，下边缘是排到它后面，中间是放进它里面。 */
export type DropZone = "before" | "after" | "inside";

/**
 * 把「拖到 targetId 的哪个位置」换成「挪到谁下面、排第几个」。不能这么挪的返回 undefined。
 * index 是把拖着的那一页先拿掉以后的位置，跟主进程的 move 对得上。
 */
export function dropPlacement(
  tree: PageTreeNode[],
  draggedId: string,
  targetId: string,
  zone: DropZone,
): { parentId: string | null; index?: number } | undefined {
  if (draggedId === targetId) return undefined;
  if (zone === "inside") {
    return canMovePage(tree, draggedId, targetId) ? { parentId: targetId } : undefined;
  }
  const trail = findTrail(tree, targetId);
  if (!trail || trail.some((node) => node.id === draggedId)) return undefined;
  const parent = trail.at(-2);
  const siblings = (parent ? parent.children : tree)
    .map((node) => node.id)
    .filter((id) => id !== draggedId);
  const at = siblings.indexOf(targetId);
  return { parentId: parent?.id ?? null, index: zone === "before" ? at : at + 1 };
}
