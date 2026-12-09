// @vitest-environment jsdom
import type {
  CanvasDocument,
  CanvasSummary,
  DesktopApi,
  Page,
  PageTreeNode,
} from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CodingMention } from "../src/lib/coding/agent-mentions.ts";
import { mentionRequests } from "../src/lib/coding/panel-requests.ts";
import {
  CodingRightPanel,
  type CodingRightPanelHandle,
} from "../src/pages/coding/coding-right-panel.tsx";

const hoisted = vi.hoisted(() => {
  if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn(() => ({
        matches: false,
        media: "",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  const moduleState = { current: "coding" as "coding" | "notes" | "canvas" };
  const navigateMock = vi.fn();
  const canvasDoc: CanvasDocument = {
    id: "canvas-1",
    title: "系统架构图",
    elementCount: 2,
    createdAt: "2026-12-05T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
    elements: [],
    appState: {},
    files: {},
  };
  const canvasSummary: CanvasSummary = {
    id: canvasDoc.id,
    title: canvasDoc.title,
    elementCount: canvasDoc.elementCount,
    createdAt: canvasDoc.createdAt,
    updatedAt: canvasDoc.updatedAt,
  };
  const canvasApi = {
    list: vi.fn(async () => [canvasSummary]),
    read: vi.fn(async (id: string) => (id === canvasDoc.id ? canvasDoc : null)),
    create: vi.fn(async (title?: string) => ({ ...canvasDoc, title: title || "未命名画布" })),
    save: vi.fn(async () => canvasSummary),
    rename: vi.fn(async (_id: string, title: string) => ({ ...canvasSummary, title })),
    remove: vi.fn(async () => {}),
    onEvent: vi.fn(() => () => {}),
  };
  const noteNode: PageTreeNode = {
    id: "note-1",
    title: "架构笔记",
    icon: "📐",
    children: [],
  };
  const notePage: Page = {
    id: noteNode.id,
    parentId: null,
    title: noteNode.title,
    icon: noteNode.icon,
    createdAt: "2026-12-05T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
    blocks: [],
  };
  const pagesApi = {
    tree: vi.fn(async () => [noteNode]),
    read: vi.fn(async (id: string) => {
      if (id !== notePage.id) throw new Error(`找不到页面：${id}`);
      return notePage;
    }),
    save: vi.fn(async () => notePage),
    backlinks: vi.fn(async () => []),
    onEvent: vi.fn(() => () => {}),
  };
  const mockDesktop = {
    canvas: canvasApi,
    pages: pagesApi,
    app: {
      setTheme: vi.fn(async () => {}),
    },
  } as unknown as DesktopApi;

  return {
    moduleState,
    navigateMock,
    canvasDoc,
    canvasSummary,
    canvasApi,
    pagesApi,
    mockDesktop,
  };
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => hoisted.navigateMock,
}));

vi.mock("../src/pages/app-shell.tsx", () => ({
  CollapsedSidebarHeaderLead: () => null,
  SidebarFooterBar: () => null,
  SidebarTopBar: () => null,
  useActiveModule: () => hoisted.moduleState.current,
  useShell: () => ({
    sidebarOpen: true,
    setSidebarOpen: vi.fn(),
    codingTitlebar: null,
    registerRightSidebarToggle: vi.fn(),
  }),
}));

vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: true,
  desktop: () => hoisted.mockDesktop,
}));

vi.mock("../src/pages/canvas/excalidraw-board.tsx", () => ({
  default: ({
    visible,
    refreshKey,
  }: {
    visible?: boolean;
    refreshKey?: string | number | boolean;
  }) => (
    <div
      data-testid="mock-excalidraw"
      data-visible={String(visible)}
      data-refresh={String(refreshKey)}
    />
  ),
}));

vi.mock("../src/pages/notes/note-editor.tsx", () => ({
  noteSchema: {},
  NoteEditor: () => <div data-testid="mock-note-editor" />,
}));

async function flushUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("CodingRightPanel 画布功能页", () => {
  let host: HTMLDivElement;
  let originalScrollIntoView: typeof HTMLElement.prototype.scrollIntoView;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      },
    );
    hoisted.moduleState.current = "coding";
    hoisted.navigateMock.mockReset();
    hoisted.canvasApi.list.mockClear();
    hoisted.canvasApi.read.mockClear();
    hoisted.pagesApi.tree.mockClear();
    hoisted.pagesApi.read.mockClear();
    localStorage.removeItem("sololab.canvas.lastId");
    localStorage.removeItem("sololab.notes.lastPage");
    originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    host.remove();
    vi.unstubAllGlobals();
  });

  it("启动器包含画布入口、无项目也可打开，且单例聚焦不重复新建标签", async () => {
    const panelRef = createRef<CodingRightPanelHandle>();
    const queryClient = new QueryClient();
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingRightPanel
              panelRef={panelRef}
              open
              expanded={false}
              currentProject={undefined}
              titlebar={null}
              onToggleExpand={() => {}}
              onClose={() => {}}
              onOpenInTerminal={() => {}}
            />
          </QueryClientProvider>,
        );
      });

      const canvasLauncher = Array.from(host.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("画布"),
      );
      expect(canvasLauncher).toBeDefined();
      expect(canvasLauncher?.disabled).toBe(false);

      await act(async () => {
        canvasLauncher?.click();
      });
      await flushUi();

      expect(host.querySelector("#coding-canvas")).not.toBeNull();
      const board = () => host.querySelector('[data-testid="mock-excalidraw"]');
      expect(board()).not.toBeNull();
      expect(board()?.getAttribute("data-visible")).toBe("true");

      // 标签标题同步为当前画布标题，且画布列表默认收起。
      const tabs = () => Array.from(host.querySelectorAll('[role="tab"]'));
      expect(tabs()).toHaveLength(1);
      expect(tabs()[0]?.textContent).toContain("系统架构图");
      expect(host.querySelector('aside[aria-label="画布列表"]')).toBeNull();

      // 再次调用 openFeature("canvas") 不重复建标签。
      await act(async () => {
        panelRef.current?.openFeature("canvas");
      });
      expect(tabs()).toHaveLength(1);

      // 切去其它标签后再调用 openFeature("canvas")，应聚焦已有单例画布标签而非新建第二个。
      await act(async () => {
        panelRef.current?.openFeature("git");
      });
      expect(tabs()).toHaveLength(2);
      expect(tabs()[1]?.getAttribute("aria-selected")).toBe("true");
      expect(board()?.getAttribute("data-visible")).toBe("false");

      await act(async () => {
        panelRef.current?.openFeature("canvas");
      });
      expect(tabs()).toHaveLength(2);
      expect(tabs()[0]?.getAttribute("aria-selected")).toBe("true");
      expect(board()?.getAttribute("data-visible")).toBe("true");
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("支持展开/收起画布列表、引用当前画布到对话，并在切离 Coding 时卸载内部画板", async () => {
    const panelRef = createRef<CodingRightPanelHandle>();
    const queryClient = new QueryClient();
    const root = createRoot(host);
    const receivedMentions: CodingMention[] = [];
    const offMention = mentionRequests.subscribe((mention) => {
      receivedMentions.push(mention);
      return true;
    });

    const renderPanel = async (open = true) => {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingRightPanel
              panelRef={panelRef}
              open={open}
              expanded={false}
              currentProject={undefined}
              titlebar={null}
              onToggleExpand={() => {}}
              onClose={() => {}}
              onOpenInTerminal={() => {}}
            />
          </QueryClientProvider>,
        );
      });
    };

    try {
      await renderPanel(true);
      await act(async () => {
        panelRef.current?.openFeature("canvas");
      });
      await flushUi();

      const listButton = host.querySelector<HTMLButtonElement>('button[aria-label="画布列表"]');
      expect(listButton).not.toBeNull();
      expect(listButton?.getAttribute("aria-pressed")).toBe("false");
      expect(host.querySelector('aside[aria-label="画布列表"]')).toBeNull();

      await act(async () => {
        listButton?.click();
      });
      expect(listButton?.getAttribute("aria-pressed")).toBe("true");
      expect(host.querySelector('aside[aria-label="画布列表"]')).not.toBeNull();

      await act(async () => {
        listButton?.click();
      });
      expect(listButton?.getAttribute("aria-pressed")).toBe("false");
      expect(host.querySelector('aside[aria-label="画布列表"]')).toBeNull();

      const mentionButton = host.querySelector<HTMLButtonElement>(
        'button[aria-label="把这张画布引用到对话"]',
      );
      expect(mentionButton).not.toBeNull();
      expect(mentionButton?.disabled).toBe(false);
      await act(async () => {
        mentionButton?.click();
      });
      expect(receivedMentions).toEqual([{ kind: "canvas", id: "canvas-1", title: "系统架构图" }]);

      // 切到独立画布页时卸载右边栏内的 CanvasWorkspace，避免双 Excalidraw 实例互相覆盖。
      hoisted.moduleState.current = "canvas";
      await renderPanel(true);
      expect(host.querySelector('[data-testid="mock-excalidraw"]')).toBeNull();

      // 切回 Coding 页时重新挂载。
      hoisted.moduleState.current = "coding";
      await renderPanel(true);
      await flushUi();
      expect(host.querySelector('[data-testid="mock-excalidraw"]')).not.toBeNull();
    } finally {
      offMention();
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("打开画布后新建标签页再打开笔记，不会触发无限重渲染且两标签可正常切换", async () => {
    const panelRef = createRef<CodingRightPanelHandle>();
    const queryClient = new QueryClient();
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingRightPanel
              panelRef={panelRef}
              open
              expanded={false}
              currentProject={undefined}
              titlebar={null}
              onToggleExpand={() => {}}
              onClose={() => {}}
              onOpenInTerminal={() => {}}
            />
          </QueryClientProvider>,
        );
      });

      const canvasLauncher = Array.from(host.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("画布"),
      );
      expect(canvasLauncher).toBeDefined();
      await act(async () => {
        canvasLauncher?.click();
      });
      await flushUi();

      const newTabButton = host.querySelector<HTMLButtonElement>('button[aria-label="新建标签页"]');
      expect(newTabButton).not.toBeNull();
      await act(async () => {
        newTabButton?.click();
      });

      const notesLauncher = Array.from(host.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("笔记"),
      );
      expect(notesLauncher).toBeDefined();
      await act(async () => {
        notesLauncher?.click();
      });
      await flushUi();

      expect(host.querySelector("#coding-notes")).not.toBeNull();
      const noteRow = Array.from(host.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("架构笔记"),
      );
      expect(noteRow).toBeDefined();
      await act(async () => {
        noteRow?.click();
      });
      await flushUi();

      expect(host.querySelector('[data-testid="mock-note-editor"]')).not.toBeNull();

      const getTabs = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      expect(getTabs()).toHaveLength(2);
      expect(getTabs()[0]?.textContent).toContain("系统架构图");
      expect(getTabs()[1]?.textContent).toContain("架构笔记");
      expect(getTabs()[1]?.getAttribute("aria-selected")).toBe("true");

      // 在画布与笔记标签之间来回切换也不触发异常。
      await act(async () => {
        getTabs()[0]?.click();
      });
      expect(getTabs()[0]?.getAttribute("aria-selected")).toBe("true");
      expect(
        host.querySelector('[data-testid="mock-excalidraw"]')?.getAttribute("data-visible"),
      ).toBe("true");

      await act(async () => {
        getTabs()[1]?.click();
      });
      expect(getTabs()[1]?.getAttribute("aria-selected")).toBe("true");
      expect(
        host.querySelector('[data-testid="mock-excalidraw"]')?.getAttribute("data-visible"),
      ).toBe("false");
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });
});
