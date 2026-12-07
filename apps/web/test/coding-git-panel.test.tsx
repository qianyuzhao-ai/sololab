// @vitest-environment jsdom
import type {
  DesktopApi,
  GitChangedFile,
  GitCommitDetail,
  GitFileDiffResult,
  GitFileDiffTarget,
  GitLogQuery,
  GitLogResult,
  GitRepoOverview,
} from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodingGitPanel } from "../src/pages/coding/coding-git-panel.tsx";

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

  const overview: GitRepoOverview = {
    isGitRepo: true,
    unborn: false,
    detached: false,
    currentBranch: "feat/my-branch",
    headSha: "sha-2",
    headShort: "2222222",
    localBranches: [
      {
        fullRef: "refs/heads/feat/my-branch",
        name: "feat/my-branch",
        kind: "local",
        sha: "sha-2",
        current: true,
      },
      {
        fullRef: "refs/heads/main",
        name: "main",
        kind: "local",
        sha: "sha-1",
        upstream: "origin/main",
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
    tags: [
      {
        fullRef: "refs/tags/v2.1.0",
        name: "v2.1.0",
        kind: "tag",
        sha: "sha-1",
      },
    ],
    uncommittedCount: 0,
  };

  const commitsAll: GitLogResult = {
    commits: [
      {
        sha: "sha-2",
        shortSha: "2222222",
        parents: ["sha-1"],
        subject: "feat: 添加 Git 面板主界面",
        authorName: "QianYu",
        authorEmail: "qianyu@example.com",
        timestamp: 1796545817,
      },
      {
        sha: "sha-1",
        shortSha: "1111111",
        parents: [],
        subject: "docs: 初始文档说明",
        authorName: "QianYu",
        authorEmail: "qianyu@example.com",
        timestamp: 1796503326,
      },
    ],
    hasMore: false,
  };

  const commitsMain: GitLogResult = {
    commits: commitsAll.commits.slice(1, 2),
    hasMore: false,
  };

  const detailBySha: Record<string, GitCommitDetail> = {
    "sha-2": {
      sha: "sha-2",
      shortSha: "2222222",
      parents: ["sha-1"],
      subject: "feat: 添加 Git 面板主界面",
      body: "支持三栏查看分支与提交记录树。",
      authorName: "QianYu",
      authorEmail: "qianyu@example.com",
      timestamp: 1796545817,
      branches: ["feat/my-branch"],
      files: [
        {
          path: "apps/web/src/git-panel.tsx",
          status: "A",
          additions: 12,
          deletions: 0,
          binary: false,
        },
        {
          path: "README.md",
          status: "M",
          additions: 2,
          deletions: 1,
          binary: false,
        },
      ],
    },
    "sha-1": {
      sha: "sha-1",
      shortSha: "1111111",
      parents: [],
      subject: "docs: 初始文档说明",
      body: "",
      authorName: "QianYu",
      authorEmail: "qianyu@example.com",
      timestamp: 1796503326,
      branches: ["main", "feat/my-branch"],
      files: [
        {
          path: "README.md",
          status: "A",
          additions: 1,
          deletions: 0,
          binary: false,
        },
      ],
    },
  };

  const diffByPath: Record<string, GitFileDiffResult> = {
    "apps/web/src/git-panel.tsx": {
      path: "apps/web/src/git-panel.tsx",
      binary: false,
      patch: [
        "diff --git a/apps/web/src/git-panel.tsx b/apps/web/src/git-panel.tsx",
        "--- /dev/null",
        "+++ b/apps/web/src/git-panel.tsx",
        "@@ -0,0 +1,2 @@",
        "+export function GitPanel() {",
        "+  return null;",
        "+}",
      ].join("\n"),
    },
    "README.md": {
      path: "README.md",
      binary: false,
      patch: [
        "diff --git a/README.md b/README.md",
        "--- a/README.md",
        "+++ b/README.md",
        "@@ -1 +1,2 @@",
        " # SoloLab",
        "+Updated readme line",
      ].join("\n"),
    },
  };

  const filesApi = {
    gitOverview: vi.fn(async () => overview),
    gitLog: vi.fn(async (_cwd: string, query?: GitLogQuery) =>
      query?.ref === "refs/heads/main" ? commitsMain : commitsAll,
    ),
    gitCommitDetail: vi.fn(async (_cwd: string, sha: string) => {
      const detail = detailBySha[sha];
      if (!detail) throw new Error(`Missing commit detail for ${sha}`);
      return detail;
    }),
    gitUncommittedFiles: vi.fn(async (): Promise<GitChangedFile[]> => []),
    gitFileDiff: vi.fn(async (_cwd: string, target: GitFileDiffTarget) => {
      const diff = diffByPath[target.path];
      if (!diff) throw new Error(`Missing diff for ${target.path}`);
      return diff;
    }),
    gitSwitchBranch: vi.fn(async () => ({ branch: "main" })),
    gitCreateBranch: vi.fn(async (_cwd: string, input: { name: string }) => ({
      branch: input.name,
    })),
    gitFetch: vi.fn(async () => ({ message: "已从远端获取全部最新引用" })),
    gitPull: vi.fn(async () => ({ message: "已拉取并更新分支「feat/my-branch」" })),
    gitPush: vi.fn(async () => ({ message: "已将分支「feat/my-branch」推送到 origin" })),
    gitUpdateBranch: vi.fn(async (_cwd: string, input: { name: string }) => ({
      message: `已快进更新分支「${input.name}」`,
    })),
    gitDeleteBranch: vi.fn(async (_cwd: string, input: { name: string }) => ({
      message: `已删除本地分支「${input.name}」`,
    })),
    gitRenameBranch: vi.fn(async (_cwd: string, input: { newName: string }) => ({
      message: `已重命名为「${input.newName}」`,
    })),
    gitMerge: vi.fn(async () => ({ message: "已合并到当前分支" })),
    gitRebase: vi.fn(async () => ({ message: "已变基" })),
    gitOperation: vi.fn(async () => ({ message: "操作已完成" })),
    gitStage: vi.fn(async () => ({ message: "已暂存" })),
    gitUnstage: vi.fn(async () => ({ message: "已取消暂存" })),
    gitDiscard: vi.fn(async () => ({ message: "已丢弃改动" })),
    gitCommit: vi.fn(async () => ({ message: "已创建提交" })),
    gitCommitAction: vi.fn(async () => ({ message: "提交操作完成" })),
    gitTagAction: vi.fn(async () => ({ message: "标签操作完成" })),
    gitStashAction: vi.fn(async () => ({ message: "储藏操作完成" })),
    watch: vi.fn(async () => {}),
    unwatch: vi.fn(async () => {}),
    onChanged: vi.fn(() => () => {}),
  };

  const mockDesktop = {
    files: filesApi,
  } as unknown as DesktopApi;

  return {
    baseOverview: overview,
    filesApi,
    mockDesktop,
  };
});

vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: true,
  desktop: () => hoisted.mockDesktop,
}));

vi.mock("../src/hooks/use-highlighted-code.ts", () => ({
  useHighlightedCode: (code: string) => code.split("\n"),
}));

async function flushUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function waitForContent(getText: () => string | null | undefined, expected: string) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (getText()?.includes(expected)) return;
    await flushUi();
  }
}

describe("CodingGitPanel 完整交互", () => {
  let host: HTMLDivElement;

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
    localStorage.removeItem("sololab.coding.git-panel");
    Object.values(hoisted.filesApi).forEach((fn) => {
      if ("mockClear" in fn && typeof fn.mockClear === "function") fn.mockClear();
    });
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    host.remove();
    vi.unstubAllGlobals();
  });

  it("展示分支与提交记录树，支持点选提交看文件列表、点击单文件看 Diff 并按 Esc 返回", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingGitPanel
              project="/repo/sololab"
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await flushUi();
      await flushUi();

      // 左侧分支树展示本地、远程与标签
      const branchNav = host.querySelector('nav[aria-label="分支与标签"]');
      expect(branchNav?.textContent).toContain("feat/my-branch");
      expect(branchNav?.textContent).toContain("origin");
      expect(branchNav?.textContent).toContain("v2.1.0");

      // 提交记录树默认选中最新提交并加载文件列表与详情
      await waitForContent(() => host.textContent, "2 个文件");
      expect(host.textContent).toContain("feat: 添加 Git 面板主界面");
      expect(host.textContent).toContain("docs: 初始文档说明");
      expect(host.textContent).toContain("2 个文件");
      expect(host.textContent).toContain("git-panel.tsx");
      expect(host.textContent).toContain("README.md");

      // 点击左侧 main 分支过滤提交记录
      const mainBranchBtn = Array.from(branchNav?.querySelectorAll("button") ?? []).find(
        (btn) => btn.textContent?.trim() === "main",
      );
      expect(mainBranchBtn).toBeDefined();
      await act(async () => {
        mainBranchBtn?.click();
      });
      await flushUi();
      await flushUi();
      expect(hoisted.filesApi.gitLog).toHaveBeenCalledWith(
        "/repo/sololab",
        expect.objectContaining({ ref: "refs/heads/main" }),
      );

      // 点击切回全部分支
      const allBtn = Array.from(branchNav?.querySelectorAll("button") ?? []).find((btn) =>
        btn.textContent?.includes("全部分支"),
      );
      await act(async () => {
        allBtn?.click();
      });
      await flushUi();
      await flushUi();

      // 点击提交列表里的第二条提交（sha-1）
      const secondCommitBtn = Array.from(host.querySelectorAll('[role="option"]')).find((btn) =>
        btn.textContent?.includes("docs: 初始文档说明"),
      ) as HTMLButtonElement | undefined;
      expect(secondCommitBtn).toBeDefined();
      await act(async () => {
        secondCommitBtn?.click();
      });
      await flushUi();
      await flushUi();
      expect(hoisted.filesApi.gitCommitDetail).toHaveBeenCalledWith("/repo/sololab", "sha-1");

      // 切回第一条提交（sha-2），然后点击单文件进入 Diff 视图
      const firstCommitBtn = Array.from(host.querySelectorAll('[role="option"]')).find((btn) =>
        btn.textContent?.includes("feat: 添加 Git 面板主界面"),
      ) as HTMLButtonElement | undefined;
      await act(async () => {
        firstCommitBtn?.click();
      });
      await flushUi();
      await flushUi();

      const fileBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
        btn.textContent?.includes("git-panel.tsx"),
      );
      expect(fileBtn).toBeDefined();
      await act(async () => {
        fileBtn?.click();
      });
      await flushUi();
      await flushUi();

      // 进入单文件 Diff 视图并展示改动代码行
      await waitForContent(() => host.textContent, "export function GitPanel()");
      const diffSection = host.querySelector('section[aria-label="单文件 Diff 视图"]');
      expect(diffSection).not.toBeNull();
      expect(diffSection?.textContent).toContain("export function GitPanel()");
      expect(hoisted.filesApi.gitFileDiff).toHaveBeenCalledWith(
        "/repo/sololab",
        expect.objectContaining({
          kind: "commit",
          sha: "sha-2",
          path: "apps/web/src/git-panel.tsx",
        }),
      );

      // 在单文件 Diff 左侧列表里直接切换另一个文件
      const nextFileBtn = host.querySelector<HTMLButtonElement>('button[aria-label="下一个文件"]');
      expect(nextFileBtn).not.toBeNull();
      await act(async () => {
        nextFileBtn?.click();
      });
      await waitForContent(() => diffSection?.textContent, "Updated readme line");
      expect(diffSection?.textContent).toContain("Updated readme line");

      // 按 Escape 返回提交记录树
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
      await flushUi();
      expect(host.querySelector('section[aria-label="单文件 Diff 视图"]')).toBeNull();
      expect(host.querySelector('section[aria-label="提交记录树"]')).not.toBeNull();
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("支持顶部操作台触发 Fetch/Pull/Push 与新建分支弹窗提交", async () => {
    hoisted.filesApi.gitOverview.mockResolvedValue({
      ...hoisted.baseOverview,
      remotes: ["origin"],
      localBranches: [
        {
          fullRef: "refs/heads/feat/my-branch",
          name: "feat/my-branch",
          kind: "local",
          sha: "sha-2",
          current: true,
          upstream: "origin/feat/my-branch",
          ahead: 2,
          behind: 1,
        },
        ...hoisted.baseOverview.localBranches.slice(1),
      ],
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingGitPanel
              project="/repo/sololab"
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await waitForContent(() => host.textContent, "获取");

      const toolbar = host.querySelector('[role="toolbar"][aria-label="Git 操作台"]');
      expect(toolbar).not.toBeNull();

      const findToolbarBtn = (labelPart: string) =>
        Array.from(toolbar?.querySelectorAll("button") ?? []).find((btn) =>
          btn.textContent?.includes(labelPart),
        );

      await act(async () => {
        findToolbarBtn("获取")?.click();
      });
      await flushUi();
      expect(hoisted.filesApi.gitFetch).toHaveBeenCalledWith("/repo/sololab", { prune: true });

      await act(async () => {
        findToolbarBtn("拉取")?.click();
      });
      await flushUi();
      expect(hoisted.filesApi.gitPull).toHaveBeenCalledWith("/repo/sololab", {});

      await act(async () => {
        findToolbarBtn("推送")?.click();
      });
      await flushUi();
      expect(hoisted.filesApi.gitPush).toHaveBeenCalledWith("/repo/sololab", undefined);

      // 打开「新建分支」弹窗并提交
      await act(async () => {
        findToolbarBtn("新建分支")?.click();
      });
      await flushUi();

      const nameInput = document.body.querySelector<HTMLInputElement>(
        'input[placeholder="feat/my-branch"]',
      );
      expect(nameInput).not.toBeNull();
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(nameInput, "feat/workbench-ui");
        nameInput?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await flushUi();

      const createSubmitBtn = Array.from(document.body.querySelectorAll("button")).find((btn) =>
        btn.textContent?.includes("创建并切换"),
      );
      await act(async () => {
        createSubmitBtn?.click();
      });
      await flushUi();

      expect(hoisted.filesApi.gitCreateBranch).toHaveBeenCalledWith("/repo/sololab", {
        name: "feat/workbench-ui",
        checkout: true,
      });
    } finally {
      hoisted.filesApi.gitOverview.mockResolvedValue(hoisted.baseOverview);
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("支持工作区已暂存与未暂存分组、快捷暂存/取消暂存及提交说明提交", async () => {
    const uncommittedFiles: GitChangedFile[] = [
      {
        path: "src/staged.ts",
        status: "M",
        additions: 3,
        deletions: 1,
        binary: false,
        staged: true,
        unstaged: false,
        stagedAdditions: 3,
        stagedDeletions: 1,
      },
      {
        path: "src/dirty.ts",
        status: "M",
        additions: 2,
        deletions: 0,
        binary: false,
        staged: false,
        unstaged: true,
        unstagedAdditions: 2,
        unstagedDeletions: 0,
      },
    ];
    hoisted.filesApi.gitOverview.mockResolvedValue({
      ...hoisted.baseOverview,
      remotes: ["origin"],
      uncommittedCount: 2,
    });
    hoisted.filesApi.gitUncommittedFiles.mockResolvedValue(uncommittedFiles);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingGitPanel
              project="/repo/sololab"
              initialView="uncommitted"
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await waitForContent(() => host.textContent, "已暂存的改动");

      expect(host.textContent).toContain("已暂存的改动");
      expect(host.textContent).toContain("未暂存的改动");

      const stageDirtyBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="暂存 dirty.ts"]',
      );
      expect(stageDirtyBtn).not.toBeNull();
      await act(async () => {
        stageDirtyBtn?.click();
      });
      await flushUi();
      expect(hoisted.filesApi.gitStage).toHaveBeenCalledWith("/repo/sololab", {
        paths: ["src/dirty.ts"],
      });

      const unstageStagedBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="取消暂存 staged.ts"]',
      );
      expect(unstageStagedBtn).not.toBeNull();
      await act(async () => {
        unstageStagedBtn?.click();
      });
      await flushUi();
      expect(hoisted.filesApi.gitUnstage).toHaveBeenCalledWith("/repo/sololab", {
        paths: ["src/staged.ts"],
      });

      // 填写提交说明并提交
      const msgBox = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="提交说明"]');
      expect(msgBox).not.toBeNull();
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(msgBox, "feat: commit staged work");
        msgBox?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await flushUi();

      const submitBtn = Array.from(
        host.querySelectorAll<HTMLButtonElement>('button[type="submit"]'),
      ).find((btn) => btn.textContent?.includes("提交（1）"));
      expect(submitBtn).toBeDefined();
      await act(async () => {
        submitBtn?.click();
      });
      await flushUi();

      expect(hoisted.filesApi.gitCommit).toHaveBeenCalledWith("/repo/sololab", {
        message: "feat: commit staged work",
        amend: false,
        stageAll: false,
        push: false,
      });
    } finally {
      hoisted.filesApi.gitOverview.mockResolvedValue(hoisted.baseOverview);
      hoisted.filesApi.gitUncommittedFiles.mockResolvedValue([]);
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("展示进行中操作与冲突横幅并支持继续或中止操作", async () => {
    hoisted.filesApi.gitOverview.mockResolvedValue({
      ...hoisted.baseOverview,
      operationState: "rebase",
      conflictCount: 0,
      uncommittedCount: 1,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingGitPanel
              project="/repo/sololab"
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await waitForContent(() => host.textContent, "正在进行变基");

      const banner = host.querySelector('section[aria-label="进行中的 Git 操作"]');
      expect(banner).not.toBeNull();

      const continueBtn = Array.from(banner?.querySelectorAll("button") ?? []).find((btn) =>
        btn.textContent?.includes("继续变基"),
      );
      expect(continueBtn).toBeDefined();
      await act(async () => {
        continueBtn?.click();
      });
      await flushUi();
      expect(hoisted.filesApi.gitOperation).toHaveBeenCalledWith("/repo/sololab", {
        action: "continue",
      });

      const abortBtn = Array.from(banner?.querySelectorAll("button") ?? []).find(
        (btn) => btn.textContent?.trim() === "中止",
      );
      await act(async () => {
        abortBtn?.click();
      });
      await flushUi();

      const confirmAbortBtn = Array.from(document.body.querySelectorAll("button")).find(
        (btn) => btn.textContent?.trim() === "中止操作",
      );
      await act(async () => {
        confirmAbortBtn?.click();
      });
      await flushUi();
      expect(hoisted.filesApi.gitOperation).toHaveBeenCalledWith("/repo/sololab", {
        action: "abort",
      });
    } finally {
      hoisted.filesApi.gitOverview.mockResolvedValue(hoisted.baseOverview);
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("删除分支弹窗在遇到尚未合并报错后自动切换强删并允许再次确认删除", async () => {
    hoisted.filesApi.gitDeleteBranch
      .mockRejectedValueOnce(
        new Error("分支「main」尚未合并，如需强行删除请勾选「强制删除（-D）」。"),
      )
      .mockResolvedValueOnce({ message: "已删除本地分支「main」" });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingGitPanel
              project="/repo/sololab"
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await waitForContent(() => host.textContent, "feat/my-branch");

      // 右键点击本地分支 main 打开操作菜单
      const branchNav = host.querySelector('nav[aria-label="分支与标签"]');
      const mainBranchBtn = Array.from(branchNav?.querySelectorAll("button") ?? []).find(
        (btn) => btn.textContent?.trim() === "main",
      );
      expect(mainBranchBtn).toBeDefined();

      await act(async () => {
        mainBranchBtn?.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: 20,
            clientY: 20,
          }),
        );
      });
      await flushUi();

      const deleteMenuItem = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(
        (item) => item.textContent?.includes("删除分支"),
      ) as HTMLElement | undefined;
      expect(deleteMenuItem).toBeDefined();
      await act(async () => {
        deleteMenuItem?.click();
      });
      await flushUi();

      // 第一次点「删除分支」（force: false）
      const deleteConfirmBtn = Array.from(document.body.querySelectorAll("button")).find(
        (btn) => btn.textContent?.trim() === "删除分支",
      );
      expect(deleteConfirmBtn).toBeDefined();
      await act(async () => {
        deleteConfirmBtn?.click();
      });
      await flushUi();

      // 报错后提示「尚未合并」，按钮自动切换为「强制删除分支」
      expect(document.body.textContent).toContain("尚未合并");
      const forceDeleteBtn = Array.from(document.body.querySelectorAll("button")).find(
        (btn) => btn.textContent?.trim() === "强制删除分支",
      );
      expect(forceDeleteBtn).toBeDefined();
      await act(async () => {
        forceDeleteBtn?.click();
      });
      await flushUi();

      expect(hoisted.filesApi.gitDeleteBranch).toHaveBeenNthCalledWith(1, "/repo/sololab", {
        kind: "local",
        name: "main",
        force: false,
        deleteRemote: false,
      });
      expect(hoisted.filesApi.gitDeleteBranch).toHaveBeenNthCalledWith(2, "/repo/sololab", {
        kind: "local",
        name: "main",
        force: true,
        deleteRemote: false,
      });
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("支持隐藏与展开整块详情栏，以及在详情栏内分别折叠改动文件和提交描述", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingGitPanel
              project="/repo/sololab"
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await waitForContent(() => host.textContent, "2 个文件");

      // 1. 顶部详情栏开关可以隐藏和重新展开整块详情栏
      const toggleDetailBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="改动文件与提交详情栏"]',
      );
      expect(toggleDetailBtn).not.toBeNull();
      expect(host.querySelector('section[aria-label="提交详情与改动文件"]')).not.toBeNull();

      await act(async () => {
        toggleDetailBtn?.click();
      });
      await flushUi();
      expect(host.querySelector('section[aria-label="提交详情与改动文件"]')).toBeNull();

      await act(async () => {
        toggleDetailBtn?.click();
      });
      await flushUi();
      const detailSection = host.querySelector('section[aria-label="提交详情与改动文件"]');
      expect(detailSection).not.toBeNull();

      // 2. 折叠并重新展开「改动文件列表」
      const collapseFilesBtn = detailSection?.querySelector<HTMLButtonElement>(
        'button[aria-label="折叠改动文件列表"]',
      );
      expect(collapseFilesBtn).not.toBeNull();
      await act(async () => {
        collapseFilesBtn?.click();
      });
      await flushUi();
      expect(detailSection?.textContent).not.toContain("git-panel.tsx");

      const expandFilesBtn = detailSection?.querySelector<HTMLButtonElement>(
        'button[aria-label="展开改动文件列表"]',
      );
      expect(expandFilesBtn).not.toBeNull();
      await act(async () => {
        expandFilesBtn?.click();
      });
      await flushUi();
      expect(detailSection?.textContent).toContain("git-panel.tsx");

      // 3. 折叠并重新展开「提交描述」
      const collapseInfoBtn = detailSection?.querySelector<HTMLButtonElement>(
        'button[aria-label="折叠提交描述"]',
      );
      expect(collapseInfoBtn).not.toBeNull();
      expect(detailSection?.textContent).toContain("父提交：");
      await act(async () => {
        collapseInfoBtn?.click();
      });
      await flushUi();
      expect(detailSection?.textContent).not.toContain("父提交：");
      expect(detailSection?.textContent).toContain("2222222 · feat: 添加 Git 面板主界面");

      const expandInfoBtn = detailSection?.querySelector<HTMLButtonElement>(
        'button[aria-label="展开提交描述"]',
      );
      expect(expandInfoBtn).not.toBeNull();
      await act(async () => {
        expandInfoBtn?.click();
      });
      await flushUi();
      expect(detailSection?.textContent).toContain("父提交：");
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });
});
