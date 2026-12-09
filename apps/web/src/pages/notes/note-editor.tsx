import "@blocknote/shadcn/style.css";
import "@blocknote/xl-ai/style.css";
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
  type PartialBlock,
} from "@blocknote/core";
import { SideMenuExtension } from "@blocknote/core/extensions";
import { en, zh } from "@blocknote/core/locales";
import {
  BlockColorsItem,
  createReactBlockSpec,
  DeleteLinkButton,
  DragHandleMenu,
  EditLinkButton,
  FormattingToolbar,
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  getFormattingToolbarItems,
  LinkToolbar,
  LinkToolbarController,
  type LinkToolbarProps,
  RemoveBlockItem,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  TableColumnHeaderItem,
  TableRowHeaderItem,
  useComponentsContext,
  useCreateBlockNote,
  useDictionary,
  useExtension,
  useExtensionState,
} from "@blocknote/react";
import { BlockNoteView, ShadCNDefaultComponents } from "@blocknote/shadcn";
import {
  AIExtension,
  AIMenuController,
  AIToolbarButton,
  getAISlashMenuItems,
} from "@blocknote/xl-ai";
import { en as aiEn, zh as aiZh } from "@blocknote/xl-ai/locales";
import type { NoteExportFormat, NoteOp } from "@sololab/desktop/api";
import {
  Columns3,
  ExternalLink,
  FilePlus,
  Highlighter,
  Network,
  Palette,
  Rows3,
  Trash2,
} from "lucide-react";
import {
  type ComponentProps,
  type MouseEvent as ReactMouseEvent,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";
import { readBrowserPrefs } from "../../lib/coding/browser-prefs.ts";
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { NoteAIMenu } from "./note-ai-menu.tsx";
import { NoteAISaveGuard } from "./note-ai-save-guard.ts";
import { noteAITools } from "./note-ai-tools.ts";
import { createNotesAITransport } from "./note-ai-transport.ts";
import { noteCalloutBlock } from "./note-callout-block.tsx";
import { noteCodeBlock } from "./note-code-block.tsx";
import { noteSyntaxHighlighting } from "./note-code-languages.ts";
import { createNoteExport } from "./note-export.ts";
import {
  matchNoteLinkTargets,
  NoteLinksContext,
  type NoteLinkTarget,
  noteLink,
} from "./note-link.tsx";
import { collectNoteHeadings, type NoteHeading, scrollToNoteHeading } from "./note-outline.ts";
import { syncNoteSideMenuBlock } from "./note-side-menu-sync.ts";
import { compactNoteSlashItem, groupNoteSlashItems } from "./note-slash-items.ts";
import { countNoteBody } from "./note-word-count.ts";
import { PageIcon } from "./page-icon.tsx";

function MindmapBlockView({
  outline,
  editable,
  onChange,
}: {
  outline: string;
  editable: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useT();
  return (
    <div className="my-1.5 flex w-full flex-col gap-2 rounded-lg border border-border bg-muted p-3">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Network aria-hidden="true" className="size-3.5" />
        {t("notes.editor.mindmapPlaceholder")}
      </div>
      <textarea
        readOnly={!editable}
        className="min-h-20 w-full resize-y bg-transparent font-mono text-sm outline-none"
        value={outline}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/**
 * 第 0 块验证用的自定义块：思维导图的占位。
 *
 * 现在只把大纲原样显示出来，证明三件事：能登记成一种块、数据（outline）能跟着文档存、
 * 能出现在 / 菜单里。真正画成思维导图是以后的事。
 */
const mindmapBlock = createReactBlockSpec(
  {
    type: "mindmap",
    propSchema: { outline: { default: "- Central topic\n  - Branch" } },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <MindmapBlockView
        outline={block.props.outline}
        editable={editor.isEditable}
        onChange={(outline) => editor.updateBlock(block, { props: { outline } })}
      />
    ),
  },
);

export const noteSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    codeBlock: noteCodeBlock,
    callout: noteCalloutBlock,
    mindmap: mindmapBlock(),
  },
  inlineContentSpecs: { ...defaultInlineContentSpecs, noteLink },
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

export type NoteEditorHandle = {
  export(
    format: NoteExportFormat,
    title: string,
    readAsset: (url: string) => Promise<string>,
  ): Promise<string | Uint8Array>;
  scrollToHeading(id: string): void;
  /**
   * 把 agent 对这篇笔记的修改照着做一遍。只动它改的那几个块，人正在写的别的块不受影响。
   * 做完编辑器会像人改了一样触发 onChange，外面照常保存。
   */
  applyOps(ops: NoteOp[]): void;
};

/** 块菜单打开时标记操作对象，不改变编辑器选区或文档。 */
function NoteBlockMenuHighlight() {
  const sideMenu = useExtension(SideMenuExtension);
  const blockId = useExtensionState(SideMenuExtension, {
    selector: (state) => (sideMenu.menuFrozen ? state?.block.id : undefined),
  });

  if (!blockId) return null;
  return (
    <style>{`.bn-root .bn-block[data-id="${CSS.escape(blockId)}"] > .bn-block-content,
    .bn-root .bn-block[data-id="${CSS.escape(blockId)}"]:has(> .bn-react-node-view-renderer > .bn-block-content[data-content-type="callout"]) {
      border-radius: calc(var(--radius) - 2px);
      box-shadow: inset 0 0 0 100vmax color-mix(in oklab, var(--color-blue-500) 18%, transparent);
    }`}</style>
  );
}

const DefaultMenuContent = ShadCNDefaultComponents.DropdownMenu.DropdownMenuContent;

function NoteMenuContent(props: ComponentProps<typeof DefaultMenuContent>) {
  const isBlockMenu =
    typeof props.className === "string" &&
    props.className.split(/\s+/).includes("bn-drag-handle-menu");
  return (
    <DefaultMenuContent
      {...props}
      side={isBlockMenu ? "left" : props.side}
      align={isBlockMenu ? "start" : props.align}
    />
  );
}

const noteUIComponents = {
  DropdownMenu: {
    ...ShadCNDefaultComponents.DropdownMenu,
    DropdownMenuContent: NoteMenuContent,
  },
};

function NoteDragHandleMenu() {
  const dict = useDictionary();
  return (
    <DragHandleMenu>
      <RemoveBlockItem>
        <Trash2 className="size-4" /> {dict.drag_handle.delete_menuitem}
      </RemoveBlockItem>
      <BlockColorsItem>
        <Palette className="size-4" /> {dict.drag_handle.colors_menuitem}
      </BlockColorsItem>
      <TableRowHeaderItem>
        <Rows3 className="size-4" /> {dict.drag_handle.header_row_menuitem}
      </TableRowHeaderItem>
      <TableColumnHeaderItem>
        <Columns3 className="size-4" /> {dict.drag_handle.header_column_menuitem}
      </TableColumnHeaderItem>
    </DragHandleMenu>
  );
}

function NoteSideMenu() {
  return <SideMenu dragHandleMenu={NoteDragHandleMenu} />;
}

/**
 * 决定笔记里点开一条网页链接时该走内置浏览器还是系统默认浏览器：
 * - 只有 http/https 链接、未按修饰键、用户开启了「在内置浏览器中打开链接」且外层提供了内置打开入口时，才进内置浏览器；
 * - 其余一律走系统浏览器，且保证两者互斥、绝不同时触发两次。
 */
export function resolveNoteExternalLinkAction(
  rawUrl: string,
  {
    preferBuiltinBrowser,
    hasBuiltinHandler,
    hasModifiers = false,
    baseUrl = "https://sololab.local/",
  }: {
    preferBuiltinBrowser: boolean;
    hasBuiltinHandler: boolean;
    hasModifiers?: boolean;
    baseUrl?: string;
  },
): { action: "builtin" | "external"; url: string } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, baseUrl);
    if (
      /^https?:$/i.test(parsed.protocol) &&
      preferBuiltinBrowser &&
      hasBuiltinHandler &&
      !hasModifiers
    ) {
      return { action: "builtin", url: parsed.href };
    }
    return { action: "external", url: parsed.href };
  } catch {
    return null;
  }
}

function NoteFormattingToolbar() {
  return (
    <FormattingToolbar>
      {getFormattingToolbarItems()}
      {isDesktop && <AIToolbarButton />}
    </FormattingToolbar>
  );
}

function NoteOpenLinkButton({
  url,
  onOpen,
}: {
  url: string;
  onOpen: (url: string, hasModifiers: boolean) => void;
}) {
  const Components = useComponentsContext();
  const dict = useDictionary();
  if (!Components) return null;
  return (
    <Components.LinkToolbar.Button
      className="bn-button"
      mainTooltip={dict.link_toolbar.open.tooltip}
      label={dict.link_toolbar.open.tooltip}
      isSelected={false}
      onClick={(event: ReactMouseEvent) => {
        onOpen(url, event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
      }}
      icon={<ExternalLink className="size-4" />}
    />
  );
}

export function NoteEditor({
  initialContent,
  onChange,
  uploadFile,
  resolveFileUrl,
  onHeadingsChange,
  onWordCountChange,
  linkTargets,
  selfId,
  onOpenNote,
  onCreateSubpage,
  onOpenExternalLink,
  ref,
}: {
  ref?: Ref<NoteEditorHandle>;
  /**
   * 贴图、拖文件进来时怎么存。返回记在正文里的地址。不传就不能传文件，只能填网址。
   * 这两个函数只在编辑器建出来时读一次，之后换了也不生效，所以外面要传不会变的。
   */
  uploadFile?: (file: File) => Promise<string>;
  /** 把正文里记的地址换成能显示的地址。 */
  resolveFileUrl?: (url: string) => Promise<string>;
  /** 存下来的块，原样传回来。空的或者不传，就是一篇空笔记。 */
  initialContent?: unknown[];
  /** 文档每次变化都会调，参数是整篇文档的块（可以直接 JSON.stringify 存起来）。 */
  onChange?: (document: unknown[]) => void;
  onHeadingsChange?: (headings: NoteHeading[]) => void;
  onWordCountChange?: (count: number) => void;
  /** 能链接的笔记。给了才有 @ 菜单；正文里的笔记链接也靠它显示现在的标题。 */
  linkTargets?: NoteLinkTarget[];
  /** 这篇笔记自己的 id，@ 菜单里不列它。 */
  selfId?: string;
  /** 点了正文里的笔记链接，参数是目标页面的 id。 */
  onOpenNote?: (id: string) => void;
  /**
   * 在这一页下面新建一个子页面，返回它的 id；没建成返回 undefined。
   * 给了才有 / 菜单里的「子页面」：建好以后在光标那一行放一个指向它的链接，然后打开它。
   */
  onCreateSubpage?: () => Promise<string | undefined>;
  /** 在内置浏览器中打开网页链接的回调（例如 Coding 右侧笔记面板）。 */
  onOpenExternalLink?: (url: string) => void;
}) {
  const { t, locale } = useT();
  const dark = useDark();
  const targetsRef = useRef(linkTargets);
  targetsRef.current = linkTargets;
  const openRef = useRef(onOpenNote);
  openRef.current = onOpenNote;
  const createSubpageRef = useRef(onCreateSubpage);
  createSubpageRef.current = onCreateSubpage;
  const openExternalLinkRef = useRef(onOpenExternalLink);
  openExternalLinkRef.current = onOpenExternalLink;

  const openNoteUrl = useCallback((rawUrl: string, hasModifiers: boolean) => {
    const resolved = resolveNoteExternalLinkAction(rawUrl, {
      preferBuiltinBrowser: isDesktop && readBrowserPrefs().openLinksInBrowser,
      hasBuiltinHandler: Boolean(openExternalLinkRef.current),
      hasModifiers,
      baseUrl: typeof window !== "undefined" ? window.location.href : undefined,
    });
    if (!resolved) return;
    if (resolved.action === "builtin") {
      openExternalLinkRef.current?.(resolved.url);
    } else {
      window.open(resolved.url, "_blank", "noopener,noreferrer");
    }
  }, []);

  const renderLinkToolbar = useCallback(
    (props: LinkToolbarProps) => (
      <LinkToolbar {...props}>
        <EditLinkButton
          url={props.url}
          text={props.text}
          range={props.range}
          setToolbarOpen={props.setToolbarOpen}
          setToolbarPositionFrozen={props.setToolbarPositionFrozen}
        />
        <NoteOpenLinkButton url={props.url} onOpen={openNoteUrl} />
        <DeleteLinkButton range={props.range} setToolbarOpen={props.setToolbarOpen} />
      </LinkToolbar>
    ),
    [openNoteUrl],
  );
  const links = useMemo(() => {
    if (!linkTargets) return null;
    const byId = new Map(linkTargets.map((target) => [target.id, target]));
    return {
      find: (id: string) => byId.get(id),
      open: (id: string) => openRef.current?.(id),
    };
  }, [linkTargets]);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const transport = useMemo(
    () =>
      createNotesAITransport({
        start: (...args) => desktop().notesAI.start(...args),
        cancel: (id) => desktop().notesAI.cancel(id),
      }),
    [],
  );
  const baseDictionary = locale === "en" ? en : zh;
  const aiDictionary = locale === "en" ? aiEn : aiZh;
  const editor = useCreateBlockNote({
    schema: noteSchema,
    // 关掉浏览器自带的拼写检查，避免笔记里的英文词、命令、标识符被标红波浪线。
    domAttributes: { editor: { spellcheck: "false" } },
    // 统一接管正文链接点击（ProseMirror 在 mouseup 阶段触发），避免与外层 click 拦截冲突导致系统浏览器与内置浏览器双开。
    links: {
      onClick: (event, blockNoteEditor) => {
        const target = event.target instanceof Element ? event.target : null;
        const anchor = target?.closest('a[data-inline-content-type="link"]');
        const href =
          (anchor instanceof HTMLAnchorElement ? anchor.getAttribute("href") : null) ??
          blockNoteEditor.getSelectedLinkUrl();
        if (!href) return false;
        openNoteUrl(href, event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
        return true;
      },
    },
    extensions: [
      noteSyntaxHighlighting,
      AIExtension({ transport, streamToolsProvider: noteAITools }),
    ],
    dictionary:
      locale === "en"
        ? {
            ...en,
            ai: aiDictionary,
            placeholders: {
              ...en.placeholders,
              callout: t("notes.editor.calloutPlaceholder"),
            },
          }
        : {
            ...zh,
            ai: aiDictionary,
            placeholders: {
              ...zh.placeholders,
              toggleListItem: t("notes.editor.toggleListItemPlaceholder"),
              callout: t("notes.editor.calloutPlaceholder"),
            },
            toggle_blocks: {
              ...zh.toggle_blocks,
              add_block_button: t("notes.editor.toggleAddBlock"),
            },
            formatting_toolbar: {
              ...zh.formatting_toolbar,
              align_justify: { tooltip: t("notes.editor.alignJustify") },
            },
            file_panel: {
              ...zh.file_panel,
              upload: { ...zh.file_panel.upload, upload_error: t("notes.editor.uploadError") },
              embed: {
                ...zh.file_panel.embed,
                url_placeholder: t("notes.editor.embedUrlPlaceholder"),
              },
            },
          },
    // BlockNote 不接受空数组。
    initialContent: initialContent?.length ? (initialContent as NoteBlock[]) : undefined,
    uploadFile,
    resolveFileUrl,
  });

  const ai = useMemo(() => {
    const extension = editor.getExtension(AIExtension);
    if (!extension) throw new Error(t("notes.editor.aiNotLoaded"));
    return extension;
  }, [editor, t]);
  useEffect(() => syncNoteSideMenuBlock(editor), [editor]);
  useEffect(() => {
    if (!onWordCountChange) return;
    const update = () =>
      onWordCountChange(countNoteBody(editor.document, (id) => links?.find(id)?.title));
    update();
    return editor.onChange(update);
  }, [editor, links, onWordCountChange]);
  useEffect(() => {
    let previous = "";
    const update = () => {
      if (!onHeadingsChange) return;
      const headings = collectNoteHeadings(editor.document);
      const next = JSON.stringify(headings);
      if (previous === next) return;
      previous = next;
      onHeadingsChange(headings);
    };
    update();
    return editor.onChange(update);
  }, [editor, onHeadingsChange]);
  const guard = useMemo(
    () =>
      new NoteAISaveGuard({
        isOpen: () => ai.store.state.aiMenuState !== "closed",
        abort: () => ai.abort(),
        reject: () => ai.rejectChanges(),
        save: () => changeRef.current?.(editor.document),
      }),
    [ai, editor],
  );
  useEffect(() => {
    guard.activate();
    const off = ai.store.subscribe(({ currentVal, prevVal }) => {
      if (currentVal.aiMenuState === "closed" && prevVal.aiMenuState !== "closed") guard.closed();
    });
    return () => {
      off();
      guard.dispose();
    };
  }, [ai, guard]);

  useImperativeHandle(ref, () => ({
    async export(format, title, readAsset) {
      if (ai.store.state.aiMenuState !== "closed") {
        throw new Error(t("notes.editor.exportWhileAIOpen"));
      }
      const labels = new Map(targetsRef.current?.map((target) => [target.id, target.title]));
      return createNoteExport(
        editor.document,
        format,
        title,
        (id) => labels.get(id),
        readAsset,
        locale,
      );
    },
    scrollToHeading(id) {
      scrollToNoteHeading(editor.domElement, id);
    },
    applyOps(ops) {
      const interrupted = ai.store.state.aiMenuState !== "closed";
      void guard
        .external(() => {
          if (interrupted) toast.info(t("notes.editor.externalInterruptedAI"));
          for (const op of ops) {
            try {
              if (op.type === "remove") editor.removeBlocks([op.id]);
              else if (op.type === "replace")
                editor.replaceBlocks([op.id], op.blocks as NoteBlock[]);
              else {
                // 编辑器里永远至少有一个块，所以「放在最后」就是放在最后一个块后面。
                const after = op.afterId ?? editor.document.at(-1)?.id;
                if (after) editor.insertBlocks(op.blocks as NoteBlock[], after, "after");
              }
            } catch {
              // 要改的那个块已经被人删了：这一处跳过，别的照做。
            }
          }
        })
        .catch(() => toast.error(t("notes.editor.externalApplyFailed")));
    },
  }));

  return (
    <NoteLinksContext value={links}>
      <BlockNoteView
        data-selectable
        shadCNComponents={noteUIComponents}
        editor={editor}
        theme={dark ? "dark" : "light"}
        slashMenu={false}
        sideMenu={false}
        formattingToolbar={false}
        linkToolbar={false}
        onClick={(event) => {
          // 链接已在 ProseMirror 的 links.onClick（mouseup 阶段）处理完毕，阻止后续原生 <a> 导航再次触发外链。
          const target = event.target instanceof Element ? event.target : null;
          if (target?.closest('a[data-inline-content-type="link"]')) {
            event.preventDefault();
          }
        }}
        onChange={() => guard.changed()}
      >
        <NoteBlockMenuHighlight />
        <SideMenuController sideMenu={NoteSideMenu} />
        <FormattingToolbarController formattingToolbar={NoteFormattingToolbar} />
        <LinkToolbarController linkToolbar={renderLinkToolbar} />
        {isDesktop && <AIMenuController aiMenu={NoteAIMenu} />}
        <SuggestionMenuController
          triggerCharacter="/"
          getItems={async (query) =>
            filterSuggestionItems(
              groupNoteSlashItems(
                [
                  ...getDefaultReactSlashMenuItems(editor),
                  {
                    title: t("notes.editor.slash.calloutTitle"),
                    subtext: t("notes.editor.slash.calloutSubtext"),
                    aliases: [
                      "callout",
                      "highlight",
                      "gaoliang",
                      "gaoliangkuai",
                      "提示",
                      "强调",
                      "卡片",
                    ],
                    group: baseDictionary.slash_menu.quote.group,
                    icon: <Highlighter className="size-4" />,
                    onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "callout" }),
                  },
                  ...(isDesktop ? getAISlashMenuItems(editor) : []),
                  ...(onCreateSubpage
                    ? [
                        {
                          title: t("notes.editor.slash.subpageTitle"),
                          subtext: t("notes.editor.slash.subpageSubtext"),
                          aliases: ["page", "subpage", "zi", "ziyemian", "页面"],
                          group: t("notes.editor.slash.groupOther"),
                          icon: <FilePlus className="size-4" />,
                          onItemClick: () => {
                            void createSubpageRef.current?.().then((id) => {
                              if (!id) return;
                              // 链接单独占一行：光标所在的行是空的就用它，不是空的就在下面加一行。
                              insertOrUpdateBlockForSlashMenu(editor, {
                                type: "paragraph",
                                content: [{ type: "noteLink", props: { id } }],
                              });
                              // 先把带着新链接的正文交出去存，再打开新页面。
                              changeRef.current?.(editor.document);
                              openRef.current?.(id);
                            });
                          },
                        },
                      ]
                    : []),
                  {
                    title: t("notes.editor.slash.mindmapTitle"),
                    subtext: t("notes.editor.slash.mindmapSubtext"),
                    aliases: ["mindmap", "siweidaotu", "导图"],
                    group: t("notes.editor.slash.groupOther"),
                    icon: <Network className="size-4" />,
                    onItemClick: () =>
                      insertOrUpdateBlockForSlashMenu(editor, {
                        type: "mindmap",
                        props: { outline: t("notes.editor.mindmapDefaultOutline") },
                      }),
                  },
                ].map(compactNoteSlashItem),
              ),
              query,
            )
          }
        />
        {linkTargets && (
          <SuggestionMenuController
            triggerCharacter="@"
            getItems={async (query) =>
              matchNoteLinkTargets(
                (targetsRef.current ?? []).filter((target) => target.id !== selfId),
                query,
              ).map((target) => ({
                title: target.title,
                subtext: target.trail || undefined,
                icon: <PageIcon icon={target.icon} />,
                onItemClick: () =>
                  editor.insertInlineContent([{ type: "noteLink", props: { id: target.id } }, " "]),
              }))
            }
          />
        )}
      </BlockNoteView>
    </NoteLinksContext>
  );
}
