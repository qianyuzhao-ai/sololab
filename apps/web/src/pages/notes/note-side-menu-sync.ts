import type {
  BlockNoteEditor,
  BlockSchema,
  InlineContentSchema,
  StyleSchema,
} from "@blocknote/core";
import { SideMenuExtension } from "@blocknote/core/extensions";

/** 菜单打开时锁定操作对象，但颜色等块属性仍需跟随文档更新。 */
export function syncNoteSideMenuBlock<
  B extends BlockSchema,
  I extends InlineContentSchema,
  S extends StyleSchema,
>(editor: BlockNoteEditor<B, I, S>): () => void {
  const menu = editor.getExtension(SideMenuExtension);
  if (!menu) return () => {};
  return editor.onChange(() => {
    const state = menu.store.state;
    if (!menu.menuFrozen || !state?.show) return;
    const block = editor.getBlock(state.block.id);
    if (block === state.block) return;
    menu.store.setState(block ? { ...state, block } : { ...state, show: false });
  });
}
