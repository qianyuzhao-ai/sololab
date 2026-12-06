// @vitest-environment jsdom
import type { AgentApi, DesktopApi, GitBranchesInfo, SessionModeState } from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ContentWidthButton } from "../src/components/content-width-button.tsx";
import { TooltipProvider } from "../src/components/ui/tooltip.tsx";
import {
  CONTENT_WIDTH_OPTIONS,
  type ContentWidth,
  codingContentWidthClass,
  setPreferences,
} from "../src/lib/preferences.ts";
import { CodingMain } from "../src/pages/coding/coding-main.tsx";
import { NotePaneLayout } from "../src/pages/notes/note-pane-layout.tsx";

const PROJECT_PATH = "/Users/hugo/Developer/sololab";

const BRANCHES_INFO: GitBranchesInfo = {
  isGitRepo: true,
  current: "feat/content-width",
  detached: false,
  unborn: false,
  branches: [{ name: "feat/content-width", current: true }],
  remoteBranches: [],
};

const MODES: SessionModeState = {
  currentModeId: "auto",
  availableModes: [{ id: "auto", name: "Auto" }],
};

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

  const mockDesktop = {
    app: {
      setTheme: vi.fn(async () => {}),
    },
    files: {
      gitListBranches: vi.fn(async (): Promise<GitBranchesInfo> => BRANCHES_INFO),
      gitSwitchBranch: vi.fn(async () => ({ branch: "dev" })),
      gitCreateBranch: vi.fn(async () => ({ branch: "feat/new" })),
    },
    pages: {
      tree: vi.fn(async () => []),
      search: vi.fn(async () => []),
      onEvent: vi.fn(() => () => {}),
    },
    usage: {
      summary: vi.fn(async () => ({ daily: [] })),
      onEvent: vi.fn(() => () => {}),
    },
    voice: {
      cancel: vi.fn(async () => {}),
      cancelStream: vi.fn(async () => {}),
    },
  } as unknown as DesktopApi;

  if (typeof window !== "undefined") {
    window.sololab = mockDesktop;
  }

  return {
    navigateMock: vi.fn(),
    mockDesktop,
  };
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => hoisted.navigateMock,
}));

vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: true,
  desktop: () => hoisted.mockDesktop,
}));

function createStubAgentApi(): AgentApi {
  return {
    setConfigOption: vi.fn(async () => ({ configOptions: [] })),
    setMode: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
  } as unknown as AgentApi;
}

function createCodingMainProps(): Parameters<typeof CodingMain>[0] {
  return {
    api: createStubAgentApi(),
    agentName: "Antigravity CLI",
    agentOptions: [{ id: "agy", name: "Antigravity CLI" }],
    selectedAgentId: "agy",
    project: PROJECT_PATH,
    projectMenuDisabled: false,
    projects: [PROJECT_PATH],
    onSelectProject: vi.fn(),
    onChooseProject: vi.fn(),
    draftConfigOptions: [],
    draftModes: MODES,
    approvals: [],
    onRespondPermission: vi.fn(async () => {}),
    queuedPrompts: [],
    onQueuePrompt: vi.fn(),
    onSteerPrompt: vi.fn(async () => {}),
    onStartEditQueuedPrompt: vi.fn(() => true),
    onUpdateQueuedPrompt: vi.fn(() => true),
    onCancelEditQueuedPrompt: vi.fn(),
    onSteerQueuedPrompt: vi.fn(async () => {}),
    onRemoveQueuedPrompt: vi.fn(),
    onRetryQueuedPrompt: vi.fn(),
    onSendPrompt: vi.fn(async () => true),
    onConfigOptionsUpdated: vi.fn(),
    onModeUpdated: vi.fn(),
    onAuthRequired: vi.fn(),
    onSlashAction: vi.fn(async () => {}),
    canCreateDraft: true,
  };
}

async function flushUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
}

describe("内容宽度四档切换", () => {
  let host: HTMLDivElement;
  let root: Root | null = null;
  let queryClient: QueryClient;

  beforeAll(() => {
    if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    }
    if (typeof Range !== "undefined" && !Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () =>
        ({
          bottom: 0,
          height: 0,
          left: 0,
          right: 0,
          top: 0,
          width: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }
  });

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
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = vi.fn();
    }
    setPreferences({ codingContentWidth: "720", notesContentWidth: "720" });
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    queryClient.clear();
    host.remove();
    vi.unstubAllGlobals();
  });

  it("ContentWidthButton 展示当前档位并在 tooltip 模式省略原生 title", () => {
    act(() => {
      root = createRoot(host);
      root.render(
        <TooltipProvider>
          <ContentWidthButton value="720" onChange={vi.fn()} menuLabel="笔记正文宽度" />
          <ContentWidthButton
            value="960"
            onChange={vi.fn()}
            menuLabel="Coding 内容宽度"
            size="icon"
            tooltip
          />
        </TooltipProvider>,
      );
    });

    const notesButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="笔记正文宽度（当前：标准 · 720px）"]',
    );
    const codingButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Coding 内容宽度（当前：宽屏 · 960px）"]',
    );

    expect(notesButton).not.toBeNull();
    expect(notesButton?.getAttribute("title")).toBe("笔记正文宽度（当前：标准 · 720px）");
    expect(codingButton).not.toBeNull();
    expect(codingButton?.hasAttribute("title")).toBe(false);
  });

  it("Coding 消息区与输入框在四个档位下始终严格同宽", async () => {
    act(() => {
      root = createRoot(host);
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingMain {...createCodingMainProps()} />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    for (const option of CONTENT_WIDTH_OPTIONS) {
      await act(async () => {
        setPreferences({ codingContentWidth: option.value as ContentWidth });
      });

      const expectedClass = codingContentWidthClass(option.value);
      const scrollerContent = host.querySelector<HTMLElement>(
        '[data-slot="message-scroller-content"]',
      );
      const footerInner = host.querySelector<HTMLElement>("footer > div");
      const composerColumn = footerInner?.lastElementChild as HTMLElement | null;

      expect(scrollerContent?.className).toContain(expectedClass);
      expect(footerInner?.className).toContain(expectedClass);
      expect(composerColumn?.className).toContain("w-full");
      expect(composerColumn?.className).not.toContain("max-w-180");
    }
  });

  it("NotePaneLayout 传入宽度配置时在顶栏渲染快捷切换按钮", () => {
    act(() => {
      root = createRoot(host);
      root.render(
        <NotePaneLayout
          trail={[{ id: "note-1", title: "测试笔记" }]}
          onSelect={vi.fn()}
          headings={[]}
          onNavigate={vi.fn()}
          contentWidth="1200"
          onContentWidthChange={vi.fn()}
        >
          <div>正文</div>
        </NotePaneLayout>,
      );
    });

    const widthButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="笔记正文宽度（当前：超宽 · 1200px）"]',
    );
    expect(widthButton).not.toBeNull();

    act(() => {
      root?.render(
        <NotePaneLayout
          trail={[{ id: "note-1", title: "测试笔记" }]}
          onSelect={vi.fn()}
          headings={[]}
          onNavigate={vi.fn()}
        >
          <div>正文</div>
        </NotePaneLayout>,
      );
    });
    expect(host.querySelector('button[aria-label^="笔记正文宽度"]')).toBeNull();
  });

  it("tooltip 模式下打开 ContentWidthButton 菜单并选择档位会触发 onChange", async () => {
    const onChange = vi.fn();
    act(() => {
      root = createRoot(host);
      root.render(
        <TooltipProvider>
          <ContentWidthButton
            value="720"
            onChange={onChange}
            menuLabel="Coding 内容宽度"
            size="icon"
            tooltip
          />
        </TooltipProvider>,
      );
    });

    const button = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Coding 内容宽度（当前：标准 · 720px）"]',
    );
    expect(button).not.toBeNull();

    await act(async () => {
      button?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    await flushUi();

    const fullOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ).find((item) => item.textContent?.includes("Full"));
    expect(fullOption).toBeDefined();

    await act(async () => {
      fullOption?.click();
    });

    expect(onChange).toHaveBeenCalledWith("full");
  });
});
