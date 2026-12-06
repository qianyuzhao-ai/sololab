// @vitest-environment jsdom
import type { Text } from "@codemirror/state";
import type { FileDirectoryEntry } from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type MouseEvent as ReactMouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "../src/components/markdown.tsx";
import { fileRequests } from "../src/lib/coding/panel-requests.ts";
import { encodeText, resolveFileLinkTarget } from "../src/lib/coding/project-files.ts";
import { CodingFilesPanel } from "../src/pages/coding/coding-files-panel.tsx";

const hoisted = vi.hoisted(() => {
  const projectRoot = "/repo";
  const files = new Map<string, string>();
  const directories = new Map<string, FileDirectoryEntry[]>();

  const reset = () => {
    files.clear();
    directories.clear();
  };

  return {
    projectRoot,
    files,
    directories,
    reset,
  };
});

vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: true,
  desktop: () => ({}),
}));

vi.mock("../src/lib/desktop.ts", () => ({
  fileOpenWithApps: vi.fn(async () => []),
  fileOpenWith: vi.fn(async () => {}),
  fileReveal: vi.fn(async () => {}),
  gitExec: vi.fn(async () => ({ exitCode: 1, stdout: "", stderr: "" })),
  onWorkspaceFilesChanged: vi.fn(() => () => {}),
  readDirectory: vi.fn(async (path: string) => hoisted.directories.get(path) ?? []),
  readWorkspaceFile: vi.fn(async (path: string) => {
    const content = hoisted.files.get(path);
    if (content === undefined) throw new Error(`文件不存在：${path}`);
    const dataBase64 = encodeText(content);
    return { dataBase64, bytes: new TextEncoder().encode(content).byteLength };
  }),
  searchWorkspaceFiles: vi.fn(async () => []),
  unwatchWorkspaceFiles: vi.fn(async () => {}),
  watchWorkspaceFiles: vi.fn(async () => {}),
  writeWorkspaceFile: vi.fn(async () => {}),
}));

vi.mock("../src/hooks/use-highlighted-code.ts", () => ({
  useHighlightedCode: (value: string) => value.split("\n"),
}));

vi.mock("../src/components/code-editor.tsx", () => ({
  DEFAULT_EDITOR_OPTIONS: {
    wrap: true,
    indentGuides: true,
    showWhitespace: false,
    scrollPastEnd: false,
    tabSize: 4,
    tabIndents: true,
  },
  CodeEditor: ({
    path,
    value,
    revealLine,
  }: {
    path: string;
    value: string;
    revealLine?: { line: number; nonce: number };
    onChange?: (doc: Text) => void;
    className?: string;
  }) => (
    <div
      data-testid={`mock-editor-${path}`}
      data-value={value}
      data-reveal-line={revealLine ? String(revealLine.line) : ""}
    />
  ),
}));

async function flushUi(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("Markdown 文件链接与右侧文件面板联动", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    hoisted.reset();
    localStorage.clear();

    hoisted.directories.set("/repo", [{ name: "src", isDirectory: true, isFile: false }]);
    hoisted.directories.set("/repo/src", [{ name: "lib", isDirectory: true, isFile: false }]);
    hoisted.directories.set("/repo/src/lib", [
      { name: "demo.ts", isDirectory: false, isFile: true },
    ]);
    hoisted.files.set(
      "/repo/src/lib/demo.ts",
      ["const a = 1;", "const b = 2;", "const c = 3;", "export const answer = a + b + c;"].join(
        "\n",
      ),
    );

    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    host.remove();
    vi.unstubAllGlobals();
  });

  it("点击 Agent 回复里的 file:// 链接时，右侧文件面板打开文件、定位行号并展开祖先目录", async () => {
    const queryClient = new QueryClient();
    const root = createRoot(host);
    const openedProjects: string[] = [];

    const handleClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
      const link = (event.target as Element).closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const target = resolveFileLinkTarget(link.getAttribute("href") ?? "", "/repo", ["/repo"]);
      if (target !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        if (!target) return;
        fileRequests.send(target);
        openedProjects.push(target.project);
      }
    };

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <div onClickCapture={handleClickCapture}>
              <Markdown text="修改见 [demo.ts](file:///repo/src/lib/demo.ts#L4)" />
              <CodingFilesPanel
                project="/repo"
                expanded={false}
                onToggleExpand={() => {}}
                onClose={() => {}}
              />
            </div>
          </QueryClientProvider>,
        );
      });
      await flushUi();

      const link = host.querySelector<HTMLAnchorElement>('a[data-slot="markdown-link"]');
      expect(link).not.toBeNull();
      expect(link?.getAttribute("href")).toBe("file:///repo/src/lib/demo.ts#L4");

      await act(async () => {
        link?.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
        );
      });
      await flushUi();

      expect(openedProjects).toEqual(["/repo"]);

      const fileTab = host.querySelector('[role="tab"]');
      expect(fileTab?.textContent).toContain("demo.ts");

      const editor = host.querySelector('[data-testid="mock-editor-src/lib/demo.ts"]');
      expect(editor).not.toBeNull();
      expect(editor?.getAttribute("data-reveal-line")).toBe("4");
      expect(editor?.getAttribute("data-value")).toContain("export const answer = a + b + c;");

      // 祖先目录 src 与 src/lib 自动展开，文件树中可直接看到 demo.ts。
      const treeFile = Array.from(host.querySelectorAll("nav button")).find(
        (button) => button.textContent?.trim() === "demo.ts",
      );
      expect(treeFile).toBeDefined();
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });
});
