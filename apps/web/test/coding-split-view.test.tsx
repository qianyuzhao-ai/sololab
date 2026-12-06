import { getDocument } from "@blocknote/server-util/dom";
import { act } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../src/components/ui/tooltip.tsx";
import {
  type ChatPane,
  createInitialWorkspace,
  type DropZone,
  type SplitWorkspaceState,
  splitPane,
} from "../src/lib/coding/split-layout.ts";
import {
  CHAT_DRAG_MIME,
  type ChatDragPayload,
  CodingSplitView,
  PluginsDropOverlay,
} from "../src/pages/coding/coding-split-view.tsx";

const document = getDocument();
const window = document.defaultView;
if (!window) throw new Error("测试 DOM 缺少 window");

beforeAll(() => {
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("navigator", window.navigator);
  vi.stubGlobal("Node", window.Node);
  vi.stubGlobal("Element", window.Element);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal(
    "DOMRect",
    (window as { DOMRect?: typeof DOMRect }).DOMRect ??
      class MockDOMRect {
        x: number;
        y: number;
        width: number;
        height: number;
        top: number;
        right: number;
        bottom: number;
        left: number;
        constructor(x = 0, y = 0, width = 0, height = 0) {
          this.x = x;
          this.y = y;
          this.width = width;
          this.height = height;
          this.left = x;
          this.top = y;
          this.right = x + width;
          this.bottom = y + height;
        }
        toJSON() {
          return { ...this };
        }
      },
  );
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (
    typeof globalThis.ResizeObserver === "undefined" ||
    !(window as { ResizeObserver?: unknown }).ResizeObserver
  ) {
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    Object.defineProperty(window, "ResizeObserver", {
      configurable: true,
      writable: true,
      value: MockResizeObserver,
    });
  }
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function mockBox(element: Element, rect = { left: 0, top: 0, width: 200, height: 200 }) {
  Object.defineProperty(element, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  });
}

function dispatchDrag(
  target: Element,
  type: "dragenter" | "dragover" | "dragleave" | "drop",
  options: { clientX?: number; clientY?: number; types?: string[] } = {},
) {
  if (!window) throw new Error("测试 DOM 缺少 window");
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clientX", { value: options.clientX ?? 100 });
  Object.defineProperty(event, "clientY", { value: options.clientY ?? 100 });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: options.types ?? [CHAT_DRAG_MIME],
      dropEffect: "none",
      effectAllowed: "all",
    },
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function sessionPane(id: string, sessionId: string, project?: string): ChatPane {
  return {
    id,
    content: {
      kind: "session",
      sessionId,
      cwd: project ?? "/tmp",
      ...(project ? { project } : {}),
    },
  };
}

async function renderSplitView({
  workspace,
  draggingPayload = null,
  canSplitDrag = true,
  onFocusPane = vi.fn(),
  onClosePane = vi.fn(),
  onDropOnPane = vi.fn(),
  onEndDrag = vi.fn(),
}: {
  workspace: SplitWorkspaceState;
  draggingPayload?: ChatDragPayload | null;
  canSplitDrag?: boolean;
  onFocusPane?: (paneId: string) => void;
  onClosePane?: (paneId: string) => void;
  onDropOnPane?: (targetPaneId: string, zone: DropZone) => void;
  onEndDrag?: () => void;
}) {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);

  await act(async () => {
    root.render(
      <TooltipProvider>
        <div className="flex h-[600px] w-[800px]">
          <CodingSplitView
            workspace={workspace}
            draggingPayload={draggingPayload}
            canSplitDrag={canSplitDrag}
            getPaneMeta={(pane) => ({
              title: pane.content.kind === "session" ? `会话 ${pane.content.sessionId}` : "新聊天",
              projectLabel:
                pane.content.kind === "session" && pane.content.project ? "sololab" : undefined,
              projectPath: pane.content.kind === "session" ? pane.content.project : undefined,
            })}
            renderPane={(pane, { isFocused }) => (
              <div data-testid={`pane-body-${pane.id}`} data-focused={String(isFocused)}>
                内容 {pane.id}
              </div>
            )}
            onFocusPane={onFocusPane}
            onClosePane={onClosePane}
            onSplitNewDraft={vi.fn()}
            onBranchResize={vi.fn()}
            onStartPaneDrag={vi.fn()}
            onEndDrag={onEndDrag}
            onDropOnPane={onDropOnPane}
          />
        </div>
      </TooltipProvider>,
    );
  });

  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });

  return { host, onFocusPane, onClosePane, onDropOnPane, onEndDrag };
}

describe("CodingSplitView", () => {
  it("单屏不渲染窗格顶栏与分隔条，多屏渲染窗格顶栏、焦点标记、关闭按钮与分隔条", async () => {
    const singleWs = createInitialWorkspace(sessionPane("p1", "s1", "/repo/sololab"));
    const { host: singleHost } = await renderSplitView({ workspace: singleWs });
    expect(singleHost.querySelectorAll("[data-pane-header]").length).toBe(0);
    expect(singleHost.querySelectorAll('[data-slot="resizable-handle"]').length).toBe(0);
    expect(
      singleHost.querySelector('[data-testid="pane-body-p1"]')?.getAttribute("data-focused"),
    ).toBe("true");

    const onClosePane = vi.fn();
    let multiWs = createInitialWorkspace(sessionPane("p1", "s1", "/repo/sololab"));
    multiWs = splitPane(multiWs, "p1", "right", sessionPane("p2", "s2"), "sp1");
    multiWs = splitPane(multiWs, "p2", "bottom", sessionPane("p3", "s3"), "sp2");

    const { host: multiHost } = await renderSplitView({ workspace: multiWs, onClosePane });
    expect(multiHost.querySelectorAll("[data-pane-header]").length).toBe(3);
    expect(multiHost.querySelectorAll('[data-slot="resizable-handle"]').length).toBe(2);
    expect(multiHost.querySelector('[data-pane-id="p3"]')?.getAttribute("data-focused")).toBe(
      "true",
    );
    expect(multiHost.querySelector('[data-pane-id="p1"]')?.getAttribute("data-focused")).toBe(
      "false",
    );

    const closeBtn = multiHost.querySelector<HTMLButtonElement>('button[aria-label="关闭此分屏"]');
    expect(closeBtn).not.toBeNull();
    act(() => {
      closeBtn?.click();
    });
    expect(onClosePane).toHaveBeenCalledWith("p1");
  });

  it("拖拽会话到窗格四边与中心显示对应提示并准确触发 onDropOnPane，普通文件拖放不触发遮罩", async () => {
    const ws = createInitialWorkspace(sessionPane("p1", "s1"));

    // 普通文件拖放（draggingPayload 为 null）不会挂载分屏遮罩
    const { host: idleHost } = await renderSplitView({ workspace: ws, draggingPayload: null });
    expect(idleHost.querySelector("[data-split-drop-overlay]")).toBeNull();

    const onDropOnPane = vi.fn();
    const onEndDrag = vi.fn();
    const sidebarDrag: ChatDragPayload = {
      kind: "sidebar-session",
      session: { sessionId: "s2", cwd: "/repo/b" },
      info: { sessionId: "s2", cwd: "/repo/b", title: "会话 2", updatedAt: null },
      title: "会话 2",
    };

    const { host } = await renderSplitView({
      workspace: ws,
      draggingPayload: sidebarDrag,
      canSplitDrag: true,
      onDropOnPane,
      onEndDrag,
    });
    const overlay = host.querySelector("[data-split-drop-overlay]");
    if (!overlay) throw new Error("未挂载分屏遮罩");
    mockBox(overlay, { left: 0, top: 0, width: 200, height: 200 });

    dispatchDrag(overlay, "dragover", { clientX: 100, clientY: 10 });
    expect(host.textContent).toContain("上方分屏");

    dispatchDrag(overlay, "dragover", { clientX: 100, clientY: 190 });
    expect(host.textContent).toContain("下方分屏");

    dispatchDrag(overlay, "dragover", { clientX: 10, clientY: 100 });
    expect(host.textContent).toContain("左侧分屏");

    dispatchDrag(overlay, "dragover", { clientX: 190, clientY: 100 });
    expect(host.textContent).toContain("右侧分屏");

    dispatchDrag(overlay, "dragover", { clientX: 100, clientY: 100 });
    expect(host.textContent).toContain("替换此窗格");

    // 如果包含 Files MIME（外部文件拖入），遮罩不拦截也不触发
    const filesDropEvent = dispatchDrag(overlay, "drop", {
      clientX: 190,
      clientY: 100,
      types: ["Files"],
    });
    expect(filesDropEvent.defaultPrevented).toBe(false);
    expect(onDropOnPane).not.toHaveBeenCalled();

    // 合法会话拖放
    const chatDropEvent = dispatchDrag(overlay, "drop", {
      clientX: 190,
      clientY: 100,
      types: [CHAT_DRAG_MIME],
    });
    expect(chatDropEvent.defaultPrevented).toBe(true);
    expect(onDropOnPane).toHaveBeenCalledWith("p1", "right");
    expect(onEndDrag).toHaveBeenCalledTimes(1);

    // 把已在某窗格打开的会话拖回它自己所在窗格时，不显示误导分屏遮罩
    const sameSessionDrag: ChatDragPayload = {
      kind: "sidebar-session",
      session: { sessionId: "s1", cwd: "/repo/a" },
      info: { sessionId: "s1", cwd: "/repo/a", title: "会话 1", updatedAt: null },
      title: "会话 1",
    };
    const { host: sameHost } = await renderSplitView({
      workspace: splitPane(ws, "p1", "right", sessionPane("p2", "s2"), "sp1"),
      draggingPayload: sameSessionDrag,
      canSplitDrag: true,
    });
    expect(sameHost.querySelector('[data-pane-id="p1"] [data-split-drop-overlay]')).toBeNull();
    expect(sameHost.querySelector('[data-pane-id="p2"] [data-split-drop-overlay]')).not.toBeNull();
  });

  it("满 4 屏时从左侧拖入会提示已达上限替换，而拖动窗格自身顶栏只互换其他窗格", async () => {
    let ws = createInitialWorkspace(sessionPane("p1", "s1"));
    ws = splitPane(ws, "p1", "right", sessionPane("p2", "s2"), "sp1");

    const onDropOnPane = vi.fn();
    const paneDrag: ChatDragPayload = { kind: "pane", paneId: "p1", title: "会话 s1" };
    const { host } = await renderSplitView({
      workspace: ws,
      draggingPayload: paneDrag,
      canSplitDrag: true,
      onDropOnPane,
    });

    // p1 自身不挂载遮罩，p2 挂载遮罩
    expect(host.querySelector('[data-pane-id="p1"] [data-split-drop-overlay]')).toBeNull();
    const p2Overlay = host.querySelector('[data-pane-id="p2"] [data-split-drop-overlay]');
    if (!p2Overlay) throw new Error("p2 应挂载拖拽遮罩");
    mockBox(p2Overlay, { left: 0, top: 0, width: 200, height: 200 });

    dispatchDrag(p2Overlay, "dragover", { clientX: 100, clientY: 100 });
    expect(host.textContent).toContain("互换位置");
    dispatchDrag(p2Overlay, "drop", { clientX: 100, clientY: 100 });
    expect(onDropOnPane).toHaveBeenCalledWith("p2", "center");

    // 已达上限且从左侧拖新会话时强制显示替换提示
    const { createRoot } = await import("react-dom/client");
    const host2 = document.createElement("div");
    document.body.append(host2);
    const root2 = createRoot(host2);
    const onPluginDrop = vi.fn();
    const sidebarDrag: ChatDragPayload = {
      kind: "sidebar-new-chat",
      project: null,
      title: "新聊天",
    };
    await act(async () => {
      root2.render(
        <div className="relative h-[400px] w-[400px]">
          <PluginsDropOverlay
            draggingPayload={sidebarDrag}
            canSplitDrag={false}
            onDrop={onPluginDrop}
            onEndDrag={vi.fn()}
          />
        </div>,
      );
    });
    cleanups.push(() => {
      act(() => root2.unmount());
      host2.remove();
    });
    const pluginOverlay = host2.querySelector("[data-split-drop-overlay]");
    if (!pluginOverlay) throw new Error("PluginsDropOverlay 未渲染");
    mockBox(pluginOverlay, { left: 0, top: 0, width: 200, height: 200 });
    dispatchDrag(pluginOverlay, "dragover", { clientX: 10, clientY: 100 });
    expect(host2.textContent).toContain("已达 4 屏上限 · 替换此窗格");
    dispatchDrag(pluginOverlay, "drop", { clientX: 10, clientY: 100 });
    expect(onPluginDrop).toHaveBeenCalledWith("center");
  });
});
