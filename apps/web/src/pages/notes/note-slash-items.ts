import type { DefaultReactSuggestionItem } from "@blocknote/react";

/** 对应当前 BlockNote 的输入规则，除分隔线外均在行首输入后按空格触发。 */
const inputShortcuts: Record<string, string> = {
  heading: "#",
  heading_2: "##",
  heading_3: "###",
  heading_4: "####",
  heading_5: "#####",
  heading_6: "######",
  quote: ">",
  bullet_list: "-",
  numbered_list: "1.",
  check_list: "[ ]",
  code_block: "```",
  divider: "---",
};

export function compactNoteSlashItem(item: DefaultReactSuggestionItem): DefaultReactSuggestionItem {
  // 官方 React 类型省略了 key，但运行时保留了它；用稳定的 key 匹配，不依赖中文标题。
  const key = "key" in item && typeof item.key === "string" ? item.key : undefined;
  return {
    ...item,
    size: "small",
    subtext: undefined,
    badge: key ? inputShortcuts[key] : undefined,
  };
}

/** 官方菜单以组名作为标题的 React key，同组必须连续，避免过滤时残留重复标题。 */
export function groupNoteSlashItems(
  items: DefaultReactSuggestionItem[],
): DefaultReactSuggestionItem[] {
  const groups = new Map<string | undefined, DefaultReactSuggestionItem[]>();
  for (const item of items) {
    const group = groups.get(item.group);
    if (group) group.push(item);
    else groups.set(item.group, [item]);
  }
  return [...groups.values()].flat();
}
