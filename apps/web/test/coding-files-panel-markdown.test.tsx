// @vitest-environment jsdom
import type { Text } from "@codemirror/state";
import type { FileDirectoryEntry, FileWatchEvent } from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileRequests } from "../src/lib/coding/panel-requests.ts";
import { encodeText } from "../src/lib/coding/project-files.ts";
import { CodingFilesPanel } from "../src/pages/coding/coding-files-panel.tsx";

const hoisted = vi.hoisted(() => {
  const projectRoot = "/repo";
  const files = new Map<string, string>();
  const directories = new Map<string, FileDirectoryEntry[]>();
  const watchListeners = new Set<(event: FileWatchEvent) => void>();
  let activeWatchId = "";
  let nextEditorInstanceId = 1;

  const reset = () => {
    files.clear();
    directories.clear();
    watchListeners.clear();
    activeWatchId = "";
    nextEditorInstanceId = 1;
  };

  return {
    projectRoot,
    files,
    directories,
    watchListeners,
    getActiveWatchId: () => activeWatchId,
    setActiveWatchId: (id: string) => {
      activeWatchId = id;
    },
    allocateEditorInstance: () => nextEditorInstanceId++,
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
  onWorkspaceFilesChanged: vi.fn((listener: (event: FileWatchEvent) => void) => {
    hoisted.watchListeners.add(listener);
    return () => hoisted.watchListeners.delete(listener);
  }),
  readDirectory: vi.fn(async (path: string) => hoisted.directories.get(path) ?? []),
  readWorkspaceFile: vi.fn(async (path: string) => {
    const content = hoisted.files.get(path);
    if (content === undefined) throw new Error(`文件不存在：${path}`);
    const dataBase64 = encodeText(content);
    return { dataBase64, bytes: new TextEncoder().encode(content).byteLength };
  }),
  searchWorkspaceFiles: vi.fn(async () => []),
  unwatchWorkspaceFiles: vi.fn(async () => {}),
  watchWorkspaceFiles: vi.fn(async (watchId: string) => {
    hoisted.setActiveWatchId(watchId);
  }),
  writeWorkspaceFile: vi.fn(async (path: string, dataBase64: string) => {
    const binary = atob(dataBase64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    hoisted.files.set(path, new TextDecoder("utf-8").decode(bytes));
  }),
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
    revision = 0,
    revealLine,
    onChange,
    className,
  }: {
    path: string;
    value: string;
    revision?: number;
    revealLine?: { line: number; nonce: number };
    onChange?: (doc: Text) => void;
    className?: string;
  }) => {
    const [instanceId] = useState(() => hoisted.allocateEditorInstance());
    const [text, setText] = useState(value);

    useEffect(() => {
      if (revision > 0) setText(value);
    }, [revision, value]);

    return (
      <div
        data-testid={`mock-editor-${path}`}
        data-instance-id={String(instanceId)}
        data-hidden={String(Boolean(className?.split(/\s+/).includes("hidden")))}
        data-reveal-line={revealLine ? String(revealLine.line) : ""}
        data-value={text}
        className={className}
      >
        <button
          type="button"
          data-testid={`mock-edit-${path}`}
          onClick={() => {
            const next = `${text}\n\n## 本地未保存章节`;
            setText(next);
            onChange?.({ toString: () => next } as Text);
          }}
        >
          修改内容
        </button>
      </div>
    );
  },
}));

async function flushUi(ms = 25) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function findTreeItem(host: HTMLElement, name: string) {
  return Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
    (button) => button.textContent?.trim() === name,
  );
}

function findModeButton(panel: Element | null | undefined, mode: "源码" | "预览") {
  if (!panel) return undefined;
  return Array.from(panel.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((button) =>
    button.textContent?.includes(mode),
  );
}

function getActiveTabPanel(host: HTMLElement) {
  const panel = host.querySelector('[role="tabpanel"]:not([hidden])');
  if (!panel) throw new Error("未找到当前激活的标签面板");
  return panel;
}

describe("CodingFilesPanel Markdown 源码/预览切换", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    hoisted.reset();
    localStorage.clear();

    hoisted.directories.set(hoisted.projectRoot, [
      { name: "DESIGN.md", isDirectory: false, isFile: true },
      { name: "NOTES.md", isDirectory: false, isFile: true },
      { name: "app.ts", isDirectory: false, isFile: true },
    ]);
    hoisted.files.set(
      `${hoisted.projectRoot}/DESIGN.md`,
      [
        "---",
        "name: SoloLab",
        "colors:",
        "  background: '#ffffff'",
        "---",
        "",
        "# 设计规范",
        "",
        "这是**渲染后的正文**。",
      ].join("\n"),
    );
    hoisted.files.set(`${hoisted.projectRoot}/NOTES.md`, "# 第二篇文档\n\n初始笔记内容");
    hoisted.files.set(`${hoisted.projectRoot}/app.ts`, "export const version = 1;\n");

    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    host.remove();
    vi.unstubAllGlobals();
  });

  it("仅在 Markdown 文件展示切换按钮，切到预览时保活编辑器并折叠 Frontmatter", async () => {
    const queryClient = new QueryClient();
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingFilesPanel
              project={hoisted.projectRoot}
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await flushUi();

      // 非 Markdown 文件不显示源码/预览切换按钮。
      await act(async () => {
        findTreeItem(host, "app.ts")?.click();
      });
      await flushUi();

      const tsPanel = host.querySelector('[role="tabpanel"]:not([hidden])');
      expect(tsPanel).not.toBeNull();
      expect(tsPanel?.querySelector('[aria-label="Markdown 显示模式"]')).toBeNull();

      // 打开 Markdown 文件时默认进入源码模式并显示切换按钮。
      await act(async () => {
        findTreeItem(host, "DESIGN.md")?.click();
      });
      await flushUi();

      const mdPanel = getActiveTabPanel(host);
      const modeSwitch = mdPanel.querySelector('[aria-label="Markdown 显示模式"]');
      expect(modeSwitch).not.toBeNull();

      const editor = () => mdPanel.querySelector('[data-testid="mock-editor-DESIGN.md"]');
      const initialInstanceId = editor()?.getAttribute("data-instance-id");
      expect(editor()?.getAttribute("data-hidden")).toBe("false");

      // 切到预览后，编辑器只隐藏不卸载，渲染正文并默认折叠 Frontmatter。
      await act(async () => {
        findModeButton(mdPanel, "预览")?.click();
      });

      expect(editor()?.getAttribute("data-hidden")).toBe("true");
      expect(editor()?.getAttribute("data-instance-id")).toBe(initialInstanceId);
      expect(mdPanel.querySelector('[data-slot="markdown"]')?.textContent).toContain("设计规范");
      expect(mdPanel.querySelector('[data-slot="markdown"]')?.textContent).toContain(
        "渲染后的正文",
      );

      const frontmatterTrigger = Array.from(mdPanel.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("Frontmatter"),
      );
      expect(frontmatterTrigger).toBeDefined();
      expect(frontmatterTrigger?.textContent).toContain("3 行");
      expect(mdPanel.textContent).not.toContain("background: '#ffffff'");

      await act(async () => {
        frontmatterTrigger?.click();
      });
      expect(mdPanel.textContent).toContain("background: '#ffffff'");
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("在源码模式未保存编辑后切到预览能同步最新内容，且切回源码保留同一编辑器实例", async () => {
    const queryClient = new QueryClient();
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingFilesPanel
              project={hoisted.projectRoot}
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await flushUi();

      await act(async () => {
        findTreeItem(host, "DESIGN.md")?.click();
      });
      await flushUi();

      const mdPanel = getActiveTabPanel(host);
      const instanceBefore = mdPanel
        .querySelector('[data-testid="mock-editor-DESIGN.md"]')
        ?.getAttribute("data-instance-id");

      await act(async () => {
        mdPanel.querySelector<HTMLButtonElement>('[data-testid="mock-edit-DESIGN.md"]')?.click();
      });

      await act(async () => {
        findModeButton(mdPanel, "预览")?.click();
      });

      expect(mdPanel.querySelector('[data-slot="markdown"]')?.textContent).toContain(
        "本地未保存章节",
      );

      await act(async () => {
        findModeButton(mdPanel, "源码")?.click();
      });

      const editorAfter = mdPanel.querySelector('[data-testid="mock-editor-DESIGN.md"]');
      expect(editorAfter?.getAttribute("data-hidden")).toBe("false");
      expect(editorAfter?.getAttribute("data-instance-id")).toBe(instanceBefore);
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("预览模式下磁盘文件被外部修改时自动刷新，且记住预览偏好并在行号跳转时切回源码", async () => {
    const queryClient = new QueryClient();
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CodingFilesPanel
              project={hoisted.projectRoot}
              expanded={false}
              onToggleExpand={() => {}}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        );
      });
      await flushUi();

      // 双击固定打开 DESIGN.md，并切换到预览模式。
      await act(async () => {
        const item = findTreeItem(host, "DESIGN.md");
        item?.click();
        item?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      });
      await flushUi();

      const designPanel = () => {
        const panel = host.querySelectorAll('[role="tabpanel"]')[0];
        if (!panel) throw new Error("未找到 DESIGN.md 面板");
        return panel;
      };
      await act(async () => {
        findModeButton(designPanel(), "预览")?.click();
      });
      expect(designPanel().querySelector('[data-slot="markdown"]')?.textContent).toContain(
        "设计规范",
      );

      // 模拟外部进程改写 DESIGN.md 并触发目录监听回调。
      hoisted.files.set(`${hoisted.projectRoot}/DESIGN.md`, "# 外部刷新后的标题\n\n新正文段落");
      const watchId = hoisted.getActiveWatchId();
      expect(watchId).not.toBe("");
      await act(async () => {
        for (const listener of hoisted.watchListeners) {
          listener({ watchId, changedPaths: [`${hoisted.projectRoot}/DESIGN.md`] });
        }
      });
      await flushUi(360);

      expect(designPanel().querySelector('[data-slot="markdown"]')?.textContent).toContain(
        "外部刷新后的标题",
      );

      // 打开第二个 Markdown 文件，应记住上次偏好的「预览」模式。
      await act(async () => {
        const item = findTreeItem(host, "NOTES.md");
        item?.click();
        item?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      });
      await flushUi();

      const activeNotesPanel = getActiveTabPanel(host);
      expect(activeNotesPanel.querySelector('[data-slot="markdown"]')?.textContent).toContain(
        "第二篇文档",
      );
      expect(
        activeNotesPanel
          .querySelector('[data-testid="mock-editor-NOTES.md"]')
          ?.getAttribute("data-hidden"),
      ).toBe("true");

      // 通过带行号的文件请求跳转时，应自动切回源码模式并传入 revealLine。
      await act(async () => {
        fileRequests.send({ project: hoisted.projectRoot, path: "NOTES.md", line: 3 });
      });
      await flushUi();

      const notesEditor = activeNotesPanel.querySelector('[data-testid="mock-editor-NOTES.md"]');
      expect(notesEditor?.getAttribute("data-hidden")).toBe("false");
      expect(notesEditor?.getAttribute("data-reveal-line")).toBe("3");
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });
});
