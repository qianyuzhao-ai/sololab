import {
  ASSET_PREFIX,
  type Note,
  type NoteBlock,
  type NoteSearchHit,
  type NoteTreeNode,
} from "@sololab/desktop/api";
import { NotebookText } from "lucide-react";
import { type Ref, useCallback, useEffect, useRef, useState } from "react";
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
import { desktop, isDesktop } from "../../lib/platform.ts";
import { isImeKey } from "../../lib/preferences.ts";
import { useShell } from "../app-shell.tsx";
import { NoteEditor, type NoteEditorHandle } from "./note-editor.tsx";
import { NotesSidebar } from "./notes-sidebar.tsx";

// 最后打开的那篇记在本机，切去 Coding 再回来、重开 App 都回到它。
const LAST_NOTE_KEY = "sololab.notes.lastNote";
/** 停笔多久以后保存（毫秒）。 */
const SAVE_DELAY = 600;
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

function readLastNote(): string | undefined {
  try {
    return localStorage.getItem(LAST_NOTE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function writeLastNote(path: string | undefined) {
  try {
    if (path) localStorage.setItem(LAST_NOTE_KEY, path);
    else localStorage.removeItem(LAST_NOTE_KEY);
  } catch {
    // 存不了就只在这次打开里记着。
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function NotesPage() {
  if (!isDesktop) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <NotebookText />
          </EmptyMedia>
          <EmptyTitle>笔记只在 Mac App 里可用</EmptyTitle>
          <EmptyDescription>笔记存在本机的文件夹里，浏览器里读不到。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return <NotesPageContent />;
}

function NotesPageContent() {
  const { sidebarOpen } = useShell();
  return (
    <main className="flex min-h-0 min-w-0 flex-1">
      <NotesWorkspace sidebarOpen={sidebarOpen} />
    </main>
  );
}

/**
 * 笔记的「树 + 编辑器」。笔记页用它，Coding 右侧的笔记面板也用它。
 *
 * 同一时间只能有一个在屏幕上：两个编辑器同时开着同一篇，各存各的会互相盖掉。
 * 笔记页在切去 Coding 时会卸载；Coding 那边的面板在切去笔记时自己不渲染它（见 coding-notes-panel.tsx）。
 */
export function NotesWorkspace({
  sidebarOpen,
  sidebarClassName,
  onSelectedChange,
}: {
  sidebarOpen: boolean;
  /** 左边那列的额外样式，比如在窄面板里把它调窄。 */
  sidebarClassName?: string;
  /** 开着的笔记变了（换一篇、改名、关掉）时告诉外面。 */
  onSelectedChange?: (path: string | undefined) => void;
}) {
  // undefined 是还在问主进程，null 是没选过笔记库。
  const [vault, setVault] = useState<string | null>();
  const [tree, setTree] = useState<NoteTreeNode[]>([]);
  const [selected, setSelected] = useState(readLastNote);
  // 每打开一篇加一。改标题只换路径不加，编辑器就不会因为改名重新加载。
  const [opened, setOpened] = useState(0);
  // 刚新建的那篇：打开时把光标放进标题，直接改名。
  const [fresh, setFresh] = useState<string>();
  const [error, setError] = useState<string>();
  // 开着的那篇的编辑器。agent 改了这篇，就让它照着改。
  const editor = useRef<NoteEditorHandle>(null);
  const selectedNow = useRef(selected);
  selectedNow.current = selected;
  const [query, setQuery] = useState("");
  // undefined 是没在搜，显示笔记树；有值（哪怕是空的）就显示搜索结果。
  const [results, setResults] = useState<NoteSearchHit[]>();
  useEffect(() => onSelectedChange?.(selected), [onSelectedChange, selected]);

  const remember = useCallback((path: string | undefined) => {
    setSelected(path);
    writeLastNote(path);
  }, []);
  const select = useCallback(
    (path: string | undefined) => {
      remember(path);
      setOpened((count) => count + 1);
    },
    [remember],
  );

  useEffect(() => {
    desktop()
      .notes.vault()
      .then(setVault, (reason) => setError(message(reason)));
  }, []);

  // 笔记库定了以后读树；之后结构有变化（增删、改名）主进程会通知，再读一次。
  useEffect(() => {
    if (!vault) return;
    const load = () =>
      desktop()
        .notes.tree()
        .then(setTree, (reason) => setError(message(reason)));
    void load();
    return desktop().notes.onEvent((event) => {
      if (event.kind === "tree") {
        void load();
        // 开着的那篇被改名或挪走了（比如 agent 干的）：跟过去，不然下次保存会找不到文件。
        if (event.moved && event.moved.from === selectedNow.current) remember(event.moved.to);
      } else if (event.ops && event.path === selectedNow.current) {
        // agent 改了开着的这篇。编辑器还没加载出来的话，重新打开一次，读到的就是改完的。
        if (editor.current) editor.current.applyOps(event.ops);
        else setOpened((count) => count + 1);
      }
    });
  }, [vault, remember]);

  // 搜索框里有字就搜。停手一小会儿再搜，免得每敲一个字都搜一次。
  useEffect(() => {
    if (!vault || !query.trim()) return setResults(undefined);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      desktop()
        .notes.search(query)
        .then(
          (hits) => !cancelled && setResults(hits),
          (reason) => !cancelled && setError(message(reason)),
        );
    }, SEARCH_DELAY);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [vault, query]);

  const pickVault = async () => {
    try {
      const picked = await desktop().notes.pickVault();
      if (!picked) return;
      setError(undefined);
      select(undefined);
      setVault(picked);
    } catch (reason) {
      setError(message(reason));
    }
  };

  if (vault === undefined) return null;

  if (vault === null) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <NotebookText />
          </EmptyMedia>
          <EmptyTitle>先选一个笔记库文件夹</EmptyTitle>
          <EmptyDescription>
            笔记会存在这个文件夹里，一篇一个文件。可以放在网盘里，方便备份。
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void pickVault()}>选择文件夹</Button>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </EmptyContent>
      </Empty>
    );
  }

  const create = async (folder?: string) => {
    try {
      const note = await desktop().notes.create({ folder });
      setError(undefined);
      setFresh(note.path);
      select(note.path);
    } catch (reason) {
      setError(message(reason));
    }
  };

  const remove = async (path: string) => {
    try {
      await desktop().notes.remove(path);
      if (path === selected) select(undefined);
    } catch (reason) {
      setError(message(reason));
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {sidebarOpen && (
        <NotesSidebar
          className={sidebarClassName}
          vaultName={vault.slice(vault.lastIndexOf("/") + 1)}
          tree={tree}
          selectedPath={selected}
          query={query}
          onQueryChange={setQuery}
          results={results}
          onSelect={select}
          onCreate={(folder) => void create(folder)}
          onRemove={(path) => void remove(path)}
          onChangeVault={() => void pickVault()}
          onRevealVault={() => void desktop().files.reveal(vault)}
        />
      )}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
        {error && (
          <Alert variant="destructive" className="m-4 w-auto">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {selected ? (
          <NotePane
            // 换一篇就整个重新挂载，上一篇没保存的内容在卸载时存掉。
            key={opened}
            path={selected}
            editorRef={editor}
            focusTitle={selected === fresh}
            onRenamed={(path) => {
              setFresh(undefined);
              remember(path);
            }}
            onMissing={() => select(undefined)}
            onError={setError}
          />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <NotebookText />
              </EmptyMedia>
              <EmptyTitle>选一篇笔记，或者新建一篇</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => void create()}>
                新笔记
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </section>
    </div>
  );
}

/**
 * 一篇笔记：上面是标题，下面是正文。
 *
 * - 正文停笔 0.6 秒自动保存；切走、关掉之前把没存的存掉。
 * - 标题就是文件名。改完按回车或者点到别处才生效，重名、不能用的名字会报错并改回去。
 */
function NotePane({
  path: currentPath,
  editorRef,
  focusTitle,
  onRenamed,
  onMissing,
  onError,
}: {
  /** 现在的路径。改名、移动以后会变，这个组件不重新挂载。 */
  path: string;
  editorRef: Ref<NoteEditorHandle>;
  focusTitle: boolean;
  onRenamed: (path: string) => void;
  onMissing: () => void;
  onError: (message: string | undefined) => void;
}) {
  const [note, setNote] = useState<Note>();
  const [title, setTitle] = useState("");
  // 保存、改名都要用最新的路径，放在 ref 里，定时器里拿到的也是新的。
  const path = useRef(currentPath);
  path.current = currentPath;
  const pending = useRef<NoteBlock[] | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const titleInput = useRef<HTMLInputElement>(null);

  // 附件（图片等）：文件存在笔记旁边，正文里只记 `asset:文件名`。
  // 显示的时候把文件读进来，做成一个页面里临时用的地址（blob:），读过的记着不重复读。
  const assetUrls = useRef(new Map<string, string>());
  const uploadFile = useCallback(async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = await desktop().notes.saveAsset(path.current, file.name || "附件", bytes);
    return ASSET_PREFIX + encodeURIComponent(name);
  }, []);
  const resolveFileUrl = useCallback(async (url: string) => {
    if (!url.startsWith(ASSET_PREFIX)) return url;
    const cached = assetUrls.current.get(url);
    if (cached) return cached;
    try {
      const name = decodeURIComponent(url.slice(ASSET_PREFIX.length));
      const bytes = await desktop().notes.readAsset(path.current, name);
      const type = ASSET_TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()];
      const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
      assetUrls.current.set(url, blobUrl);
      return blobUrl;
    } catch {
      // 文件不在了：原样返回，显示成一张坏图，正文里的记录不动。
      return url;
    }
  }, []);
  useEffect(() => {
    const urls = assetUrls.current;
    return () => {
      for (const blobUrl of urls.values()) URL.revokeObjectURL(blobUrl);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在挂载时读一次；换一篇笔记外面会换 key 重新挂载。
  useEffect(() => {
    let cancelled = false;
    desktop()
      .notes.read(currentPath)
      .then(
        (loaded) => {
          if (cancelled) return;
          setNote(loaded);
          setTitle(loaded.title);
        },
        (reason) => {
          if (cancelled) return;
          onError(message(reason));
          onMissing();
        },
      );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (note && focusTitle) titleInput.current?.select();
  }, [note, focusTitle]);

  // 路径变了（自己改的标题，或者 agent 改名、挪走了）：标题跟着变。
  const loadedPath = note?.path;
  useEffect(() => {
    if (loadedPath === undefined || loadedPath === currentPath) return;
    const nextTitle = currentPath.slice(currentPath.lastIndexOf("/") + 1);
    setNote((previous) => previous && { ...previous, path: currentPath, title: nextTitle });
    setTitle(nextTitle);
  }, [currentPath, loadedPath]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const blocks = pending.current;
    if (!blocks) return;
    pending.current = undefined;
    try {
      await desktop().notes.save(path.current, blocks);
    } catch (reason) {
      onError(`没保存上：${message(reason)}`);
    }
  }, [onError]);

  // 卸载（换一篇、切去 Coding）时把没存的存掉。
  useEffect(() => () => void flush(), [flush]);

  const commitTitle = async () => {
    if (!note) return;
    const wanted = title.trim();
    if (wanted === note.title) return setTitle(note.title);
    try {
      await flush();
      const next = await desktop().notes.rename(path.current, wanted);
      onError(undefined);
      onRenamed(next);
    } catch (reason) {
      setTitle(note.title);
      onError(message(reason));
    }
  };

  if (!note) return null;

  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-2 py-10">
      <input
        ref={titleInput}
        aria-label="标题"
        placeholder="未命名"
        className="w-full bg-transparent px-13.5 text-4xl font-bold outline-none placeholder:text-muted-foreground"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={() => void commitTitle()}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !isImeKey(event.nativeEvent)) event.currentTarget.blur();
        }}
      />
      <NoteEditor
        ref={editorRef}
        initialContent={note.blocks}
        uploadFile={uploadFile}
        resolveFileUrl={resolveFileUrl}
        onChange={(document) => {
          pending.current = document as NoteBlock[];
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void flush(), SAVE_DELAY);
        }}
      />
    </article>
  );
}
