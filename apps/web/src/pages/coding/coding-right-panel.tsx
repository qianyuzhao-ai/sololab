import {
  FolderOpen,
  GitBranch,
  Globe,
  LayoutGrid,
  LoaderCircle,
  type LucideIcon,
  NotebookText,
  PenTool,
  Plus,
  Terminal,
  X,
} from "lucide-react";
import {
  lazy,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import {
  closeOtherTabs,
  closeTabsToRight,
  computeTabDropIndex,
  reorderTabById,
  restoreTabOrder,
} from "../../lib/coding/right-panel-tabs.ts";
import { cn } from "../../lib/utils.ts";
import { PageIcon } from "../notes/page-icon.tsx";
import { CodingCanvasPanel } from "./coding-canvas-panel.tsx";
import { CodingGitPanel } from "./coding-git-panel.tsx";
import { CodingNotesPanel } from "./coding-notes-panel.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const CodingTerminal = lazy(() => import("./coding-terminal.tsx"));
const CodingBrowserPanel = lazy(() =>
  import("./coding-browser-panel.tsx").then((module) => ({ default: module.CodingBrowserPanel })),
);
const CodingFilesPanel = lazy(() =>
  import("./coding-files-panel.tsx").then((module) => ({ default: module.CodingFilesPanel })),
);

export type RightTabKind = "blank" | "terminal" | "git" | "browser" | "files" | "notes" | "canvas";

export type RightTab =
  | { id: string; kind: "blank" }
  | { id: string; kind: "terminal"; project: string; title?: string; command?: string }
  | { id: string; kind: "git"; refreshNonce: number; initialView?: "uncommitted" | "history" }
  | {
      id: string;
      kind: "browser";
      project?: string;
      initialUrl?: string;
      title?: string;
      url?: string;
      loading?: boolean;
    }
  | { id: string; kind: "files"; project: string }
  | { id: string; kind: "notes"; title?: string; icon?: string | null }
  | { id: string; kind: "canvas"; title?: string };

export type OpenFeatureOptions = {
  id?: string;
  project?: string;
  url?: string;
  title?: string;
  command?: string;
  activate?: boolean;
  initialView?: "uncommitted" | "history";
};

export type CodingRightPanelHandle = {
  openFeature: (kind: Exclude<RightTabKind, "blank">, options?: OpenFeatureOptions) => void;
  focusTab: (id: string) => boolean;
  closeTab: (id: string) => void;
};

type PanelState = {
  tabs: RightTab[];
  activeTabId: string;
};

type DragSession = {
  tabId: string;
  startClientX: number;
  pointerOffsetInTab: number;
  tabWidth: number;
  initialOrder: string[];
  active: boolean;
  lastClientX: number;
  visualContentLeft: number;
  cleanup: () => void;
};

type DropSettling = {
  tabId: string;
  fromOffset: number;
};

const DRAG_THRESHOLD_PX = 4;
const EDGE_SCROLL_ZONE_PX = 28;
const EDGE_SCROLL_MAX_STEP_PX = 10;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function animateHorizontalSlide(
  element: HTMLElement | null | undefined,
  fromOffset: number,
  duration: number,
  easing: string,
) {
  if (
    !element ||
    Math.abs(fromOffset) < 0.5 ||
    prefersReducedMotion() ||
    typeof element.animate !== "function"
  ) {
    return;
  }
  for (const animation of element.getAnimations?.() ?? []) {
    animation.cancel();
  }
  element.animate(
    [{ transform: `translateX(${fromOffset}px)` }, { transform: "translateX(0px)" }],
    { duration, easing },
  );
}

function createBlankTab(): Extract<RightTab, { kind: "blank" }> {
  return { id: crypto.randomUUID(), kind: "blank" };
}

function hostOf(url: string) {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function revealTab(trigger: HTMLButtonElement | null) {
  trigger?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function replaceActiveBlankOrAppend(
  prev: PanelState,
  newTab: RightTab,
  activate: boolean,
): PanelState {
  const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
  if (activate && activeTab?.kind === "blank") {
    return {
      tabs: prev.tabs.map((tab) => (tab.id === activeTab.id ? newTab : tab)),
      activeTabId: newTab.id,
    };
  }
  return {
    tabs: [...prev.tabs, newTab],
    activeTabId: activate ? newTab.id : prev.activeTabId,
  };
}

function focusExistingTab(
  prev: PanelState,
  existingId: string,
  activate: boolean,
  updatedTab?: RightTab,
): PanelState {
  const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
  const dropBlankId =
    activate && activeTab?.kind === "blank" && activeTab.id !== existingId && prev.tabs.length > 1
      ? activeTab.id
      : undefined;
  const tabs = prev.tabs
    .filter((tab) => tab.id !== dropBlankId)
    .map((tab) => (tab.id === existingId && updatedTab ? updatedTab : tab));
  return {
    tabs,
    activeTabId: activate ? existingId : prev.activeTabId,
  };
}

export function CodingRightPanel({
  panelRef,
  open,
  expanded,
  currentProject,
  titlebar,
  onToggleExpand,
  onClose,
  onOpenInTerminal,
}: {
  panelRef?: Ref<CodingRightPanelHandle>;
  open: boolean;
  expanded: boolean;
  currentProject?: string;
  titlebar: HTMLDivElement | null;
  onToggleExpand: () => void;
  onClose: () => void;
  onOpenInTerminal: (project: string, dir: string) => void;
}) {
  const [state, setState] = useState<PanelState>(() => {
    const initial = createBlankTab();
    return { tabs: [initial], activeTabId: initial.id };
  });
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
  const tabsRef = useRef(state.tabs);
  tabsRef.current = state.tabs;
  const activeTabIdRef = useRef(state.activeTabId);
  activeTabIdRef.current = state.activeTabId;

  // 给每个标签分配稳定的创建序号：拖标签只换顶栏顺序，底下内容区按创建序号渲染，DOM 不跟着搬家。
  const tabSeqRef = useRef(new Map<string, number>());
  const nextTabSeqRef = useRef(1);
  for (const tab of state.tabs) {
    if (!tabSeqRef.current.has(tab.id)) {
      tabSeqRef.current.set(tab.id, nextTabSeqRef.current++);
    }
  }
  const aliveTabIds = new Set(state.tabs.map((tab) => tab.id));
  for (const id of tabSeqRef.current.keys()) {
    if (!aliveTabIds.has(id)) tabSeqRef.current.delete(id);
  }
  const stableTabs = [...state.tabs].sort(
    (a, b) => (tabSeqRef.current.get(a.id) ?? 0) - (tabSeqRef.current.get(b.id) ?? 0),
  );

  const tablistRef = useRef<HTMLDivElement>(null);
  const tabElementsRef = useRef(new Map<string, HTMLDivElement>());
  const tabButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const prevOffsetsRef = useRef<Map<string, number> | null>(null);
  const dropSettlingRef = useRef<DropSettling | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const autoScrollFrameRef = useRef<number | null>(null);
  const autoScrollStepRef = useRef(0);
  const suppressClickRef = useRef(false);
  const suppressResetTimerRef = useRef<number | null>(null);

  const snapshotTabOffsets = useCallback(() => {
    const offsets = new Map<string, number>();
    for (const [id, element] of tabElementsRef.current) {
      offsets.set(id, element.offsetLeft);
    }
    prevOffsetsRef.current = offsets;
  }, []);

  // 切到某个标签时把它滚进视野（拖拽中不主动滚，免得打架）。
  useEffect(() => {
    if (dragRef.current?.active) return;
    revealTab(tabButtonRefs.current.get(state.activeTabId) ?? null);
  }, [state.activeTabId]);

  // 组件卸载时彻底清理未结束的拖拽监听、定时器与全局光标状态。
  useEffect(() => {
    return () => {
      dragRef.current?.cleanup();
      if (autoScrollFrameRef.current !== null) {
        cancelAnimationFrame(autoScrollFrameRef.current);
        autoScrollFrameRef.current = null;
      }
      if (suppressResetTimerRef.current !== null) {
        window.clearTimeout(suppressResetTimerRef.current);
        suppressResetTimerRef.current = null;
      }
      delete document.documentElement.dataset.tabDragging;
    };
  }, []);

  // 每次重排或换激活标签后：修正被拖标签的跟手偏移，并给兄弟标签或刚松手的标签补过渡动画。
  useLayoutEffect(() => {
    if (dragRef.current && !state.tabs.some((tab) => tab.id === dragRef.current?.tabId)) {
      dragRef.current.cleanup();
      dragRef.current = null;
      setDraggingTabId(null);
    }

    const prevOffsets = prevOffsetsRef.current;
    prevOffsetsRef.current = null;
    if (prevOffsets) {
      const currentDrag = dragRef.current;
      for (const tab of state.tabs) {
        const element = tabElementsRef.current.get(tab.id);
        if (!element) continue;
        if (currentDrag?.active && tab.id === currentDrag.tabId) {
          element.style.transform = `translateX(${currentDrag.visualContentLeft - element.offsetLeft}px)`;
          continue;
        }
        const prevLeft = prevOffsets.get(tab.id);
        if (prevLeft === undefined) continue;
        animateHorizontalSlide(
          element,
          prevLeft - element.offsetLeft,
          150,
          "cubic-bezier(0.2, 0, 0, 1)",
        );
      }
    }

    const settling = dropSettlingRef.current;
    if (settling && settling.tabId === state.activeTabId) {
      dropSettlingRef.current = null;
      const settledEl = tabElementsRef.current.get(settling.tabId);
      animateHorizontalSlide(settledEl, settling.fromOffset, 120, "ease-out");
    }
  }, [state.tabs, state.activeTabId]);

  const openFeature = useCallback(
    (kind: Exclude<RightTabKind, "blank">, options?: OpenFeatureOptions) => {
      const targetProject = options?.project ?? currentProject;
      const activate = options?.activate !== false;
      setState((prev) => {
        if (kind === "terminal") {
          if (!targetProject) return prev;
          if (options?.command) {
            return replaceActiveBlankOrAppend(
              prev,
              {
                id: crypto.randomUUID(),
                kind: "terminal",
                project: targetProject,
                title: options.title,
                command: options.command,
              },
              activate,
            );
          }
          const existing = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "terminal" }> =>
              tab.kind === "terminal" && tab.project === targetProject,
          );
          if (existing) return focusExistingTab(prev, existing.id, activate);
          return replaceActiveBlankOrAppend(
            prev,
            {
              id: crypto.randomUUID(),
              kind: "terminal",
              project: targetProject,
              title: options?.title,
            },
            activate,
          );
        }

        if (kind === "browser") {
          const requestedId = options?.id;
          const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
          if (requestedId) {
            const existing = prev.tabs.find((tab) => tab.id === requestedId);
            if (existing) {
              const updated =
                existing.kind === "browser" && options?.url && !existing.url && !existing.initialUrl
                  ? { ...existing, initialUrl: options.url }
                  : undefined;
              return focusExistingTab(prev, existing.id, activate, updated);
            }
            if (
              activate &&
              activeTab?.kind === "browser" &&
              !activeTab.url &&
              !activeTab.initialUrl
            ) {
              const replacement: RightTab = {
                id: requestedId,
                kind: "browser",
                project: targetProject,
                initialUrl: options?.url,
              };
              return {
                tabs: prev.tabs.map((tab) => (tab.id === activeTab.id ? replacement : tab)),
                activeTabId: requestedId,
              };
            }
            return replaceActiveBlankOrAppend(
              prev,
              {
                id: requestedId,
                kind: "browser",
                project: targetProject,
                initialUrl: options?.url,
              },
              activate,
            );
          }

          if (
            options?.url &&
            activeTab?.kind === "browser" &&
            activeTab.project === targetProject &&
            !activeTab.url &&
            !activeTab.initialUrl
          ) {
            return {
              ...prev,
              tabs: prev.tabs.map((tab) =>
                tab.id === activeTab.id && tab.kind === "browser"
                  ? { ...tab, initialUrl: options.url }
                  : tab,
              ),
            };
          }
          return replaceActiveBlankOrAppend(
            prev,
            {
              id: crypto.randomUUID(),
              kind: "browser",
              project: targetProject,
              initialUrl: options?.url,
            },
            activate,
          );
        }

        if (kind === "files") {
          if (!targetProject) return prev;
          const existing = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "files" }> =>
              tab.kind === "files" && tab.project === targetProject,
          );
          if (existing) return focusExistingTab(prev, existing.id, activate);
          return replaceActiveBlankOrAppend(
            prev,
            { id: crypto.randomUUID(), kind: "files", project: targetProject },
            activate,
          );
        }

        if (kind === "git") {
          const existing = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "git" }> => tab.kind === "git",
          );
          if (existing) {
            return focusExistingTab(prev, existing.id, activate, {
              ...existing,
              refreshNonce: existing.refreshNonce + 1,
              ...(options?.initialView ? { initialView: options.initialView } : {}),
            });
          }
          return replaceActiveBlankOrAppend(
            prev,
            {
              id: crypto.randomUUID(),
              kind: "git",
              refreshNonce: 1,
              ...(options?.initialView ? { initialView: options.initialView } : {}),
            },
            activate,
          );
        }

        if (kind === "notes") {
          // notes 单例，避免多个笔记编辑器实例互相覆盖。
          const existingNotes = prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "notes" }> => tab.kind === "notes",
          );
          if (existingNotes) return focusExistingTab(prev, existingNotes.id, activate);
          return replaceActiveBlankOrAppend(
            prev,
            { id: crypto.randomUUID(), kind: "notes" },
            activate,
          );
        }

        // canvas 单例，避免多个 Excalidraw 实例同时编辑同一张画布互相覆盖。
        const existingCanvas = prev.tabs.find(
          (tab): tab is Extract<RightTab, { kind: "canvas" }> => tab.kind === "canvas",
        );
        if (existingCanvas) return focusExistingTab(prev, existingCanvas.id, activate);
        return replaceActiveBlankOrAppend(
          prev,
          { id: crypto.randomUUID(), kind: "canvas" },
          activate,
        );
      });
    },
    [currentProject],
  );

  const focusTab = useCallback((id: string) => {
    if (!tabsRef.current.some((tab) => tab.id === id)) return false;
    setState((prev) =>
      prev.tabs.some((tab) => tab.id === id) ? { ...prev, activeTabId: id } : prev,
    );
    return true;
  }, []);

  const closeTab = useCallback((id: string) => {
    setState((prev) => {
      const index = prev.tabs.findIndex((tab) => tab.id === id);
      if (index < 0) return prev;
      const remaining = prev.tabs.filter((tab) => tab.id !== id);
      if (remaining.length === 0) {
        if (prev.tabs[0]?.kind === "blank") return prev;
        const blank = createBlankTab();
        return { tabs: [blank], activeTabId: blank.id };
      }
      const nextActiveId =
        prev.activeTabId === id
          ? (remaining[index]?.id ?? remaining.at(-1)?.id ?? prev.activeTabId)
          : prev.activeTabId;
      return { tabs: remaining, activeTabId: nextActiveId };
    });
  }, []);

  useImperativeHandle(panelRef, () => ({ openFeature, focusTab, closeTab }), [
    openFeature,
    focusTab,
    closeTab,
  ]);

  const addBlankTab = () => {
    setState((prev) => {
      const active = prev.tabs.find((tab) => tab.id === prev.activeTabId);
      if (active?.kind === "blank") return prev;
      const blank = createBlankTab();
      return { tabs: [...prev.tabs, blank], activeTabId: blank.id };
    });
  };

  const closeOthers = useCallback((keepId: string) => {
    setState((prev) => closeOtherTabs(prev.tabs, keepId) ?? prev);
  }, []);

  const closeRight = useCallback((pivotId: string) => {
    setState((prev) => closeTabsToRight(prev.tabs, pivotId, prev.activeTabId) ?? prev);
  }, []);

  const handleTabPointerDown = useCallback(
    (tabId: string, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || tabsRef.current.length <= 1) return;
      const listEl = tablistRef.current;
      const tabEl = tabElementsRef.current.get(tabId);
      if (!listEl || !tabEl) return;

      dragRef.current?.cleanup();

      const listRect = listEl.getBoundingClientRect();
      const initialLeft = tabEl.offsetLeft;
      const tabWidth = tabEl.offsetWidth;
      const pointerOffsetInTab = event.clientX - (listRect.left + initialLeft - listEl.scrollLeft);

      const stopAutoScroll = () => {
        autoScrollStepRef.current = 0;
        if (autoScrollFrameRef.current !== null) {
          cancelAnimationFrame(autoScrollFrameRef.current);
          autoScrollFrameRef.current = null;
        }
      };

      const updatePosition = (clientX: number) => {
        const currentList = tablistRef.current;
        const currentTabEl = tabElementsRef.current.get(tabId);
        const session = dragRef.current;
        if (!currentList || !currentTabEl || !session) return;

        const currentRect = currentList.getBoundingClientRect();
        const maxLeft = Math.max(0, currentList.scrollWidth - session.tabWidth);
        const rawLeft =
          clientX - currentRect.left + currentList.scrollLeft - session.pointerOffsetInTab;
        const clampedLeft = Math.min(Math.max(0, rawLeft), maxLeft);
        session.visualContentLeft = clampedLeft;
        currentTabEl.style.transform = `translateX(${clampedLeft - currentTabEl.offsetLeft}px)`;

        const currentTabs = tabsRef.current;
        const draggedIndex = currentTabs.findIndex((item) => item.id === tabId);
        if (draggedIndex < 0) return;

        const rects = currentTabs.map((item) => {
          const element = tabElementsRef.current.get(item.id);
          return { left: element?.offsetLeft ?? 0, width: element?.offsetWidth ?? 0 };
        });
        const targetIndex = computeTabDropIndex(rects, draggedIndex, clampedLeft, session.tabWidth);
        if (targetIndex !== draggedIndex) {
          snapshotTabOffsets();
          setState((prev) => ({
            ...prev,
            tabs: reorderTabById(prev.tabs, tabId, targetIndex),
          }));
        }
      };

      const ensureAutoScroll = () => {
        if (autoScrollFrameRef.current !== null) return;
        const stepLoop = () => {
          const currentList = tablistRef.current;
          const session = dragRef.current;
          if (!currentList || !session?.active || autoScrollStepRef.current === 0) {
            autoScrollFrameRef.current = null;
            return;
          }
          const maxScroll = Math.max(0, currentList.scrollWidth - currentList.clientWidth);
          const nextScroll = Math.min(
            Math.max(0, currentList.scrollLeft + autoScrollStepRef.current),
            maxScroll,
          );
          if (nextScroll !== currentList.scrollLeft) {
            currentList.scrollLeft = nextScroll;
            updatePosition(session.lastClientX);
          }
          autoScrollFrameRef.current = requestAnimationFrame(stepLoop);
        };
        autoScrollFrameRef.current = requestAnimationFrame(stepLoop);
      };

      const finishDrag = (reason: "drop" | "cancel" | "escape") => {
        const session = dragRef.current;
        if (!session) return;
        session.cleanup();
        dragRef.current = null;
        setDraggingTabId(null);

        if (!session.active) return;

        const currentTabEl = tabElementsRef.current.get(session.tabId);
        const currentOffset =
          session.visualContentLeft - (currentTabEl?.offsetLeft ?? session.visualContentLeft);

        if (reason === "escape") {
          snapshotTabOffsets();
          // 把起始位置记成松手那刻的视觉坐标，useLayoutEffect 会顺滑把它和兄弟标签一起退回原位。
          prevOffsetsRef.current?.set(session.tabId, session.visualContentLeft);
          if (currentTabEl) currentTabEl.style.transform = "";
          setState((prev) => ({
            ...prev,
            tabs: restoreTabOrder(prev.tabs, session.initialOrder),
          }));
        } else {
          if (currentTabEl) currentTabEl.style.transform = "";
          const switchingActive = reason === "drop" && session.tabId !== activeTabIdRef.current;
          if (switchingActive) {
            // 切激活标签会重新挂载 CodingPanelHeader，把归位动画交给新节点在布局阶段补播。
            dropSettlingRef.current = { tabId: session.tabId, fromOffset: currentOffset };
            setState((prev) =>
              prev.tabs.some((item) => item.id === session.tabId)
                ? { ...prev, activeTabId: session.tabId }
                : prev,
            );
          } else {
            animateHorizontalSlide(currentTabEl, currentOffset, 120, "ease-out");
          }
        }

        if (suppressResetTimerRef.current !== null) {
          window.clearTimeout(suppressResetTimerRef.current);
        }
        suppressResetTimerRef.current = window.setTimeout(() => {
          suppressClickRef.current = false;
          suppressResetTimerRef.current = null;
        }, 0);
      };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const session = dragRef.current;
        if (!session) return;
        if (!session.active) {
          if (Math.abs(moveEvent.clientX - session.startClientX) < DRAG_THRESHOLD_PX) return;
          session.active = true;
          suppressClickRef.current = true;
          setDraggingTabId(session.tabId);
          document.documentElement.dataset.tabDragging = "true";
          window.getSelection()?.removeAllRanges();
        }
        session.lastClientX = moveEvent.clientX;
        updatePosition(moveEvent.clientX);

        const currentList = tablistRef.current;
        if (currentList && currentList.scrollWidth > currentList.clientWidth) {
          const rect = currentList.getBoundingClientRect();
          if (moveEvent.clientX < rect.left + EDGE_SCROLL_ZONE_PX && currentList.scrollLeft > 0) {
            const ratio = Math.min(
              1,
              (rect.left + EDGE_SCROLL_ZONE_PX - moveEvent.clientX) / EDGE_SCROLL_ZONE_PX,
            );
            autoScrollStepRef.current = -Math.ceil(ratio * EDGE_SCROLL_MAX_STEP_PX);
            ensureAutoScroll();
          } else if (
            moveEvent.clientX > rect.right - EDGE_SCROLL_ZONE_PX &&
            currentList.scrollLeft < currentList.scrollWidth - currentList.clientWidth
          ) {
            const ratio = Math.min(
              1,
              (moveEvent.clientX - (rect.right - EDGE_SCROLL_ZONE_PX)) / EDGE_SCROLL_ZONE_PX,
            );
            autoScrollStepRef.current = Math.ceil(ratio * EDGE_SCROLL_MAX_STEP_PX);
            ensureAutoScroll();
          } else {
            stopAutoScroll();
          }
        } else {
          stopAutoScroll();
        }
      };

      const handlePointerUp = () => finishDrag("drop");
      const handlePointerCancel = () => finishDrag("cancel");
      const handleWindowBlur = () => finishDrag("cancel");
      const handleKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return;
        keyEvent.preventDefault();
        finishDrag("escape");
      };

      const cleanup = () => {
        stopAutoScroll();
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handlePointerCancel);
        window.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("blur", handleWindowBlur);
        delete document.documentElement.dataset.tabDragging;
      };

      dragRef.current = {
        tabId,
        startClientX: event.clientX,
        pointerOffsetInTab,
        tabWidth,
        initialOrder: tabsRef.current.map((item) => item.id),
        active: false,
        lastClientX: event.clientX,
        visualContentLeft: initialLeft,
        cleanup,
      };

      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handlePointerCancel);
      window.addEventListener("keydown", handleKeyDown);
      window.addEventListener("blur", handleWindowBlur);
    },
    [snapshotTabOffsets],
  );

  const { tabs, activeTabId } = state;
  const terminalTabs = tabs.filter((tab) => tab.kind === "terminal");
  const terminalCount = terminalTabs.length;
  const filesCount = tabs.filter((tab) => tab.kind === "files").length;
  const canCloseAny = !(tabs.length === 1 && tabs[0]?.kind === "blank");

  const tabMeta = (tab: RightTab): { label: string; title: string; icon: ReactNode } => {
    switch (tab.kind) {
      case "blank":
        return {
          label: "新标签页",
          title: "新标签页",
          icon: <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      case "terminal": {
        const index = terminalTabs.findIndex((item) => item.id === tab.id) + 1;
        const label = tab.title ?? (terminalCount > 1 ? `终端 ${index}` : "终端");
        return {
          label,
          title: label,
          icon: <Terminal aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      }
      case "git":
        return {
          label: "Git",
          title: "Git",
          icon: <GitBranch aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      case "browser": {
        const label = tab.url ? tab.title || hostOf(tab.url) : "浏览器";
        return {
          label,
          title: tab.url || "浏览器",
          icon:
            tab.loading && tab.url ? (
              <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
            ) : (
              <Globe aria-hidden="true" className="size-3.5 shrink-0" />
            ),
        };
      }
      case "files": {
        const dirName = tab.project.split("/").filter(Boolean).at(-1);
        const label = filesCount > 1 && dirName ? dirName : "文件";
        return {
          label,
          title: tab.project || "文件",
          icon: <FolderOpen aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      }
      case "notes": {
        const label = tab.title || "笔记";
        return {
          label,
          title: label,
          icon: tab.icon ? (
            <PageIcon icon={tab.icon} />
          ) : (
            <NotebookText aria-hidden="true" className="size-3.5 shrink-0" />
          ),
        };
      }
      case "canvas": {
        const label = tab.title || "画布";
        return {
          label,
          title: label,
          icon: <PenTool aria-hidden="true" className="size-3.5 shrink-0" />,
        };
      }
    }
  };

  const headerTabs = (
    <>
      <div
        ref={tablistRef}
        role="tablist"
        aria-label="右边栏标签"
        onWheel={(event) => {
          const list = event.currentTarget;
          if (list.scrollWidth <= list.clientWidth) return;
          if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
            list.scrollLeft += event.deltaY;
          }
        }}
        className="no-scrollbar relative flex min-w-0 items-center gap-1 overflow-x-auto"
      >
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const isDragging = tab.id === draggingTabId;
          const { label, title, icon } = tabMeta(tab);
          return (
            <ContextMenu key={tab.id}>
              <ContextMenuTrigger asChild>
                <div
                  ref={(node) => {
                    if (node) tabElementsRef.current.set(tab.id, node);
                    else tabElementsRef.current.delete(tab.id);
                  }}
                  className={cn(
                    "flex max-w-44 shrink-0 touch-none items-center rounded-md select-none",
                    canCloseAny && "pr-1",
                    isDragging
                      ? "relative z-10 bg-accent text-foreground shadow-xs"
                      : isActive
                        ? "bg-accent text-foreground"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  <button
                    ref={(node) => {
                      if (node) tabButtonRefs.current.set(tab.id, node);
                      else tabButtonRefs.current.delete(tab.id);
                    }}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    title={title}
                    onPointerDown={(event) => handleTabPointerDown(tab.id, event)}
                    onMouseDown={(event) => {
                      if (event.button === 1) event.preventDefault();
                    }}
                    onAuxClick={(event) => {
                      if (event.button === 1 && canCloseAny) {
                        event.preventDefault();
                        closeTab(tab.id);
                      }
                    }}
                    onClick={() => {
                      if (suppressClickRef.current) {
                        suppressClickRef.current = false;
                        return;
                      }
                      setState((prev) => ({ ...prev, activeTabId: tab.id }));
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Delete" && canCloseAny) {
                        event.preventDefault();
                        closeTab(tab.id);
                        return;
                      }
                      if (
                        event.altKey &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        (event.key === "ArrowLeft" || event.key === "ArrowRight")
                      ) {
                        if (tabs.length <= 1) return;
                        const nextIndex =
                          event.key === "ArrowLeft"
                            ? Math.max(0, index - 1)
                            : Math.min(tabs.length - 1, index + 1);
                        if (nextIndex === index) return;
                        event.preventDefault();
                        snapshotTabOffsets();
                        setState((prev) => ({
                          ...prev,
                          tabs: reorderTabById(prev.tabs, tab.id, nextIndex),
                        }));
                        requestAnimationFrame(() => {
                          tabButtonRefs.current.get(tab.id)?.focus();
                        });
                        return;
                      }
                      if (
                        !event.altKey &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        (event.key === "ArrowLeft" || event.key === "ArrowRight")
                      ) {
                        if (tabs.length <= 1) return;
                        event.preventDefault();
                        const delta = event.key === "ArrowLeft" ? -1 : 1;
                        const nextTab = tabs[(index + delta + tabs.length) % tabs.length];
                        if (!nextTab) return;
                        setState((prev) => ({ ...prev, activeTabId: nextTab.id }));
                        requestAnimationFrame(() => {
                          tabButtonRefs.current.get(nextTab.id)?.focus();
                        });
                      }
                    }}
                    className="flex h-6 min-w-0 items-center gap-1.5 px-2 text-sm outline-none focus-visible:underline"
                  >
                    {icon}
                    <span className="truncate">{label}</span>
                  </button>
                  {canCloseAny && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`关闭 ${label}`}
                      onClick={() => closeTab(tab.id)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem disabled={!canCloseAny} onSelect={() => closeTab(tab.id)}>
                  关闭标签页
                </ContextMenuItem>
                <ContextMenuItem disabled={tabs.length <= 1} onSelect={() => closeOthers(tab.id)}>
                  关闭其他标签页
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={index >= tabs.length - 1}
                  onSelect={() => closeRight(tab.id)}
                >
                  关闭右侧标签页
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={addBlankTab}>新建标签页</ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          );
        })}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="新建标签页"
        title="新建标签页"
        className="shrink-0"
        onClick={addBlankTab}
      >
        <Plus aria-hidden="true" />
      </Button>
    </>
  );

  const controls: CodingPanelControls = {
    expanded,
    titlebar,
    onToggleExpand,
    onClose,
  };

  return (
    <div id="coding-right-panel" className="h-full min-h-0 bg-background">
      {stableTabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const activeTitlebar = isActive ? titlebar : null;
        const tabControls: CodingPanelControls = {
          ...controls,
          titlebar: activeTitlebar,
        };

        if (tab.kind === "blank") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <RightPanelLauncher
                showHeader={isActive}
                headerTabs={headerTabs}
                currentProject={currentProject}
                onSelect={(kind) => openFeature(kind)}
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "git") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <CodingGitPanel
                key={currentProject}
                project={currentProject}
                refreshNonce={tab.refreshNonce}
                initialView={tab.initialView}
                showHeader={isActive}
                headerTabs={headerTabs}
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "notes") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <CodingNotesPanel
                showHeader={isActive}
                headerTabs={headerTabs}
                onNoteChange={(note) =>
                  setState((prev) => {
                    const nextTitle = note?.title;
                    const nextIcon = note?.icon;
                    const target = prev.tabs.find(
                      (item): item is Extract<RightTab, { kind: "notes" }> =>
                        item.id === tab.id && item.kind === "notes",
                    );
                    if (!target || (target.title === nextTitle && target.icon === nextIcon)) {
                      return prev;
                    }
                    return {
                      ...prev,
                      tabs: prev.tabs.map((item) =>
                        item.id === tab.id && item.kind === "notes"
                          ? { ...item, title: nextTitle, icon: nextIcon }
                          : item,
                      ),
                    };
                  })
                }
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "canvas") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <CodingCanvasPanel
                visible={open && isActive}
                showHeader={isActive}
                headerTabs={headerTabs}
                onCanvasChange={(canvas) =>
                  setState((prev) => {
                    const nextTitle = canvas?.title;
                    const target = prev.tabs.find(
                      (item): item is Extract<RightTab, { kind: "canvas" }> =>
                        item.id === tab.id && item.kind === "canvas",
                    );
                    if (!target || target.title === nextTitle) return prev;
                    return {
                      ...prev,
                      tabs: prev.tabs.map((item) =>
                        item.id === tab.id && item.kind === "canvas"
                          ? { ...item, title: nextTitle }
                          : item,
                      ),
                    };
                  })
                }
                {...tabControls}
              />
            </div>
          );
        }

        if (tab.kind === "terminal") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <Suspense
                fallback={
                  <LoadingTabFallback
                    title="终端"
                    showHeader={isActive}
                    headerTabs={headerTabs}
                    {...tabControls}
                  >
                    正在加载终端…
                  </LoadingTabFallback>
                }
              >
                <CodingTerminal
                  project={tab.project}
                  command={tab.command}
                  visible={open && isActive}
                  showHeader={isActive}
                  headerTabs={headerTabs}
                  {...tabControls}
                />
              </Suspense>
            </div>
          );
        }

        if (tab.kind === "browser") {
          return (
            <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
              <Suspense
                fallback={
                  <LoadingTabFallback
                    title="浏览器"
                    showHeader={isActive}
                    headerTabs={headerTabs}
                    {...tabControls}
                  >
                    正在加载浏览器…
                  </LoadingTabFallback>
                }
              >
                <CodingBrowserPanel
                  tabId={tab.id}
                  project={tab.project}
                  initialUrl={tab.initialUrl}
                  visible={open && isActive}
                  showHeader={isActive}
                  headerTabs={headerTabs}
                  onRunCommand={
                    tab.project
                      ? (title, command) =>
                          openFeature("terminal", {
                            project: tab.project,
                            title,
                            command,
                            activate: false,
                          })
                      : undefined
                  }
                  onOpenUrl={(url) =>
                    openFeature("browser", {
                      ...(tab.project ? { project: tab.project } : {}),
                      url,
                      activate: true,
                    })
                  }
                  onMetaChange={(meta) =>
                    setState((prev) => {
                      const target = prev.tabs.find(
                        (item): item is Extract<RightTab, { kind: "browser" }> =>
                          item.id === tab.id && item.kind === "browser",
                      );
                      if (
                        !target ||
                        (target.url === meta.url &&
                          target.title === meta.title &&
                          target.loading === meta.loading)
                      ) {
                        return prev;
                      }
                      return {
                        ...prev,
                        tabs: prev.tabs.map((item) =>
                          item.id === tab.id && item.kind === "browser"
                            ? { ...item, ...meta }
                            : item,
                        ),
                      };
                    })
                  }
                  {...tabControls}
                />
              </Suspense>
            </div>
          );
        }

        return (
          <div key={tab.id} hidden={!isActive} className="h-full min-h-0">
            <Suspense
              fallback={
                <LoadingTabFallback
                  title="文件"
                  showHeader={isActive}
                  headerTabs={headerTabs}
                  {...tabControls}
                >
                  正在加载文件面板…
                </LoadingTabFallback>
              }
            >
              <CodingFilesPanel
                project={tab.project}
                showHeader={isActive}
                headerTabs={headerTabs}
                onOpenInTerminal={(dir) => onOpenInTerminal(tab.project, dir)}
                {...tabControls}
              />
            </Suspense>
          </div>
        );
      })}
    </div>
  );
}

function LoadingTabFallback({
  title,
  showHeader,
  headerTabs,
  children,
  ...controls
}: {
  title: string;
  showHeader: boolean;
  headerTabs: ReactNode;
  children: string;
} & CodingPanelControls) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {showHeader && (
        <CodingPanelHeader title={title} closeLabel="收起右边栏" tabs={headerTabs} {...controls} />
      )}
      <p role="status" className="p-3 text-sm text-muted-foreground">
        {children}
      </p>
    </div>
  );
}

type LauncherItem = {
  kind: Exclude<RightTabKind, "blank">;
  title: string;
  description: string;
  icon: LucideIcon;
  requiresProject: boolean;
};

const LAUNCHER_ITEMS: LauncherItem[] = [
  {
    kind: "terminal",
    title: "终端",
    description: "在项目目录中运行命令",
    icon: Terminal,
    requiresProject: true,
  },
  {
    kind: "git",
    title: "Git",
    description: "查看分支、提交与改动",
    icon: GitBranch,
    requiresProject: false,
  },
  {
    kind: "browser",
    title: "浏览器",
    description: "预览本地服务或打开网页",
    icon: Globe,
    requiresProject: false,
  },
  {
    kind: "files",
    title: "文件",
    description: "浏览本地目录并编辑文件",
    icon: FolderOpen,
    requiresProject: true,
  },
  {
    kind: "notes",
    title: "笔记",
    description: "边聊边看、边记本地笔记",
    icon: NotebookText,
    requiresProject: false,
  },
  {
    kind: "canvas",
    title: "画布",
    description: "边聊边画、编辑本地画布",
    icon: PenTool,
    requiresProject: false,
  },
];

function RightPanelLauncher({
  showHeader,
  headerTabs,
  currentProject,
  onSelect,
  ...controls
}: {
  showHeader: boolean;
  headerTabs: ReactNode;
  currentProject?: string;
  onSelect: (kind: Exclude<RightTabKind, "blank">) => void;
} & CodingPanelControls) {
  return (
    <aside aria-label="右边栏" className="flex h-full min-h-0 flex-col bg-background">
      {showHeader && (
        <CodingPanelHeader title="右边栏" closeLabel="收起右边栏" tabs={headerTabs} {...controls} />
      )}
      <div className="@container flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
        <div className="flex w-full max-w-md flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-medium text-foreground">添加功能页</h2>
            <p className="text-xs text-muted-foreground">
              {currentProject
                ? "选择一个功能添加到当前标签页，也可继续点击右上角 + 新建更多标签页。"
                : "当前未选择项目，项目相关功能需先在左侧选择项目后可用。"}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 @sm:grid-cols-2">
            {LAUNCHER_ITEMS.map((item) => {
              const Icon = item.icon;
              const disabled = item.requiresProject && !currentProject;
              return (
                <button
                  key={item.kind}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelect(item.kind)}
                  className="flex items-start gap-3 rounded-lg border border-border bg-card/50 p-3 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
                >
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                    <Icon aria-hidden="true" className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-foreground">{item.title}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {disabled ? "需先选择项目" : item.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
