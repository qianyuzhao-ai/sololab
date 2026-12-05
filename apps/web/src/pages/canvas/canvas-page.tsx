import type {
  CanvasAppState,
  CanvasDocument,
  CanvasElement,
  CanvasFiles,
  CanvasSaveInput,
  CanvasSummary,
} from "@sololab/desktop/api";
import { Check, Pencil, PenTool, Plus, Trash2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { useShell } from "../app-shell.tsx";
import type { CanvasExternalSync } from "./excalidraw-board.tsx";

const ExcalidrawBoard = lazy(() => import("./excalidraw-board.tsx"));

const LAST_CANVAS_KEY = "sololab.canvas.lastId";
const SAVE_DELAY = 500;

export type SelectedCanvasInfo = { id: string; title: string };

function readLastCanvasId(): string | undefined {
  try {
    return localStorage.getItem(LAST_CANVAS_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function writeLastCanvasId(id: string | undefined): void {
  try {
    if (id) localStorage.setItem(LAST_CANVAS_KEY, id);
    else localStorage.removeItem(LAST_CANVAS_KEY);
  } catch {
    // 忽略本地存储写入失败
  }
}

function BoardLoadingFallback() {
  return (
    <div className="grid flex-1 place-items-center bg-background">
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
        正在加载画布…
      </p>
    </div>
  );
}

export function CanvasPage() {
  const { sidebarOpen } = useShell();

  return (
    <main className="flex min-h-0 min-w-0 flex-1">
      <CanvasWorkspace sidebarOpen={sidebarOpen} />
    </main>
  );
}

/**
 * 可复用的「画布列表 + Excalidraw 画板」工作区。
 * 独立画布页和 Coding 右边栏都用这一套，操作同一批本地 SQLite 画布数据。
 */
export function CanvasWorkspace({
  sidebarOpen,
  sidebarClassName = "w-60",
  visible = true,
  refreshKey,
  onSelectedChange,
}: {
  sidebarOpen: boolean;
  sidebarClassName?: string;
  visible?: boolean;
  refreshKey?: string | number | boolean;
  onSelectedChange?: (canvas: SelectedCanvasInfo | undefined) => void;
}) {
  if (!isDesktop) {
    return (
      <BrowserPreviewCanvas
        sidebarOpen={sidebarOpen}
        sidebarClassName={sidebarClassName}
        visible={visible}
        refreshKey={refreshKey}
      />
    );
  }
  return (
    <DesktopCanvasWorkspace
      sidebarOpen={sidebarOpen}
      sidebarClassName={sidebarClassName}
      visible={visible}
      refreshKey={refreshKey}
      onSelectedChange={onSelectedChange}
    />
  );
}

/** 浏览器本地预览模式：不连 Electron，仅在内存中保留当前画布。 */
function BrowserPreviewCanvas({
  sidebarOpen,
  sidebarClassName,
  visible,
  refreshKey,
}: {
  sidebarOpen: boolean;
  sidebarClassName: string;
  visible: boolean;
  refreshKey?: string | number | boolean;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {sidebarOpen && (
        <aside
          data-surface="sidebar"
          aria-label="画布列表"
          className={cn(
            "flex shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground",
            sidebarClassName,
          )}
        >
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <PenTool aria-hidden="true" className="size-4 text-muted-foreground" />
              <span>画布</span>
            </div>
          </div>
          <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-muted-foreground">
            浏览器预览模式（多画布保存与 MCP 同步在 Mac App 中可用）
          </div>
        </aside>
      )}
      <section className="relative isolate flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
        <Suspense fallback={<BoardLoadingFallback />}>
          <ExcalidrawBoard
            initialElements={[]}
            initialAppState={{}}
            initialFiles={{}}
            visible={visible}
            refreshKey={`${sidebarOpen}:${String(refreshKey ?? "")}`}
            onSceneChange={() => {}}
          />
        </Suspense>
      </section>
    </div>
  );
}

function DesktopCanvasWorkspace({
  sidebarOpen,
  sidebarClassName,
  visible,
  refreshKey,
  onSelectedChange,
}: {
  sidebarOpen: boolean;
  sidebarClassName: string;
  visible: boolean;
  refreshKey?: string | number | boolean;
  onSelectedChange?: (canvas: SelectedCanvasInfo | undefined) => void;
}) {
  const [list, setList] = useState<CanvasSummary[]>();
  const [selectedId, setSelectedId] = useState<string | undefined>(readLastCanvasId);
  const [activeDoc, setActiveDoc] = useState<CanvasDocument | null>(null);
  const [externalSync, setExternalSync] = useState<CanvasExternalSync>();
  const [editingId, setEditingId] = useState<string>();
  const [editingTitle, setEditingTitle] = useState("");

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const onSelectedChangeRef = useRef(onSelectedChange);
  onSelectedChangeRef.current = onSelectedChange;

  const pendingSaveRef = useRef<{ id: string; input: CanvasSaveInput } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedTitle =
    (selectedId ? list?.find((item) => item.id === selectedId)?.title : undefined) ??
    activeDoc?.title;

  useEffect(() => {
    onSelectedChangeRef.current?.(
      selectedId && selectedTitle !== undefined
        ? { id: selectedId, title: selectedTitle }
        : undefined,
    );
  }, [selectedId, selectedTitle]);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (!pending) return;
    try {
      await desktop().canvas.save(pending.id, pending.input);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存画布失败");
    }
  }, []);

  const refreshList = useCallback(async () => {
    const items = await desktop().canvas.list();
    setList(items);
    return items;
  }, []);

  const openCanvas = useCallback(
    async (id: string) => {
      await flushPendingSave();
      const doc = await desktop().canvas.read(id);
      if (!doc) return;
      selectedIdRef.current = doc.id;
      setSelectedId(doc.id);
      writeLastCanvasId(doc.id);
      setActiveDoc(doc);
      setExternalSync(undefined);
    },
    [flushPendingSave],
  );

  // 初始化：读取画布列表，没有则自动建一张默认画布。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let items = await refreshList();
        if (cancelled) return;
        if (items.length === 0) {
          const created = await desktop().canvas.create("未命名画布");
          if (cancelled) return;
          items = await refreshList();
          if (cancelled) return;
          selectedIdRef.current = created.id;
          setSelectedId(created.id);
          writeLastCanvasId(created.id);
          setActiveDoc(created);
          return;
        }
        const preferred =
          selectedIdRef.current && items.some((item) => item.id === selectedIdRef.current)
            ? selectedIdRef.current
            : items[0]?.id;
        if (preferred) {
          const doc = await desktop().canvas.read(preferred);
          if (cancelled) return;
          if (doc) {
            selectedIdRef.current = doc.id;
            setSelectedId(doc.id);
            writeLastCanvasId(doc.id);
            setActiveDoc(doc);
          }
        }
      } catch (error) {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "读取画布失败");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshList]);

  // 订阅画布事件：列表变动时刷新列表；MCP 修改当前画布时实时同步到 Excalidraw。
  useEffect(() => {
    const off = desktop().canvas.onEvent((event) => {
      if (event.kind === "listChanged") {
        void refreshList();
        return;
      }
      if (event.kind === "changed" && event.source === "mcp") {
        void refreshList();
        if (event.id === selectedIdRef.current) {
          // 丢弃尚未落盘的旧定时器，以 MCP 最新写入为准。
          if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
          }
          pendingSaveRef.current = null;
          void desktop()
            .canvas.read(event.id)
            .then((doc) => {
              if (!doc || doc.id !== selectedIdRef.current) return;
              setExternalSync((prev) => ({
                revision: (prev?.revision ?? 0) + 1,
                elements: doc.elements,
                appState: doc.appState,
                files: doc.files,
              }));
            });
        }
      }
    });
    return () => {
      off();
    };
  }, [refreshList]);

  // 切出画布页面、收起或切换右边栏标签前把未保存改动落盘，避免丢字也方便 Agent 立即通过 MCP 读到。
  useEffect(() => {
    if (!visible) void flushPendingSave();
  }, [visible, flushPendingSave]);

  useEffect(() => {
    return () => {
      void flushPendingSave();
    };
  }, [flushPendingSave]);

  const handleSceneChange = useCallback(
    (payload: { elements: CanvasElement[]; appState: CanvasAppState; files: CanvasFiles }) => {
      const id = selectedIdRef.current;
      if (!id) return;
      pendingSaveRef.current = { id, input: payload };
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void flushPendingSave();
      }, SAVE_DELAY);
    },
    [flushPendingSave],
  );

  const handleCreate = async () => {
    try {
      await flushPendingSave();
      const created = await desktop().canvas.create("未命名画布");
      await refreshList();
      selectedIdRef.current = created.id;
      setSelectedId(created.id);
      writeLastCanvasId(created.id);
      setActiveDoc(created);
      setExternalSync(undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "新建画布失败");
    }
  };

  const handleRenameCommit = async (id: string) => {
    const nextTitle = editingTitle.trim();
    setEditingId(undefined);
    if (!nextTitle) return;
    try {
      await desktop().canvas.rename(id, nextTitle);
      await refreshList();
      setActiveDoc((prev) => (prev && prev.id === id ? { ...prev, title: nextTitle } : prev));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "重命名失败");
    }
  };

  const handleRemove = async (id: string) => {
    try {
      if (pendingSaveRef.current?.id === id) {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        pendingSaveRef.current = null;
      }
      await desktop().canvas.remove(id);
      const items = await refreshList();
      if (selectedIdRef.current === id) {
        const next = items[0];
        if (next) {
          await openCanvas(next.id);
        } else {
          const created = await desktop().canvas.create("未命名画布");
          await refreshList();
          selectedIdRef.current = created.id;
          setSelectedId(created.id);
          writeLastCanvasId(created.id);
          setActiveDoc(created);
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除画布失败");
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {sidebarOpen && (
        <aside
          data-surface="sidebar"
          aria-label="画布列表"
          className={cn(
            "flex shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground",
            sidebarClassName,
          )}
        >
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <PenTool aria-hidden="true" className="size-4 text-muted-foreground" />
              <span>画布</span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="新建画布"
              title="新建画布"
              onClick={() => void handleCreate()}
            >
              <Plus />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {list === undefined ? (
              <p className="px-2 py-4 text-xs text-muted-foreground">正在加载…</p>
            ) : list.length === 0 ? (
              <p className="px-2 py-4 text-xs text-muted-foreground">暂无画布</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {list.map((item) => {
                  const active = item.id === selectedId;
                  const editing = editingId === item.id;
                  return (
                    <li key={item.id}>
                      {editing ? (
                        <form
                          className="flex items-center gap-1 rounded-md bg-sidebar-accent px-2 py-1"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void handleRenameCommit(item.id);
                          }}
                        >
                          <Input
                            autoFocus
                            value={editingTitle}
                            onChange={(event) => setEditingTitle(event.target.value)}
                            onBlur={() => void handleRenameCommit(item.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") setEditingId(undefined);
                            }}
                            className="h-6 px-1.5 text-xs"
                          />
                          <Button type="submit" variant="ghost" size="icon-xs" aria-label="确认">
                            <Check />
                          </Button>
                        </form>
                      ) : (
                        <div
                          className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-sm transition-colors ${
                            active
                              ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                              : "hover:bg-sidebar-accent/60"
                          }`}
                        >
                          <button
                            type="button"
                            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
                            onClick={() => void openCanvas(item.id)}
                          >
                            <span className="truncate">{item.title}</span>
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {item.elementCount}
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="重命名画布"
                              onClick={() => {
                                setEditingId(item.id);
                                setEditingTitle(item.title);
                              }}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="删除画布"
                              onClick={() => void handleRemove(item.id)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      )}
      <section className="relative isolate flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
        {activeDoc ? (
          <Suspense fallback={<BoardLoadingFallback />}>
            <ExcalidrawBoard
              key={activeDoc.id}
              initialElements={activeDoc.elements}
              initialAppState={activeDoc.appState}
              initialFiles={activeDoc.files}
              externalSync={externalSync}
              visible={visible}
              refreshKey={`${sidebarOpen}:${String(refreshKey ?? "")}`}
              onSceneChange={handleSceneChange}
            />
          </Suspense>
        ) : (
          <BoardLoadingFallback />
        )}
      </section>
    </div>
  );
}
