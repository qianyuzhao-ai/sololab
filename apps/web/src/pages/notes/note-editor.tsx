import "@blocknote/shadcn/style.css";
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
  type PartialBlock,
} from "@blocknote/core";
import {
  createReactBlockSpec,
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import { Network } from "lucide-react";
import { useSyncExternalStore } from "react";

/**
 * 第 0 块验证用的自定义块：思维导图的占位。
 *
 * 现在只把大纲原样显示出来，证明三件事：能登记成一种块、数据（outline）能跟着文档存、
 * 能出现在 / 菜单里。真正画成思维导图是以后的事。
 */
const mindmapBlock = createReactBlockSpec(
  {
    type: "mindmap",
    propSchema: { outline: { default: "- 中心主题\n  - 分支" } },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-muted p-3">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Network aria-hidden="true" className="size-3.5" />
          思维导图（占位）
        </div>
        <textarea
          className="min-h-20 w-full resize-y bg-transparent font-mono text-sm outline-none"
          value={block.props.outline}
          onChange={(event) =>
            editor.updateBlock(block, { props: { outline: event.target.value } })
          }
        />
      </div>
    ),
  },
);

export const noteSchema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, mindmap: mindmapBlock() },
});

export type NoteBlock = PartialBlock<
  typeof noteSchema.blockSchema,
  typeof noteSchema.inlineContentSchema,
  typeof noteSchema.styleSchema
>;

function subscribeDark(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/** 深浅色跟着 <html> 上的 .dark 走，跟应用其他地方一致。 */
function useDark() {
  return useSyncExternalStore(subscribeDark, () =>
    document.documentElement.classList.contains("dark"),
  );
}

export function NoteEditor({
  initialContent,
  onChange,
}: {
  /** 存下来的块，原样传回来。空的或者不传，就是一篇空笔记。 */
  initialContent?: unknown[];
  /** 文档每次变化都会调，参数是整篇文档的块（可以直接 JSON.stringify 存起来）。 */
  onChange?: (document: unknown[]) => void;
}) {
  const dark = useDark();
  const editor = useCreateBlockNote({
    schema: noteSchema,
    // BlockNote 不接受空数组。
    initialContent: initialContent?.length ? (initialContent as NoteBlock[]) : undefined,
  });

  return (
    <BlockNoteView
      data-selectable
      editor={editor}
      theme={dark ? "dark" : "light"}
      slashMenu={false}
      onChange={() => onChange?.(editor.document)}
    >
      <SuggestionMenuController
        triggerCharacter="/"
        getItems={async (query) =>
          filterSuggestionItems(
            [
              ...getDefaultReactSlashMenuItems(editor),
              {
                title: "思维导图",
                subtext: "用缩进的列表写一张思维导图",
                aliases: ["mindmap", "siweidaotu", "导图"],
                group: "其他",
                icon: <Network className="size-4" />,
                onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "mindmap" }),
              },
            ],
            query,
          )
        }
      />
    </BlockNoteView>
  );
}
