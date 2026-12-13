import {
  ASSET_PREFIX,
  type NoteBlock,
  type NoteExportAsset,
  type Page,
  type PageSearchHit,
  type PageTreeNode,
} from "@sololab/desktop/api";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, NotebookText } from "lucide-react";
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "../../components/ui/alert.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { t as translate, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import {
  isImeKey,
  notesContentWidthClass,
  setPreferences,
  usePreferences,
} from "../../lib/preferences.ts";
import { cn } from "../../lib/utils.ts";
import { SidebarFooterBar, useShell, WindowTopBar } from "../app-shell.tsx";
import { NoteEditor, type NoteEditorHandle } from "./note-editor.tsx";
import { collectNoteLinkTargets } from "./note-link.tsx";
import type { NoteHeading } from "./note-outline.ts";
import { NotePaneLayout } from "./note-pane-layout.tsx";
import { runSerializedNoteSave, subscribeNoteSaved, waitForNoteSaves } from "./note-sync.ts";
import { countNoteText } from "./note-word-count.ts";
import { MoveDialog } from "./notes-dialogs.tsx";
import { NotesLibraryPage } from "./notes-library.tsx";
import { NotesSidebar } from "./notes-sidebar.tsx";
import { NotesTrashPage } from "./notes-trash.tsx";
import { PageIconPicker } from "./page-icon-picker.tsx";
import { findTrail, pageTitle, parentIdOf } from "./page-tree.ts";

// 最后打开的那一页记在本机，切去 Coding 再回来、重开 App 都回到它。
const LAST_PAGE_KEY = "sololab.notes.lastPage";
/** 停笔多久以后保存（毫秒）。 */
const SAVE_DELAY = 600;
// 笔记页左栏的宽度（像素），拖过以后记在本机。
const SIDEBAR_WIDTH_KEY = "sololab.notes.sidebarWidth";
const SIDEBAR_WIDTH = { min: 200, initial: 256, max: 480 };

function readSidebarWidth(): number {
  try {
    const width = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return width >= SIDEBAR_WIDTH.min && width <= SIDEBAR_WIDTH.max ? width : SIDEBAR_WIDTH.initial;
  } catch {
    return SIDEBAR_WIDTH.initial;
  }
}

/** 搜索框里停手多久以后去搜（毫秒）。 */
const SEARCH_DELAY = 150;

/** 附件按扩展名猜类型，浏览器靠它决定怎么显示。猜不出来的当成普通文件。 */
const ASSET_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  pdf: "application/pdf",
};

function readLastPage(): string | undefined {
  try {
    return localStorage.getItem(LAST_PAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeLastPage(id: string | undefined) {
  try {
    if (id) localStorage.setItem(LAST_PAGE_KEY, id);
    else localStorage.removeItem(LAST_PAGE_KEY);
  } catch {
    // 存不了就只在这次打开里记着。
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 开着的那一页对没保存的改动能做的两件事。 */
type Pending = {
  /** 马上存掉。要删这一页之前用：进了废纸篓的页面存不进去，恢复回来会少最后几个字。 */
  flush(): Promise<void>;
  /** 不要了。这一页已经不在了的时候用，不然会往一个没有的页面上存。 */
  discard(): void;
};

export function NotesPage() {
  const { t } = useT();
  if (!isDesktop) {
    return (
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <WindowTopBar
          leftExtra={
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              asChild
            >
              <Link to="/">
                <ArrowLeft className="size-3.5" />
                {t("shell.nav.back")}
              </Link>
            </Button>
          }
        />
        <section className="mx-1.5 mb-1.5 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <NotebookText />
              </EmptyMedia>
              <EmptyTitle>{t("notes.desktopOnly.title")}</EmptyTitle>
              <EmptyDescription>{t("notes.desktopOnly.description")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" asChild>
                <Link to="/">
                  <ArrowLeft className="size-3.5" />
                  {t("shell.nav.back")}
                </Link>
              </Button>
            </EmptyContent>
          </Empty>
        </section>
      </main>
    );
  }
  return <NotesPageContent />;
}

function NotesPageContent() {
  const { sidebarOpen } = useShell();
  const { t } = useT();
  const navigate = useNavigate();
  const [initialSidebarWidth] = useState(readSidebarWidth);
  const sidebarWidthRef = useRef(initialSidebarWidth);
  const topBarSidebarSlotRef = useRef<HTMLDivElement>(null);
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <WindowTopBar
        sidebarWidth={sidebarWidthRef.current}
        sidebarSlotRef={topBarSidebarSlotRef}
        leftExtra={
          !sidebarOpen ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              asChild
            >
              <Link to="/">
                <ArrowLeft className="size-3.5" />
                {t("shell.nav.back")}
              </Link>
            </Button>
          ) : null
        }
      />
      <NotesWorkspace
        sidebarOpen={sidebarOpen}
        resizable
        onSidebarWidthChange={(width) => {
          sidebarWidthRef.current = width;
          if (topBarSidebarSlotRef.current) {
            topBarSidebarSlotRef.current.style.width = `${width}px`;
          }
        }}
        onBack={() => void navigate({ to: "/" })}
        footer={<SidebarFooterBar />}
        framed
      />
    </main>
  );
}

/**
 * 笔记的「页面树 + 编辑器」。笔记页用它，Coding 右侧的笔记面板也用它。
 *
 * 多标签同时打开同一篇笔记时，通过 note-sync.ts 串行保存并在切回可见时从库里同步最新内容，
 * 避免不同实例各自保存互相覆盖。
 */
export function NotesWorkspace({
  sidebarOpen,
  sidebarPosition = "left",
  sidebarClassName,
  resizable = false,
  visible = true,
  initialPageId,
  onOpenInNewTab,
  onSelectedChange,
  onOpenExternalLink,
  topBar,
  onBack,
  footer,
  framed = false,
  headerActions,
  onSidebarWidthChange,
}: {
  sidebarOpen: boolean;
  /** 列表放左边还是右边，只在不拖宽的窄面板里生效。 */
  sidebarPosition?: "left" | "right";
  /** 左边那列能不能拖宽。笔记页能；Coding 的面板本身就窄，不让拖。 */
  resizable?: boolean;
  /** 左边那列的额外样式，比如在窄面板里把它调窄。 */
  sidebarClassName?: string;
  /** 当前标签是否正显示在屏幕上；隐藏时先落盘，切回来时按需重载最新内容。 */
  visible?: boolean;
  /** 指定初始打开的页面 id；传 null 表示初始不选中任何页，不传则恢复上次打开的页面。 */
  initialPageId?: string | null;
  /** 右键「在新标签页打开」时通知外层多开一个笔记标签。 */
  onOpenInNewTab?: (id: string) => void;
  /** 开着的页面变了（换一页、改标题、关掉）时告诉外面。 */
  onSelectedChange?: (
    page: { id: string; title: string; icon?: string | null } | undefined,
  ) => void;
  /** 在内置浏览器里打开笔记正文外链的回调（仅 Coding 右边栏等具备内置浏览器的容器传入）。 */
  onOpenExternalLink?: (url: string) => void;
  /** 独立笔记页顶部的窗口控制区。 */
  topBar?: ReactNode;
  /** 独立笔记页下钻视图的返回回调。 */
  onBack?: () => void;
  /** 独立笔记页侧栏底部的共享工具栏。 */
  footer?: ReactNode;
  /** 独立页面时将右侧正文包进圆角浮层卡片中。 */
  framed?: boolean;
  /** 嵌入右侧栏时，挂在笔记顶栏最右侧的面板按钮（如 @引用、列表开关）。 */
  headerActions?: ReactNode;
  /** 左栏拖拽调整宽度时回传当前像素宽度，用于对齐顶栏折叠按钮。 */
  onSidebarWidthChange?: (width: number) => void;
}) {
  const { t, locale } = useT();
  const [instanceId] = useState(() => crypto.randomUUID());
  // undefined 是还没读到。
  const [tree, setTree] = useState<PageTreeNode[]>();
  const [selected, setSelected] = useState<string | undefined>(() =>
    initialPageId === undefined ? readLastPage() : (initialPageId ?? undefined),
  );
  // 每打开一页加一，编辑器跟着重新挂载。
  const [opened, setOpened] = useState(0);
  // 刚新建的那一页：打开时把光标放进标题，直接起名字。
  const [fresh, setFresh] = useState<string>();
  const [error, setError] = useState<string>();
  // 开着的那一页的编辑器。agent 改了这一页，就让它照着改。
  const editor = useRef<NoteEditorHandle>(null);
  const selectedNow = useRef(selected);
  selectedNow.current = selected;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const needsReloadRef = useRef(false);
  const pending = useRef<Pending | null>(null);
  const [initialSidebarWidth] = useState(readSidebarWidth);
  // 正文的位置显示的是当前页面、库还是废纸篓。打开任何一页就回到页面。
  const [view, setView] = useState<"page" | "library" | "trash">("page");
  // 正在「移到…」的页面。
  const [moving, setMoving] = useState<string>();
  const [query, setQuery] = useState("");
  // undefined 是没在搜，显示页面树；有值（哪怕是空的）就显示搜索结果。
  const [results, setResults] = useState<PageSearchHit[]>();

  const trail = useMemo(
    () => (tree && selected ? findTrail(tree, selected) : undefined),
    [tree, selected],
  );
  const selectedTitle = trail?.at(-1)?.title;
  const selectedIcon = trail?.at(-1)?.icon;
  const onSelectedChangeRef = useRef(onSelectedChange);
  onSelectedChangeRef.current = onSelectedChange;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换界面语言时刷新无标题页签名称。
  useEffect(() => {
    if (!tree) return;
    onSelectedChangeRef.current?.(
      selected && selectedTitle !== undefined
        ? { id: selected, title: pageTitle(selectedTitle), icon: selectedIcon }
        : undefined,
    );
  }, [tree, selected, selectedTitle, selectedIcon, locale]);

  const clearSelected = useCallback(() => {
    pending.current?.discard();
    needsReloadRef.current = false;
    selectedNow.current = undefined;
    setSelected(undefined);
    writeLastPage(undefined);
  }, []);

  const select = useCallback((id: string | undefined) => {
    needsReloadRef.current = false;
    selectedNow.current = id;
    setSelected(id);
    writeLastPage(id);
    setView("page");
    setOpened((count) => count + 1);
  }, []);

  const loadTree = useCallback(
    () =>
      desktop()
        .pages.tree()
        .then(
          (next) => {
            setTree(next);
            // 开着的那一页不在了（进了废纸篓）：清空选中状态，没保存的改动不要了；仍在库或废纸篓里就不打断。
            const open = selectedNow.current;
            if (open && !findTrail(next, open)) clearSelected();
          },
          (reason) => setError(message(reason)),
        ),
    [clearSelected],
  );

  const openLibrary = useCallback(() => {
    const flushing = pending.current?.flush();
    setView("library");
    void Promise.resolve(flushing).finally(() => void loadTree());
  }, [loadTree]);

  // 切走隐藏时立刻把未保存的标题/正文落盘；切回来时若有外部或别的标签修改则重读最新内容。
  const prevVisibleRef = useRef(visible);
  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (wasVisible && !visible) {
      void pending.current?.flush();
      return;
    }
    if (!wasVisible && visible && needsReloadRef.current) {
      needsReloadRef.current = false;
      if (selectedNow.current) {
        setOpened((count) => count + 1);
      }
    }
  }, [visible]);

  // 读页面树；之后结构有变化（新建、改标题、挪动、删除）主进程会通知，再读一次。
  useEffect(() => {
    void loadTree();
    return desktop().pages.onEvent((event) => {
      if (event.kind === "tree") void loadTree();
      else if (event.id === selectedNow.current && event.ops) {
        // 隐藏的标签页不直接往旧编辑器 applyOps（免得触发保存反过来覆盖），只标脏等切回时重读。
        if (!visibleRef.current) {
          pending.current?.discard();
          needsReloadRef.current = true;
        } else if (editor.current) {
          editor.current.applyOps(event.ops);
        } else {
          setOpened((count) => count + 1);
        }
      }
    });
  }, [loadTree]);

  // 同一窗口里其他笔记标签保存了同篇笔记：隐藏的先标脏等切回重读，当前显示的立刻刷新。
  useEffect(
    () =>
      subscribeNoteSaved((event) => {
        if (event.sourceId === instanceId || event.pageId !== selectedNow.current) return;
        pending.current?.discard();
        if (!visibleRef.current) {
          needsReloadRef.current = true;
        } else {
          setOpened((count) => count + 1);
        }
      }),
    [instanceId],
  );

  // 搜索框里有字就搜。停手一小会儿再搜，免得每敲一个字都搜一次。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 页面标题或图标改变后，刷新已有搜索结果。
  useEffect(() => {
    if (!query.trim()) return setResults(undefined);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      desktop()
        .pages.search(query)
        .then(
          (hits) => !cancelled && setResults(hits),
          (reason) => !cancelled && setError(message(reason)),
        );
    }, SEARCH_DELAY);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, tree]);

  const loadTrash = useCallback(() => desktop().pages.trash(), []);

  if (!tree) return null;

  const create = async (parentId?: string) => {
    try {
      const page = await desktop().pages.create({ parentId });
      setError(undefined);
      setFresh(page.id);
      select(page.id);
    } catch (reason) {
      setError(message(reason));
    }
  };

  /** 正文里的「/子页面」用：只建，不打开。链接插好以后编辑器自己会打开它。 */
  const createChild = async (parentId: string) => {
    try {
      const page = await desktop().pages.create({ parentId });
      setError(undefined);
      setFresh(page.id);
      return page.id;
    } catch (reason) {
      setError(message(reason));
      return undefined;
    }
  };

  const remove = async (id: string) => {
    try {
      // 开着的那一页要跟着进废纸篓（删的是它，或者它的上级页面）：先把没保存的存掉。
      const open = selectedNow.current;
      if (open && findTrail(tree, open)?.some((page) => page.id === id)) {
        await pending.current?.flush();
      }
      await desktop().pages.remove(id);
      setError(undefined);
    } catch (reason) {
      setError(message(reason));
    }
  };

  const move = (id: string, parentId: string | null, index?: number) =>
    desktop()
      .pages.move(id, parentId, index)
      .then(
        () => setError(undefined),
        (reason) => setError(message(reason)),
      );

  const sidebar = (
    <NotesSidebar
      className={cn(resizable ? "w-full" : sidebarClassName, framed && "bg-transparent")}
      tree={tree}
      selectedId={view === "page" ? selected : undefined}
      query={query}
      onQueryChange={setQuery}
      results={results}
      onSelect={select}
      onOpenInNewTab={onOpenInNewTab}
      onCreate={(parentId) => void create(parentId)}
      onRemove={(id) => void remove(id)}
      onRequestMove={setMoving}
      onMove={(id, parentId, index) => void move(id, parentId, index)}
      libraryOpen={view === "library"}
      onOpenLibrary={openLibrary}
      trashOpen={view === "trash"}
      onOpenTrash={() => setView("trash")}
      topBar={topBar}
      onBack={onBack}
      footer={footer}
    />
  );

  const dialogs = (
    <MoveDialog
      pageId={moving}
      tree={tree}
      onOpenChange={(open) => !open && setMoving(undefined)}
      onMove={async (id, parentId) => {
        if (parentIdOf(tree, id) !== parentId) await desktop().pages.move(id, parentId);
      }}
    />
  );

  const content = (
    <section
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground",
        framed && "rounded-xl border border-border",
        framed && (sidebarOpen ? "mr-1.5 mb-1.5" : "mx-1.5 mb-1.5"),
      )}
    >
      {error && (
        <Alert variant="destructive" className="m-4 w-auto">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {view === "trash" ? (
        <NotesTrashPage
          load={loadTrash}
          // 页面树一变（在左栏里又删了一页）就重新查。
          revision={tree}
          onRestore={async (id) => {
            await desktop().pages.restore(id);
            // 放回来以后直接打开它，一眼能看到回到哪了。
            select(id);
          }}
          onPurge={(id) => desktop().pages.purge(id)}
          headerActions={headerActions}
        />
      ) : view === "library" ? (
        <NotesLibraryPage
          tree={tree}
          onSelect={select}
          onOpenInNewTab={onOpenInNewTab}
          onCreate={(parentId) => void create(parentId)}
          onRequestMove={setMoving}
          onRemove={(id) => void remove(id)}
          headerActions={headerActions}
        />
      ) : selected && trail ? (
        <NotePane
          // 换一页就整个重新挂载，上一页没保存的内容在卸载时存掉。
          key={opened}
          id={selected}
          instanceId={instanceId}
          trail={trail}
          tree={tree}
          onSelect={select}
          onCreateChild={createChild}
          editorRef={editor}
          pendingRef={pending}
          focusTitle={selected === fresh}
          onTitleCommitted={() => setFresh(undefined)}
          onMissing={() => select(undefined)}
          onError={setError}
          onOpenExternalLink={onOpenExternalLink}
          headerActions={headerActions}
        />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {headerActions && (
            <header className="flex h-11 shrink-0 items-center justify-end gap-1 border-b border-border/60 px-4">
              {headerActions}
            </header>
          )}
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <NotebookText />
              </EmptyMedia>
              <EmptyTitle>{t("notes.empty.title")}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => void create()}>
                {t("notes.newPage")}
              </Button>
            </EmptyContent>
          </Empty>
        </div>
      )}
    </section>
  );

  if (!resizable) {
    return (
      <div
        className={cn(
          "flex min-h-0 min-w-0 flex-1",
          sidebarPosition === "right" && "flex-row-reverse",
        )}
      >
        {sidebarOpen && sidebar}
        {content}
        {dialogs}
      </div>
    );
  }

  return (
    <>
      <ResizablePanelGroup orientation="horizontal" className="min-w-0 flex-1">
        {sidebarOpen && (
          <>
            <ResizablePanel
              id="notes-sidebar"
              defaultSize={`${initialSidebarWidth}px`}
              minSize={`${SIDEBAR_WIDTH.min}px`}
              maxSize={`${SIDEBAR_WIDTH.max}px`}
              // 窗口变宽变窄时左栏保持原来的像素宽度，多出来的都给正文。
              groupResizeBehavior="preserve-pixel-size"
              onResize={({ inPixels }) => {
                const width = Math.round(inPixels);
                if (width < SIDEBAR_WIDTH.min || width > SIDEBAR_WIDTH.max) return;
                onSidebarWidthChange?.(width);
                try {
                  localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
                } catch {
                  // 存储不可用时仍然可以拖动。
                }
              }}
            >
              {sidebar}
            </ResizablePanel>
            <ResizableHandle
              aria-label={t("notes.resizeSidebarAria")}
              className="w-1.5 cursor-col-resize bg-transparent"
            />
          </>
        )}
        <ResizablePanel id="notes-main" minSize="320px" className="flex min-w-0">
          {content}
        </ResizablePanel>
      </ResizablePanelGroup>
      {dialogs}
    </>
  );
}

/**
 * 一页笔记：上面是标题，下面是正文。
 *
 * - 正文停笔 0.6 秒自动保存；切走、关掉之前把没存的存掉。
 * - 标题改完按回车或者点到别处就存。什么字都行，留空也行（显示成「未命名」）。
 */
function NotePane({
  id,
  instanceId,
  trail,
  tree,
  onSelect,
  onCreateChild,
  editorRef,
  pendingRef,
  focusTitle,
  onTitleCommitted,
  onMissing,
  onError,
  onOpenExternalLink,
  headerActions,
}: {
  id: string;
  instanceId: string;
  /** 从最外层到这一页。标题改了、被挪走了会变，这个组件不重新挂载。 */
  trail: PageTreeNode[];
  tree: PageTreeNode[];
  onSelect: (id: string) => void;
  /** 在某一页下面新建一个子页面，返回它的 id。 */
  onCreateChild: (parentId: string) => Promise<string | undefined>;
  editorRef: Ref<NoteEditorHandle>;
  /** 这个组件把「存掉／丢掉还没保存的改动」放进去，外面在要删这一页、这一页没了的时候调。 */
  pendingRef: RefObject<Pending | null>;
  focusTitle: boolean;
  onTitleCommitted: () => void;
  onMissing: () => void;
  onError: (message: string | undefined) => void;
  onOpenExternalLink?: (url: string) => void;
  headerActions?: ReactNode;
}) {
  const { t, locale } = useT();
  const { notesContentWidth } = usePreferences();
  const [page, setPage] = useState<Page>();
  const [title, setTitle] = useState("");
  const [headings, setHeadings] = useState<NoteHeading[]>([]);
  const [bodyWordCount, setBodyWordCount] = useState(0);
  const localEditor = useRef<NoteEditorHandle>(null);
  const latestBlocks = useRef<NoteBlock[] | undefined>(undefined);
  const unsaved = useRef<NoteBlock[] | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const titleInput = useRef<HTMLInputElement>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const titleRef = useRef(title);
  titleRef.current = title;
  const titleDirtyRef = useRef(false);
  const onTitleCommittedRef = useRef(onTitleCommitted);
  onTitleCommittedRef.current = onTitleCommitted;
  // 页面树变了（新建、改标题、挪动、删除）这里跟着变，正文里的链接就显示成最新的标题。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换界面语言时刷新无标题笔记的链接文案。
  const linkTargets = useMemo(() => collectNoteLinkTargets(tree), [tree, locale]);
  const loadBacklinks = useCallback(() => desktop().pages.backlinks(id), [id]);

  // 附件（图片等）：文件存在这一页名下，正文里只记 `asset:文件名`。
  // 显示的时候把文件读进来，做成一个页面里临时用的地址（blob:），读过的记着不重复读。
  const assetUrls = useRef(new Map<string, string>());
  const uploadFile = useCallback(
    async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const name = await desktop().pages.saveAsset(
        id,
        file.name || translate("notes.defaultAttachmentName"),
        bytes,
      );
      return ASSET_PREFIX + encodeURIComponent(name);
    },
    [id],
  );
  const resolveFileUrl = useCallback(
    async (url: string) => {
      if (!url.startsWith(ASSET_PREFIX)) return url;
      const cached = assetUrls.current.get(url);
      if (cached) return cached;
      try {
        const name = decodeURIComponent(url.slice(ASSET_PREFIX.length));
        const bytes = await desktop().pages.readAsset(id, name);
        const type = ASSET_TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()];
        const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
        assetUrls.current.set(url, blobUrl);
        return blobUrl;
      } catch {
        // 文件不在了：原样返回，显示成一张坏图，正文里的记录不动。
        return url;
      }
    },
    [id],
  );
  useEffect(() => {
    const urls = assetUrls.current;
    return () => {
      for (const blobUrl of urls.values()) URL.revokeObjectURL(blobUrl);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在挂载时读一次；换一页外面会换 key 重新挂载。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await waitForNoteSaves(id);
        const loaded = await desktop().pages.read(id);
        if (cancelled) return;
        latestBlocks.current = loaded.blocks;
        setPage(loaded);
        setTitle(loaded.title);
        titleDirtyRef.current = false;
      } catch (reason) {
        if (cancelled) return;
        onError(message(reason));
        onMissing();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (page && focusTitle) titleInput.current?.focus();
  }, [page, focusTitle]);

  // 标题在别处被改了（agent 改的）：跟着变。自己正在打字的时候不动。
  const savedTitle = trail.at(-1)?.title;
  const savedTitleRef = useRef(savedTitle);
  savedTitleRef.current = savedTitle;
  useEffect(() => {
    if (savedTitle === undefined || document.activeElement === titleInput.current) return;
    setTitle(savedTitle);
    titleDirtyRef.current = false;
  }, [savedTitle]);

  const commitTitle = useCallback(async () => {
    onTitleCommittedRef.current();
    titleDirtyRef.current = false;
    const loaded = pageRef.current;
    const currentSaved = savedTitleRef.current;
    if (!loaded || titleRef.current === currentSaved) return;
    try {
      await desktop().pages.rename(id, titleRef.current.trim());
      onError(undefined);
    } catch (reason) {
      setTitle(currentSaved ?? loaded.title);
      onError(message(reason));
    }
  }, [id, onError]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const blocks = unsaved.current;
    unsaved.current = undefined;
    const shouldCommitTitle = Boolean(
      titleDirtyRef.current && pageRef.current && titleRef.current !== savedTitleRef.current,
    );
    titleDirtyRef.current = false;
    if (!blocks && !shouldCommitTitle) return;
    try {
      await runSerializedNoteSave(id, instanceId, async () => {
        if (shouldCommitTitle) {
          await commitTitle();
        }
        if (blocks) {
          await desktop().pages.save(id, blocks);
        }
      });
    } catch (reason) {
      onError(translate("notes.error.saveFailed", { message: message(reason) }));
    }
  }, [commitTitle, id, instanceId, onError]);

  // 卸载（换一页、切去 Coding）时把没存的存掉。
  useEffect(() => () => void flush(), [flush]);

  useEffect(() => {
    const handle: Pending = {
      flush,
      discard() {
        window.clearTimeout(timer.current);
        unsaved.current = undefined;
        titleDirtyRef.current = false;
      },
    };
    pendingRef.current = handle;
    return () => {
      if (pendingRef.current === handle) pendingRef.current = null;
    };
  }, [pendingRef, flush]);

  if (!page) return null;

  return (
    <NotePaneLayout
      trail={trail}
      onSelect={onSelect}
      headings={headings}
      onNavigate={(heading) => localEditor.current?.scrollToHeading(heading)}
      loadBacklinks={loadBacklinks}
      wordCount={bodyWordCount + countNoteText(title)}
      contentWidth={notesContentWidth}
      headerActions={headerActions}
      onContentWidthChange={(width) => {
        try {
          setPreferences({ notesContentWidth: width });
        } catch {
          toast.error(t("common.error.savePreferences"));
        }
      }}
      onExport={async (format) => {
        const editor = localEditor.current;
        if (!editor) throw new Error(t("notes.error.notLoaded"));
        const exportedTitle = pageTitle(title.trim());
        const assets: NoteExportAsset[] = [];
        const content = await editor.export(format, exportedTitle, async (url) => {
          const local = url.startsWith(ASSET_PREFIX);
          const name = local ? decodeURIComponent(url.slice(ASSET_PREFIX.length)) : url;
          const resource = local
            ? {
                bytes: await desktop().pages.readAsset(id, name),
                type:
                  ASSET_TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ??
                  "application/octet-stream",
              }
            : await desktop().pages.readExportImage(url);
          if (format === "md" && local) {
            const marker = `https://sololab-export.invalid/${crypto.randomUUID()}`;
            assets.push({ marker, name, bytes: new Uint8Array(resource.bytes) });
            return marker;
          }
          return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error(t("notes.error.readAsset", { name })));
            reader.readAsDataURL(
              new Blob([new Uint8Array(resource.bytes)], { type: resource.type }),
            );
          });
        });
        const path = await desktop().pages.exportFile(exportedTitle, format, content, assets);
        if (path) toast.success(t("notes.exported"), { description: path });
      }}
    >
      <article
        className={`mx-auto flex w-full min-w-0 ${notesContentWidthClass(notesContentWidth)} flex-1 flex-col pb-16 transition-[max-width] duration-200 ease-out motion-reduce:transition-none`}
      >
        <header className="group/note-title flex flex-col gap-2.5 pt-14 pb-7 @max-[560px]:pt-8 @max-[560px]:pb-5">
          <div className="px-15.5 @max-[560px]:pr-7 @max-[560px]:pl-14">
            <PageIconPicker
              hideAddUntilHover
              icon={trail.at(-1)?.icon}
              onChange={async (icon) => {
                await desktop().pages.setIcon(id, icon);
              }}
            />
          </div>
          <input
            ref={titleInput}
            aria-label={t("notes.titleAria")}
            placeholder={t("common.untitled")}
            className="w-full bg-transparent px-15.5 text-[2rem] leading-[1.25] font-bold tracking-[-0.02em] outline-none placeholder:text-muted-foreground/50 @max-[560px]:pr-7 @max-[560px]:pl-14 @max-[560px]:text-[1.75rem]"
            value={title}
            onChange={(event) => {
              titleDirtyRef.current = true;
              setTitle(event.target.value);
            }}
            onBlur={() => void commitTitle()}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !isImeKey(event.nativeEvent)) event.currentTarget.blur();
            }}
          />
        </header>
        <NoteEditor
          key={locale}
          ref={(handle) => {
            localEditor.current = handle;
            if (typeof editorRef === "function") editorRef(handle);
            else if (editorRef) editorRef.current = handle;
          }}
          onHeadingsChange={setHeadings}
          onWordCountChange={setBodyWordCount}
          linkTargets={linkTargets}
          selfId={id}
          onOpenNote={onSelect}
          onCreateSubpage={() => onCreateChild(id)}
          onOpenExternalLink={onOpenExternalLink}
          initialContent={latestBlocks.current ?? page.blocks}
          uploadFile={uploadFile}
          resolveFileUrl={resolveFileUrl}
          onChange={(document) => {
            const nextBlocks = document as NoteBlock[];
            latestBlocks.current = nextBlocks;
            unsaved.current = nextBlocks;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => void flush(), SAVE_DELAY);
          }}
        />
      </article>
    </NotePaneLayout>
  );
}
