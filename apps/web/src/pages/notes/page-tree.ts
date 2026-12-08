import type { PageTreeNode } from "@sololab/desktop/api";
import { t } from "../../lib/i18n/index.ts";

/** 标题可以是空的，界面上显示成「未命名」。 */
export const pageTitle = (title: string) => title.trim() || t("common.untitled");

/** 按搜索词把文字拆成普通段和命中段，供侧栏搜索和库筛选共用。 */
export function splitHighlightParts(
  text: string,
  terms: string[],
): { key: number; text: string; matched: boolean }[] {
  if (!terms.length) return [{ key: 0, text, matched: false }];
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // 用带括号的正则切开：奇数位就是命中的词。
  const parts = text.split(new RegExp(`(${escaped.join("|")})`, "gi"));
  let offset = 0;
  const result: { key: number; text: string; matched: boolean }[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index] ?? "";
    if (!part) continue;
    result.push({ key: offset, text: part, matched: index % 2 === 1 });
    offset += part.length;
  }
  return result;
}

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

/** 统计整棵页面树里一共有多少页（包含所有子页面）。 */
export function countPages(tree: PageTreeNode[]): number {
  let total = 0;
  for (const node of tree) total += 1 + countPages(node.children);
  return total;
}

/** 收集所有有子页面的节点 id，供侧栏和库页做全部展开/折叠判断。 */
export function collectParentIds(tree: PageTreeNode[]): string[] {
  const ids: string[] = [];
  const walk = (nodes: PageTreeNode[]) => {
    for (const node of nodes) {
      if (!node.children.length) continue;
      ids.push(node.id);
      walk(node.children);
    }
  };
  walk(tree);
  return ids;
}

/** 库列表里的一行，带着缩进深度和画父子连接线需要的结构信息。 */
export type LibraryPageRow = {
  id: string;
  title: string;
  icon?: string | null;
  updatedAt?: string;
  depth: number;
  /** 上级页面的标题，用「 / 」连起来；最外层是空的。 */
  trail: string;
  /** 原树里有没有子页面。 */
  hasChildren: boolean;
  /** 原树里这一页下面一共有多少个后代子页面。 */
  descendantCount: number;
  /** 当前列表里这一行紧接着有没有展开显示的子行，用来画向下连线。 */
  showingChildren: boolean;
  /** 在当前可见的这一层同级里是不是最后一个，决定画拐角还是三岔。 */
  isLast: boolean;
  /** 每一层祖先在下面还有没有兄弟，true 就画一条贯通的竖线。 */
  ancestorGuides: boolean[];
  /** 筛选模式下是否直接命中关键词；仅作为路径上下文保留的祖先为 false。 */
  matched: boolean;
};

type AnnotatedNode = {
  node: PageTreeNode;
  title: string;
  trail: string;
  descendantCount: number;
  matched: boolean;
  children: AnnotatedNode[];
};

function countDescendants(node: PageTreeNode): number {
  let total = 0;
  for (const child of node.children) total += 1 + countDescendants(child);
  return total;
}

function annotateTree(
  nodes: PageTreeNode[],
  terms: string[],
  parents: string[] = [],
): AnnotatedNode[] {
  const result: AnnotatedNode[] = [];
  for (const node of nodes) {
    const title = pageTitle(node.title);
    const trail = parents.join(" / ");
    const haystack = [...parents, title].join(" ").toLowerCase();
    const selfMatched = !terms.length || terms.every((term) => haystack.includes(term));
    const children = annotateTree(node.children, terms, [...parents, title]);
    if (!selfMatched && !children.length) continue;
    result.push({
      node,
      title,
      trail,
      descendantCount: countDescendants(node),
      matched: selfMatched,
      children,
    });
  }
  return result;
}

/**
 * 把页面树展平成「库」视图用的列表。
 *
 * - 没输筛选词时，默认把所有层级的页面都展开；传入 collapsed 时，折叠对应节点的子页面。
 * - 输了筛选词时，按「标题 + 所属上级路径」匹配所有词，自动展开命中的分支，并把路径上的祖先一起带上。
 */
export function buildLibraryRows(
  tree: PageTreeNode[],
  options: { collapsed?: ReadonlySet<string>; query?: string } = {},
): LibraryPageRow[] {
  const terms = (options.query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = terms.length > 0;
  const collapsed = options.collapsed;
  const annotated = annotateTree(tree, terms);
  const rows: LibraryPageRow[] = [];

  const flatten = (nodes: AnnotatedNode[], depth: number, ancestorGuides: boolean[]) => {
    nodes.forEach((entry, index) => {
      const isLast = index === nodes.length - 1;
      const expandChildren = filtering || !collapsed?.has(entry.node.id);
      const visibleChildren = expandChildren ? entry.children : [];
      rows.push({
        id: entry.node.id,
        title: entry.title,
        icon: entry.node.icon,
        updatedAt: entry.node.updatedAt,
        depth,
        trail: entry.trail,
        hasChildren: entry.node.children.length > 0,
        descendantCount: entry.descendantCount,
        showingChildren: visibleChildren.length > 0,
        isLast,
        ancestorGuides,
        matched: entry.matched,
      });
      if (visibleChildren.length > 0) {
        const nextGuides = depth === 0 ? [] : [...ancestorGuides, !isLast];
        flatten(visibleChildren, depth + 1, nextGuides);
      }
    });
  };

  flatten(annotated, 0, []);
  return rows;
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
