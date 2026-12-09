import type {
  CanvasAppState,
  CanvasDocument,
  CanvasElement,
  CanvasFiles,
  CanvasSaveInput,
  CanvasSummary,
} from "@sololab/desktop/api";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, PanelLeft, Pencil, PenTool, Plus, Trash2 } from "lucide-react";
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Kbd, KbdGroup } from "../../components/ui/kbd.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";
import { t as translate, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { SidebarFooterBar, SidebarTopBar, useShell } from "../app-shell.tsx";
import {
  runSerializedCanvasSave,
  subscribeCanvasSaved,
  waitForCanvasSaves,
} from "./canvas-sync.ts";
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

export function writeLastCanvasId(id: string | undefined): void {
  try {
    if (id) localStorage.setItem(LAST_CANVAS_KEY, id);
    else localStorage.removeItem(LAST_CANVAS_KEY);
  } catch {
    // 忽略本地存储写入失败
  }
}

/**
 * 独立画布页收起侧栏后的左上悬浮胶囊：
 * 让画布本身通顶铺满窗口（不占 44px 实心横栏），桌面端在红绿灯区域保留透明可拖动区，
 * 右侧紧跟「展开侧栏 + 返回」浮岛胶囊，材质与 Excalidraw 浮岛保持一致。
 */
function FloatingCollapsedCanvasChrome() {
  const { setSidebarOpen } = useShell();
  const { t } = useT();

  return (
    <div className="pointer-events-none absolute top-0 left-0 z-20 flex h-11 items-center pl-2.5 select-none">
      {isDesktop && <div data-drag-region className="pointer-events-auto h-full w-17 shrink-0" />}
      <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-border bg-popover/95 p-0.5 shadow-elevation-default backdrop-blur-sm [&_svg]:stroke-[1.6]">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("shell.expandSidebar")}
              className="size-7 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => setSidebarOpen(true)}
            >
              <PanelLeft />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start">
            {t("shell.expandSidebar")}
            <KbdGroup>
              <Kbd>⌘</Kbd>
              <Kbd>[</Kbd>
            </KbdGroup>
          </TooltipContent>
        </Tooltip>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          asChild
        >
          <Link to="/">
            <ArrowLeft className="size-3.5" />
            {t("shell.nav.back")}
          </Link>
        </Button>
      </div>
    </div>
  );
}

function BoardLoadingFallback() {
  const { t } = useT();
  return (
    <div className="grid flex-1 place-items-center bg-background">
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
        {t("canvas.loading")}
      </p>
    </div>
  );
}

export function CanvasPage() {
  const { sidebarOpen } = useShell();
  const navigate = useNavigate();

  return (
    <main className="flex min-h-0 min-w-0 flex-1 bg-sidebar">
      <CanvasWorkspace
        sidebarOpen={sidebarOpen}
        sidebarClassName="w-65"
        topBar={<SidebarTopBar />}
        onBack={() => void navigate({ to: "/" })}
        footer={<SidebarFooterBar />}
        framed
      />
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
  compact = false,
  viewModeEnabled = false,
  refreshKey,
  initialCanvasId,
  avoidCanvasIds,
  onSelectedChange,
  topBar,
  onBack,
  footer,
  framed = false,
}: {
  sidebarOpen: boolean;
  sidebarClassName?: string;
  visible?: boolean;
  /** 窄面板（如 Coding 右边栏）下收紧 Excalidraw 工具栏与留白。 */
  compact?: boolean;
  /** 只读预览模式，看图时防止误触画乱。 */
  viewModeEnabled?: boolean;
  refreshKey?: string | number | boolean;
  initialCanvasId?: string;
  avoidCanvasIds?: readonly string[];
  onSelectedChange?: (canvas: SelectedCanvasInfo | undefined) => void;
  /** 独立画布页顶部的窗口控制区。 */
  topBar?: ReactNode;
  /** 独立画布页下钻视图的返回回调。 */
  onBack?: () => void;
  /** 独立画布页侧栏底部的共享工具栏。 */
  footer?: ReactNode;
  /** 独立页面时将右侧画布包进圆角浮层卡片中。 */
  framed?: boolean;
}) {
  if (!isDesktop) {
    return (
      <BrowserPreviewCanvas
        sidebarOpen={sidebarOpen}
        sidebarClassName={sidebarClassName}
        visible={visible}
        compact={compact}
        viewModeEnabled={viewModeEnabled}
        refreshKey={refreshKey}
        topBar={topBar}
        onBack={onBack}
        footer={footer}
        framed={framed}
      />
    );
  }
  return (
    <DesktopCanvasWorkspace
      sidebarOpen={sidebarOpen}
      sidebarClassName={sidebarClassName}
      visible={visible}
      compact={compact}
      viewModeEnabled={viewModeEnabled}
      refreshKey={refreshKey}
      initialCanvasId={initialCanvasId}
      avoidCanvasIds={avoidCanvasIds}
      onSelectedChange={onSelectedChange}
      topBar={topBar}
      onBack={onBack}
      footer={footer}
      framed={framed}
    />
  );
}

/** 浏览器本地预览模式：不连 Electron，仅在内存中保留当前画布。 */
function BrowserPreviewCanvas({
  sidebarOpen,
  sidebarClassName,
  visible,
  compact,
  viewModeEnabled,
  refreshKey,
  topBar,
  onBack,
  footer,
  framed,
}: {
  sidebarOpen: boolean;
  sidebarClassName: string;
  visible: boolean;
  compact: boolean;
  viewModeEnabled: boolean;
  refreshKey?: string | number | boolean;
  topBar?: ReactNode;
  onBack?: () => void;
  footer?: ReactNode;
  framed: boolean;
}) {
  const { t } = useT();
  const floatingChrome = framed && !sidebarOpen;
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {sidebarOpen && (
        <aside
          data-surface="sidebar"
          aria-label={t("canvas.sidebarAria")}
          className={cn(
            "flex shrink-0 flex-col bg-sidebar text-sidebar-foreground",
            !framed && "border-r border-border",
            sidebarClassName,
          )}
        >
          {topBar}
          {onBack ? (
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-sidebar-border px-2.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                onClick={onBack}
              >
                <ArrowLeft className="size-3.5" />
                {t("shell.nav.back")}
              </Button>
              <span className="flex items-center gap-1.5 pr-1.5 text-xs font-medium text-text-tertiary">
                <PenTool aria-hidden="true" className="size-3.5" />
                {t("canvas.title")}
              </span>
            </div>
          ) : (
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <PenTool aria-hidden="true" className="size-4 text-muted-foreground" />
                <span>{t("canvas.title")}</span>
              </div>
            </div>
          )}
          <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-muted-foreground">
            {t("canvas.browserPreviewHint")}
          </div>
          {footer}
        </aside>
      )}
      <section
        className={cn(
          "relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground",
          framed && sidebarOpen && "my-1.5 mr-1.5 rounded-xl border border-border",
        )}
      >
        {floatingChrome && <FloatingCollapsedCanvasChrome />}
        <div className="relative flex min-h-0 flex-1">
          <Suspense fallback={<BoardLoadingFallback />}>
            <ExcalidrawBoard
              title={t("canvas.title")}
              initialElements={[]}
              initialAppState={{}}
              initialFiles={{}}
              visible={visible}
              compact={compact}
              floatingChrome={floatingChrome}
              viewModeEnabled={viewModeEnabled}
              refreshKey={`${sidebarOpen}:${compact}:${String(refreshKey ?? "")}`}
              onSceneChange={() => {}}
            />
          </Suspense>
        </div>
      </section>
    </div>
  );
}

function DesktopCanvasWorkspace({
  sidebarOpen,
  sidebarClassName,
  visible,
  compact,
  viewModeEnabled,
  refreshKey,
  initialCanvasId,
  avoidCanvasIds,
  onSelectedChange,
  topBar,
  onBack,
  footer,
  framed,
}: {
  sidebarOpen: boolean;
  sidebarClassName: string;
  visible: boolean;
  compact: boolean;
  viewModeEnabled: boolean;
  refreshKey?: string | number | boolean;
  initialCanvasId?: string;
  avoidCanvasIds?: readonly string[];
  onSelectedChange?: (canvas: SelectedCanvasInfo | undefined) => void;
  topBar?: ReactNode;
  onBack?: () => void;
  footer?: ReactNode;
  framed: boolean;
}) {
  const { t } = useT();
  const floatingChrome = framed && !sidebarOpen;
  const [instanceId] = useState(() => crypto.randomUUID());
  const [list, setList] = useState<CanvasSummary[]>();
  const [selectedId, setSelectedId] = useState<string | undefined>(
    () => initialCanvasId ?? readLastCanvasId(),
  );
  const [activeDoc, setActiveDoc] = useState<CanvasDocument | null>(null);
  const [externalSync, setExternalSync] = useState<CanvasExternalSync>();
  const [editingId, setEditingId] = useState<string>();
  const [editingTitle, setEditingTitle] = useState("");
  const [deletingCanvas, setDeletingCanvas] = useState<CanvasSummary>();

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const needsReloadRef = useRef(false);
  const needsFitOnReloadRef = useRef(false);
  const removingIdRef = useRef<string | undefined>(undefined);
  const initialCanvasIdRef = useRef(initialCanvasId);
  const avoidCanvasIdsRef = useRef(avoidCanvasIds);
  const onSelectedChangeRef = useRef(onSelectedChange);
  onSelectedChangeRef.current = onSelectedChange;

  const pendingSaveRef = useRef<{ id: string; input: CanvasSaveInput } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedTitle =
    (selectedId ? list?.find((item) => item.id === selectedId)?.title : undefined) ??
    activeDoc?.title;

  useEffect(() => {
    if (selectedId && selectedTitle === undefined) return;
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
      await runSerializedCanvasSave(pending.id, instanceId, () =>
        desktop().canvas.save(pending.id, pending.input),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : translate("canvas.error.save"));
    }
  }, [instanceId]);

  const refreshList = useCallback(async () => {
    const items = await desktop().canvas.list();
    setList(items);
    return items;
  }, []);

  const syncCurrentCanvasFromStore = useCallback(async (id: string, fitToContent: boolean) => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    await waitForCanvasSaves(id);
    const doc = await desktop().canvas.read(id);
    if (!doc || doc.id !== selectedIdRef.current) return;
    setActiveDoc((prev) =>
      prev && prev.id === doc.id ? { ...prev, title: doc.title, updatedAt: doc.updatedAt } : doc,
    );
    setExternalSync((prev) => ({
      revision: (prev?.revision ?? 0) + 1,
      elements: doc.elements,
      appState: doc.appState,
      files: doc.files,
      fitToContent,
    }));
  }, []);

  const openCanvas = useCallback(
    async (id: string) => {
      needsReloadRef.current = false;
      needsFitOnReloadRef.current = false;
      await flushPendingSave();
      await waitForCanvasSaves(id);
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

  // 初始化：读取画布列表，没有则自动建一张默认画布；多开画布标签时优先避开其他标签已打开的画布。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let items = await refreshList();
        if (cancelled) return;
        if (items.length === 0) {
          const created = await desktop().canvas.create(translate("canvas.untitled"));
          if (cancelled) return;
          items = await refreshList();
          if (cancelled) return;
          selectedIdRef.current = created.id;
          setSelectedId(created.id);
          writeLastCanvasId(created.id);
          setActiveDoc(created);
          return;
        }
        const initialTarget =
          initialCanvasIdRef.current && items.some((item) => item.id === initialCanvasIdRef.current)
            ? initialCanvasIdRef.current
            : undefined;
        let preferred =
          initialTarget ??
          (selectedIdRef.current && items.some((item) => item.id === selectedIdRef.current)
            ? selectedIdRef.current
            : items[0]?.id);
        const avoidIds = avoidCanvasIdsRef.current;
        if (!initialTarget && preferred && avoidIds?.includes(preferred)) {
          const alternative = items.find((item) => !avoidIds.includes(item.id));
          if (alternative) preferred = alternative.id;
        }
        if (preferred) {
          await waitForCanvasSaves(preferred);
          if (cancelled) return;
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
          toast.error(error instanceof Error ? error.message : translate("canvas.error.load"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshList]);

  // 订阅画布事件：列表变动时刷新并处理当前画布被删；MCP 修改当前画布时按显隐状态实时同步或延后重载。
  useEffect(() => {
    const off = desktop().canvas.onEvent((event) => {
      if (event.kind === "listChanged") {
        void refreshList().then((items) => {
          const currentId = selectedIdRef.current;
          if (!currentId || currentId === removingIdRef.current) return;
          if (items.some((item) => item.id === currentId)) return;
          if (pendingSaveRef.current?.id === currentId) {
            if (saveTimerRef.current) {
              clearTimeout(saveTimerRef.current);
              saveTimerRef.current = null;
            }
            pendingSaveRef.current = null;
          }
          needsReloadRef.current = false;
          needsFitOnReloadRef.current = false;
          const fallback = items[0];
          if (fallback) {
            void openCanvas(fallback.id);
          } else {
            selectedIdRef.current = undefined;
            setSelectedId(undefined);
            writeLastCanvasId(undefined);
            setActiveDoc(null);
            setExternalSync(undefined);
          }
        });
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
          if (!visibleRef.current) {
            needsReloadRef.current = true;
            needsFitOnReloadRef.current = true;
            return;
          }
          void syncCurrentCanvasFromStore(event.id, true);
        }
      }
    });
    return () => {
      off();
    };
  }, [openCanvas, refreshList, syncCurrentCanvasFromStore]);

  // 同窗口其他画布标签保存后：刷新列表，若打开了同一张画布则在隐藏时标脏、显示时直接同步（不重置缩放视角）。
  useEffect(
    () =>
      subscribeCanvasSaved((event) => {
        void refreshList();
        if (event.sourceId === instanceId || event.canvasId !== selectedIdRef.current) return;
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        pendingSaveRef.current = null;
        if (!visibleRef.current) {
          needsReloadRef.current = true;
          return;
        }
        void syncCurrentCanvasFromStore(event.canvasId, false);
      }),
    [instanceId, refreshList, syncCurrentCanvasFromStore],
  );

  // 切出画布页面、收起或切换右边栏标签前把未保存改动落盘；切回来时若有外部或其他标签改过则重载。
  const prevVisibleRef = useRef(visible);
  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (wasVisible && !visible) {
      void flushPendingSave();
      return;
    }
    if (!wasVisible && visible && needsReloadRef.current) {
      const fitToContent = needsFitOnReloadRef.current;
      needsReloadRef.current = false;
      needsFitOnReloadRef.current = false;
      const currentId = selectedIdRef.current;
      if (currentId) {
        void syncCurrentCanvasFromStore(currentId, fitToContent);
      }
    }
  }, [visible, flushPendingSave, syncCurrentCanvasFromStore]);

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
      const created = await desktop().canvas.create(translate("canvas.untitled"));
      await refreshList();
      selectedIdRef.current = created.id;
      setSelectedId(created.id);
      writeLastCanvasId(created.id);
      setActiveDoc(created);
      setExternalSync(undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : translate("canvas.error.create"));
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
      toast.error(error instanceof Error ? error.message : translate("canvas.error.rename"));
    }
  };

  const handleRemove = async (id: string) => {
    removingIdRef.current = id;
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
          const created = await desktop().canvas.create(translate("canvas.untitled"));
          await refreshList();
          selectedIdRef.current = created.id;
          setSelectedId(created.id);
          writeLastCanvasId(created.id);
          setActiveDoc(created);
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : translate("canvas.error.delete"));
    } finally {
      if (removingIdRef.current === id) {
        removingIdRef.current = undefined;
      }
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {sidebarOpen && (
        <aside
          data-surface="sidebar"
          aria-label={t("canvas.sidebarAria")}
          className={cn(
            "flex shrink-0 flex-col bg-sidebar text-sidebar-foreground",
            !framed && "border-r border-border",
            sidebarClassName,
          )}
        >
          {topBar}
          {onBack ? (
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-sidebar-border px-2.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                onClick={onBack}
              >
                <ArrowLeft className="size-3.5" />
                {t("shell.nav.back")}
              </Button>
              <div className="flex items-center gap-1">
                <span className="flex items-center gap-1.5 pr-1 text-xs font-medium text-text-tertiary">
                  <PenTool aria-hidden="true" className="size-3.5" />
                  {t("canvas.title")}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("canvas.new")}
                  title={t("canvas.new")}
                  onClick={() => void handleCreate()}
                >
                  <Plus />
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <PenTool aria-hidden="true" className="size-4 text-muted-foreground" />
                <span>{t("canvas.title")}</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("canvas.new")}
                title={t("canvas.new")}
                onClick={() => void handleCreate()}
              >
                <Plus />
              </Button>
            </div>
          )}
          <div className="flex-1 overflow-y-auto p-2">
            {list === undefined ? (
              <p className="px-2 py-4 text-xs text-muted-foreground">{t("common.loading")}</p>
            ) : list.length === 0 ? (
              <p className="px-2 py-4 text-xs text-muted-foreground">{t("canvas.empty")}</p>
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
                          <Button
                            type="submit"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("common.confirm")}
                          >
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
                              aria-label={t("canvas.rename")}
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
                              aria-label={t("canvas.delete")}
                              onClick={() => setDeletingCanvas(item)}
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
          {footer}
        </aside>
      )}
      <section
        className={cn(
          "relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground",
          framed && sidebarOpen && "my-1.5 mr-1.5 rounded-xl border border-border",
        )}
      >
        {floatingChrome && <FloatingCollapsedCanvasChrome />}
        <div className="relative flex min-h-0 flex-1">
          {activeDoc ? (
            <Suspense fallback={<BoardLoadingFallback />}>
              <ExcalidrawBoard
                key={activeDoc.id}
                title={activeDoc.title}
                initialElements={activeDoc.elements}
                initialAppState={activeDoc.appState}
                initialFiles={activeDoc.files}
                externalSync={externalSync}
                visible={visible}
                compact={compact}
                floatingChrome={floatingChrome}
                viewModeEnabled={viewModeEnabled}
                refreshKey={`${sidebarOpen}:${compact}:${String(refreshKey ?? "")}`}
                onSceneChange={handleSceneChange}
              />
            </Suspense>
          ) : (
            <BoardLoadingFallback />
          )}
        </div>
      </section>
      <AlertDialog
        open={Boolean(deletingCanvas)}
        onOpenChange={(next) => {
          if (!next) setDeletingCanvas(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("canvas.deleteConfirmTitle", {
                title: deletingCanvas?.title ?? "",
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletingCanvas && deletingCanvas.elementCount > 0
                ? t("canvas.deleteConfirmDescriptionWithCount", {
                    count: deletingCanvas.elementCount,
                  })
                : t("canvas.deleteConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deletingCanvas) {
                  const id = deletingCanvas.id;
                  setDeletingCanvas(undefined);
                  void handleRemove(id);
                }
              }}
            >
              {t("canvas.deleteConfirmAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
