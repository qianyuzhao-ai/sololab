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
    watch: vi.fn(async () => {}),
    unwatch: vi.fn(async () => {}),
    onChanged: vi.fn(() => () => {}),
  };

  const mockDesktop = {
    files: filesApi,
  } as unknown as DesktopApi;

  return {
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
});
