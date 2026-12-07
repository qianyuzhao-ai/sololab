// @vitest-environment jsdom
import type {
  AgentApi,
  DesktopApi,
  GitBranchesInfo,
  GitRepoOverview,
  SessionModeState,
} from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionState } from "../src/lib/coding/session-reducer.ts";
import { CodingMain } from "../src/pages/coding/coding-main.tsx";
import { CodingSessionPanel } from "../src/pages/coding/coding-session-panel.tsx";

const PROJECT_PATH = "/Users/hugo/Developer/sololab";

const BRANCHES_INFO: GitBranchesInfo = {
  isGitRepo: true,
  current: "feat/git-branch-picker",
  detached: false,
  unborn: false,
  branches: [
    { name: "feat/git-branch-picker", current: true },
    { name: "dev", current: false },
  ],
  remoteBranches: [],
};

const OVERVIEW_INFO: GitRepoOverview = {
  isGitRepo: true,
  unborn: false,
  detached: false,
  currentBranch: "feat/git-branch-picker",
  headSha: "sha-2",
  headShort: "2222222",
  localBranches: [
    {
      fullRef: "refs/heads/feat/git-branch-picker",
      name: "feat/git-branch-picker",
      kind: "local",
      sha: "sha-2",
      current: true,
      upstream: "origin/feat/git-branch-picker",
      ahead: 1,
    },
    {
      fullRef: "refs/heads/dev",
      name: "dev",
      kind: "local",
      sha: "sha-1",
      upstream: "origin/dev",
      behind: 2,
    },
  ],
  remoteBranches: [
    {
      fullRef: "refs/remotes/origin/main",
      name: "origin/main",
      kind: "remote",
      remote: "origin",
      shortName: "main",
      sha: "sha-1",
    },
  ],
  tags: [],
  uncommittedCount: 3,
  remotes: ["origin"],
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

  const navigateMock = vi.fn();
  const gitListBranchesMock = vi.fn(async (): Promise<GitBranchesInfo> => BRANCHES_INFO);
  const gitOverviewMock = vi.fn(async (): Promise<GitRepoOverview> => OVERVIEW_INFO);
  const gitSwitchBranchMock = vi.fn(async () => ({ branch: "dev" }));
  const gitCreateBranchMock = vi.fn(async () => ({ branch: "feat/new" }));
  const gitCreateWorktreeMock = vi.fn(
    async (_cwd: string, input: { path: string; branch: string }) => ({
      message: `已创建工作树「${input.branch}」`,
      branch: input.branch,
      path: input.path,
    }),
  );
  const gitPullMock = vi.fn(async () => ({ message: "已更新" }));
  const gitPushMock = vi.fn(async () => ({ message: "已推送" }));
  const gitUpdateBranchMock = vi.fn(async () => ({ message: "已更新分支" }));
  const gitDeleteBranchMock = vi.fn(async () => ({ message: "已删除分支" }));
  const mockDesktop = {
    agent: {
      pickFolder: vi.fn(async () => "/Users/hugo/Developer"),
    },
    app: {
      setTheme: vi.fn(async () => {}),
    },
    files: {
      gitListBranches: gitListBranchesMock,
      gitOverview: gitOverviewMock,
      gitSwitchBranch: gitSwitchBranchMock,
      gitCreateBranch: gitCreateBranchMock,
      gitCreateWorktree: gitCreateWorktreeMock,
      gitPull: gitPullMock,
      gitPush: gitPushMock,
      gitUpdateBranch: gitUpdateBranchMock,
      gitDeleteBranch: gitDeleteBranchMock,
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
    navigateMock,
    gitListBranchesMock,
    gitOverviewMock,
    gitSwitchBranchMock,
    gitCreateWorktreeMock,
    gitPushMock,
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

function createCodingMainProps(
  overrides: Partial<Parameters<typeof CodingMain>[0]> = {},
): Parameters<typeof CodingMain>[0] {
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
    ...overrides,
  };
}

async function flushUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
}

describe("Coding 目录与分支展示位置", () => {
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
    hoisted.gitListBranchesMock.mockClear();
    hoisted.gitOverviewMock.mockClear();
    hoisted.gitSwitchBranchMock.mockClear();
    hoisted.gitCreateWorktreeMock.mockClear();
    hoisted.gitPushMock.mockClear();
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

  it("新聊天页面只在输入框上方显示目录和分支，下方保留 Agent/模式/用量", async () => {
    act(() => {
      root = createRoot(host);
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingMain {...createCodingMainProps({ sessionId: undefined, canCreateDraft: true })} />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    const workspaceBar = host.querySelector<HTMLElement>('[aria-label="新聊天工作区"]');
    const projectButton = host.querySelector<HTMLButtonElement>('[aria-label="聊天项目，sololab"]');
    const branchButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="Git 分支，当前 feat/git-branch-picker"]',
    );
    const composer = host.querySelector<HTMLElement>('[aria-label="消息输入"]');
    const agentButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="Agent，当前 Antigravity CLI"]',
    );
    const modeButton = host.querySelector<HTMLButtonElement>('[aria-label="模式，Auto"]');
    const contextButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="上下文用量暂无数据"]',
    );

    expect(workspaceBar).not.toBeNull();
    expect(projectButton).not.toBeNull();
    expect(branchButton).not.toBeNull();
    expect(composer).not.toBeNull();
    expect(agentButton).not.toBeNull();
    expect(modeButton).not.toBeNull();
    expect(contextButton).not.toBeNull();

    expect(workspaceBar?.contains(projectButton)).toBe(true);
    expect(workspaceBar?.contains(branchButton)).toBe(true);
    expect(
      (projectButton?.compareDocumentPosition(composer as Node) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      (branchButton?.compareDocumentPosition(composer as Node) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      (composer?.compareDocumentPosition(agentButton as Node) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      (composer?.compareDocumentPosition(modeButton as Node) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      (composer?.compareDocumentPosition(contextButton as Node) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("进入聊天后输入框上下都不再显示目录和分支", async () => {
    const sessionState = createSessionState({ hydrated: true, modes: MODES });
    act(() => {
      root = createRoot(host);
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingMain
            {...createCodingMainProps({
              sessionId: "sess-1",
              canCreateDraft: false,
              sessionState,
            })}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(host.querySelector('[aria-label="新聊天工作区"]')).toBeNull();
    expect(host.querySelector('[aria-label^="聊天项目"]')).toBeNull();
    expect(host.querySelector('[aria-label^="Git 分支"]')).toBeNull();
    expect(host.querySelector('[aria-label="消息输入"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Agent，当前 Antigravity CLI"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="模式，Auto"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="上下文用量暂无数据"]')).not.toBeNull();
  });

  it("会话面板在环境区展示目录和可交互分支，并在回复中禁用分支切换", async () => {
    const idleState = createSessionState({ hydrated: true });
    act(() => {
      root = createRoot(host);
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingSessionPanel
            project={PROJECT_PATH}
            sessionId="sess-1"
            agentName="Antigravity CLI"
            sessionState={idleState}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    const envSection = host.querySelector<HTMLElement>('[aria-label="环境"]');
    expect(envSection?.textContent).toContain("sololab");
    expect(envSection?.textContent).toContain("~/Developer");

    const branchButton = envSection?.querySelector<HTMLButtonElement>(
      '[aria-label="Git 分支，当前 feat/git-branch-picker"]',
    );
    expect(branchButton).not.toBeNull();
    expect(branchButton?.disabled).toBe(false);

    const runningState = {
      ...idleState,
      turns: [{ id: "turn-1", status: "inProgress" as const, items: [] }],
    };
    act(() => {
      root?.render(
        <QueryClientProvider client={queryClient}>
          <CodingSessionPanel
            project={PROJECT_PATH}
            sessionId="sess-1"
            agentName="Antigravity CLI"
            sessionState={runningState}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    const disabledBranchButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="Git 分支，当前 feat/git-branch-picker"]',
    );
    expect(disabledBranchButton?.disabled).toBe(true);
    expect(disabledBranchButton?.title).toBe("模型回复中，暂不可切换分支");
  });

  it("进行中的工具区分当前轮停止与后台任务的让 Agent 停止和标为已结束", async () => {
    const onCancelTurn = vi.fn();
    const onAskAgentStopTool = vi.fn();
    const onDismissTool = vi.fn();
    const state = {
      ...createSessionState({ hydrated: true }),
      turns: [
        {
          id: "turn-bg",
          status: "completed" as const,
          items: [
            {
              id: "tool-bg",
              type: "toolCall" as const,
              toolCallId: "bg-1",
              title: "pnpm storybook",
              kind: "execute" as const,
              status: "in_progress" as const,
              content: [],
              locations: [],
            },
          ],
        },
        {
          id: "turn-now",
          status: "inProgress" as const,
          items: [
            {
              id: "tool-now",
              type: "toolCall" as const,
              toolCallId: "now-1",
              title: "pnpm test",
              kind: "execute" as const,
              status: "in_progress" as const,
              content: [],
              locations: [],
            },
          ],
        },
      ],
    };

    act(() => {
      root = createRoot(host);
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingSessionPanel
            project={PROJECT_PATH}
            sessionId="sess-1"
            agentName="Antigravity CLI"
            sessionState={state}
            onCancelTurn={onCancelTurn}
            onAskAgentStopTool={onAskAgentStopTool}
            onDismissTool={onDismissTool}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    const stopCurrent = host.querySelector<HTMLButtonElement>('[aria-label="停止 pnpm test"]');
    expect(stopCurrent).not.toBeNull();
    act(() => {
      stopCurrent?.click();
    });
    expect(onCancelTurn).toHaveBeenCalledTimes(1);

    // 当前有活跃轮次时，后台任务的「让 Agent 停止」暂时禁用，但「标为已结束」仍可用。
    const askStopWhileBusy = host.querySelector<HTMLButtonElement>(
      '[aria-label="让 Agent 停止 pnpm storybook"]',
    );
    expect(askStopWhileBusy?.disabled).toBe(true);

    const dismissBg = host.querySelector<HTMLButtonElement>(
      '[aria-label="标为已结束 pnpm storybook"]',
    );
    expect(dismissBg).not.toBeNull();
    act(() => {
      dismissBg?.click();
    });
    expect(onDismissTool).toHaveBeenCalledWith("bg-1");

    // 活跃轮次结束后，后台任务的「让 Agent 停止」可用并触发回调。
    act(() => {
      root?.render(
        <QueryClientProvider client={queryClient}>
          <CodingSessionPanel
            project={PROJECT_PATH}
            sessionId="sess-1"
            agentName="Antigravity CLI"
            sessionState={{ ...state, turns: state.turns.slice(0, 1) }}
            onCancelTurn={onCancelTurn}
            onAskAgentStopTool={onAskAgentStopTool}
            onDismissTool={onDismissTool}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    const askStopIdle = host.querySelector<HTMLButtonElement>(
      '[aria-label="让 Agent 停止 pnpm storybook"]',
    );
    expect(askStopIdle?.disabled).toBe(false);
    act(() => {
      askStopIdle?.click();
    });
    expect(onAskAgentStopTool).toHaveBeenCalledTimes(1);
    expect(onAskAgentStopTool.mock.calls[0]?.[0]).toMatchObject({ toolCallId: "bg-1" });
  });

  it("分支按钮展开 Git 操作面板（不含最近与签出标记或修订），支持提交入口、新建工作树与分支子菜单", async () => {
    const onOpenGitCommit = vi.fn();
    const onOpenWorktreeProject = vi.fn();
    act(() => {
      root = createRoot(host);
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingMain
            {...createCodingMainProps({
              sessionId: undefined,
              canCreateDraft: true,
              onOpenGitCommit,
              onOpenWorktreeProject,
            })}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    const branchButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="Git 分支，当前 feat/git-branch-picker"]',
    );
    expect(branchButton).not.toBeNull();

    // 打开分支操作面板
    await act(async () => {
      branchButton?.click();
    });
    await flushUi();
    await flushUi();

    const popover = document.body.querySelector<HTMLElement>('[aria-label="Git 分支操作台"]');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain("更新项目…");
    expect(popover?.textContent).toContain("提交…");
    expect(popover?.textContent).toContain("推送…");
    expect(popover?.textContent).toContain("新建分支…");
    expect(popover?.textContent).toContain("新建工作树…");
    expect(popover?.textContent).toContain("本地");
    expect(popover?.textContent).toContain("远程");
    expect(popover?.textContent).not.toContain("最近");
    expect(popover?.textContent).not.toContain("签出标记或修订");

    // 点击分支行展开子菜单并切换到 dev
    const devBranchBtn = Array.from(popover?.querySelectorAll("button") ?? []).find(
      (btn) => btn.textContent?.includes("dev") && btn.textContent?.includes("origin/dev"),
    );
    expect(devBranchBtn).toBeDefined();
    await act(async () => {
      devBranchBtn?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    await flushUi();

    const switchItem = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(
      (item) => item.textContent?.includes("切换到此分支"),
    ) as HTMLElement | undefined;
    expect(switchItem).toBeDefined();
    await act(async () => {
      switchItem?.click();
    });
    await flushUi();
    expect(hoisted.gitSwitchBranchMock).toHaveBeenCalledWith(PROJECT_PATH, {
      kind: "local",
      name: "dev",
    });

    // 重新打开面板测试「提交…」和「新建工作树…」
    await act(async () => {
      branchButton?.click();
    });
    await flushUi();

    const commitBtn = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('[aria-label="Git 分支操作台"] button'),
    ).find((btn) => btn.textContent?.includes("提交…"));
    await act(async () => {
      commitBtn?.click();
    });
    await flushUi();
    expect(onOpenGitCommit).toHaveBeenCalledTimes(1);

    // 再次打开点「新建工作树…」并提交表单
    await act(async () => {
      branchButton?.click();
    });
    await flushUi();

    const newWtBtn = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('[aria-label="Git 分支操作台"] button'),
    ).find((btn) => btn.textContent?.includes("新建工作树…"));
    await act(async () => {
      newWtBtn?.click();
    });
    await flushUi();

    const wtBranchInput = document.body.querySelector<HTMLInputElement>(
      'input[placeholder="feat/parallel-task"]',
    );
    expect(wtBranchInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(wtBranchInput, "feat/wt-ui");
      wtBranchInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flushUi();

    const submitWtBtn = Array.from(document.body.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "创建工作树",
    );
    await act(async () => {
      submitWtBtn?.click();
    });
    await flushUi();

    expect(hoisted.gitCreateWorktreeMock).toHaveBeenCalledWith(PROJECT_PATH, {
      path: "/Users/hugo/Developer/sololab-feat-wt-ui",
      branch: "feat/wt-ui",
      createBranch: true,
    });
    expect(onOpenWorktreeProject).toHaveBeenCalledWith("/Users/hugo/Developer/sololab-feat-wt-ui");
  });

  it("hideTurnNav 为 true 时隐藏聊天左侧消息轮次导航", async () => {
    const sessionState = {
      ...createSessionState({ hydrated: true, modes: MODES }),
      turns: [
        {
          id: "turn-1",
          status: "completed" as const,
          items: [
            {
              id: "user-1",
              type: "userMessage" as const,
              blocks: [{ type: "text" as const, text: "检查右侧栏全屏时的导航点显示" }],
            },
            {
              id: "agent-1",
              type: "agentMessage" as const,
              text: "已检查",
              blocks: [],
            },
          ],
        },
      ],
    };

    act(() => {
      root = createRoot(host);
      root.render(
        <QueryClientProvider client={queryClient}>
          <CodingMain
            {...createCodingMainProps({
              sessionId: "sess-1",
              canCreateDraft: false,
              sessionState,
            })}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(host.querySelector('nav[aria-label="消息轮次导航"]')).not.toBeNull();

    act(() => {
      root?.render(
        <QueryClientProvider client={queryClient}>
          <CodingMain
            {...createCodingMainProps({
              sessionId: "sess-1",
              canCreateDraft: false,
              sessionState,
              hideTurnNav: true,
            })}
          />
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(host.querySelector('nav[aria-label="消息轮次导航"]')).toBeNull();
  });
});
