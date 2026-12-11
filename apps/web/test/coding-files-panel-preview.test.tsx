// @vitest-environment jsdom
import type { Text } from "@codemirror/state";
import type { FileDirectoryEntry, FileWatchEvent } from "@sololab/desktop/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeText } from "../src/lib/coding/project-files.ts";
import { CodingFilesPanel } from "../src/pages/coding/coding-files-panel.tsx";

const hoisted = vi.hoisted(() => {
  const projectRoot = "/repo";
  const files = new Map<string, { dataBase64: string; bytes: number }>();
  const directories = new Map<string, FileDirectoryEntry[]>();
  const fileOpenWithMock = vi.fn(async (_path: string, _app?: string | null) => {});
  const fileRevealMock = vi.fn(async (_path: string) => {});

  const reset = () => {
    files.clear();
    directories.clear();
    fileOpenWithMock.mockClear();
    fileRevealMock.mockClear();
  };

  return {
    projectRoot,
    files,
    directories,
    fileOpenWithMock,
    fileRevealMock,
    reset,
  };
});

vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: true,
  desktop: () => ({}),
}));

vi.mock("../src/lib/desktop.ts", () => ({
  fileOpenWithApps: vi.fn(async () => []),
  fileOpenWith: hoisted.fileOpenWithMock,
  fileReveal: hoisted.fileRevealMock,
  gitExec: vi.fn(async () => ({ exitCode: 1, stdout: "", stderr: "" })),
  onWorkspaceFilesChanged: vi.fn((_listener: (event: FileWatchEvent) => void) => () => {}),
  readDirectory: vi.fn(async (path: string) => hoisted.directories.get(path) ?? []),
  readWorkspaceFile: vi.fn(async (path: string) => {
    const file = hoisted.files.get(path);
    if (!file) throw new Error(`文件不存在：${path}`);
    return file;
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
    onChange,
    className,
  }: {
    path: string;
    value: string;
    onChange?: (doc: Text) => void;
    className?: string;
  }) => {
    const [text, setText] = useState(value);
    return (
      <div
        data-testid={`mock-editor-${path}`}
        data-hidden={String(Boolean(className?.split(/\s+/).includes("hidden")))}
        className={className}
      >
        <button
          type="button"
          data-testid={`mock-edit-${path}`}
          onClick={() => {
            const next = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="12" /></svg>';
            setText(next);
            onChange?.({ toString: () => next } as Text);
          }}
        >
          修改 SVG ({text.length})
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

function getActiveTabPanel(host: HTMLElement) {
  const panel = host.querySelector('[role="tabpanel"]:not([hidden])');
  if (!panel) throw new Error("未找到当前激活的标签面板");
  return panel;
}

describe("CodingFilesPanel 常见图像、PDF 与音视频预览", () => {
  let host: HTMLDivElement;
  let createdBlobs: { url: string; blob: Blob }[];
  let revokedUrls: string[];
  let originalCreateObjectURL: typeof URL.createObjectURL | undefined;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL | undefined;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    hoisted.reset();
    localStorage.clear();

    createdBlobs = [];
    revokedUrls = [];
    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      const url = `blob:test/${createdBlobs.length + 1}`;
      createdBlobs.push({ url, blob });
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    const svgSource =
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="20" /></svg>';
    hoisted.directories.set(hoisted.projectRoot, [
      { name: "sololab-cover.jpg", isDirectory: false, isFile: true },
      { name: "sololab-hover.gif", isDirectory: false, isFile: true },
      { name: "logo.svg", isDirectory: false, isFile: true },
      { name: "spec.pdf", isDirectory: false, isFile: true },
      { name: "demo.mp4", isDirectory: false, isFile: true },
      { name: "voice.mp3", isDirectory: false, isFile: true },
      { name: "archive.bin", isDirectory: false, isFile: true },
    ]);
    hoisted.files.set(`${hoisted.projectRoot}/sololab-cover.jpg`, {
      dataBase64: btoa("\xff\xd8\xff\x00fake-jpeg"),
      bytes: 12_345,
    });
    hoisted.files.set(`${hoisted.projectRoot}/sololab-hover.gif`, {
      dataBase64: btoa("GIF89a\x00\x01"),
      bytes: 45_678,
    });
    hoisted.files.set(`${hoisted.projectRoot}/logo.svg`, {
      dataBase64: encodeText(svgSource),
      bytes: svgSource.length,
    });
    // 超过 2 MB 文本上限但在 10 MB 预览上限内的 PDF 仍可直接预览。
    hoisted.files.set(`${hoisted.projectRoot}/spec.pdf`, {
      dataBase64: btoa("%PDF-1.7\n\x00body"),
      bytes: 3 * 1024 * 1024,
    });
    hoisted.files.set(`${hoisted.projectRoot}/demo.mp4`, {
      dataBase64: btoa("\x00\x00\x00\x18ftypmp42"),
      bytes: 1_024_000,
    });
    hoisted.files.set(`${hoisted.projectRoot}/voice.mp3`, {
      dataBase64: btoa("ID3\x03\x00"),
      bytes: 256_000,
    });
    hoisted.files.set(`${hoisted.projectRoot}/archive.bin`, {
      dataBase64: btoa("BIN\x00\x00data"),
      bytes: 512,
    });

    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    if (originalCreateObjectURL) URL.createObjectURL = originalCreateObjectURL;
    if (originalRevokeObjectURL) URL.revokeObjectURL = originalRevokeObjectURL;
    host.remove();
    vi.unstubAllGlobals();
  });

  it("支持图片（JPG/GIF）预览与缩放、PDF 内嵌预览、音视频预览与外部打开，并回收 Blob URL", async () => {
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

      // 1. 打开 JPG：不再显示二进制无法编辑，而是展示图像预览与缩放按钮。
      await act(async () => {
        findTreeItem(host, "sololab-cover.jpg")?.click();
      });
      await flushUi();

      const jpgPanel = getActiveTabPanel(host);
      expect(jpgPanel.textContent).not.toContain("二进制文件");
      const img = jpgPanel.querySelector<HTMLImageElement>("img");
      expect(img).not.toBeNull();
      expect(img?.alt).toBe("sololab-cover.jpg");
      expect(img?.src).toBe("blob:test/1");
      expect(createdBlobs[0]?.blob.type).toBe("image/jpeg");

      // 点击放大和还原缩放。
      await act(async () => {
        jpgPanel.querySelector<HTMLButtonElement>('button[aria-label="放大图片"]')?.click();
      });
      expect(
        jpgPanel.querySelector<HTMLButtonElement>('button[aria-label="重置缩放"]')?.textContent,
      ).toBe("125%");
      await act(async () => {
        jpgPanel.querySelector<HTMLButtonElement>('button[aria-label="重置缩放"]')?.click();
      });
      expect(
        jpgPanel.querySelector<HTMLButtonElement>('button[aria-label="重置缩放"]')?.textContent,
      ).toBe("100%");

      // 点击「用默认应用打开」。
      await act(async () => {
        jpgPanel.querySelector<HTMLButtonElement>('button[aria-label="用默认应用打开"]')?.click();
      });
      expect(hoisted.fileOpenWithMock).toHaveBeenCalledWith(
        `${hoisted.projectRoot}/sololab-cover.jpg`,
        null,
      );

      // 2. 打开超过 2 MB 的 PDF：使用 iframe + application/pdf Blob URL 正常渲染。
      await act(async () => {
        findTreeItem(host, "spec.pdf")?.click();
      });
      await flushUi();

      const pdfPanel = getActiveTabPanel(host);
      const iframe = pdfPanel.querySelector<HTMLIFrameElement>("iframe");
      expect(iframe).not.toBeNull();
      expect(iframe?.title).toBe("spec.pdf");
      expect(createdBlobs.at(-1)?.blob.type).toBe("application/pdf");
      // 替换预览标签页时，上一个 JPG 的 Blob URL 已被释放。
      expect(revokedUrls).toContain("blob:test/1");

      // 3. 打开视频和音频：分别渲染 video / audio 原生控件。
      await act(async () => {
        findTreeItem(host, "demo.mp4")?.click();
      });
      await flushUi();
      expect(getActiveTabPanel(host).querySelector("video")).not.toBeNull();

      await act(async () => {
        findTreeItem(host, "voice.mp3")?.click();
      });
      await flushUi();
      expect(getActiveTabPanel(host).querySelector("audio")).not.toBeNull();

      // 4. 未知二进制文件仍显示不可编辑提示，但提供外部打开与 Finder 显示入口。
      await act(async () => {
        findTreeItem(host, "archive.bin")?.click();
      });
      await flushUi();
      const binPanel = getActiveTabPanel(host);
      expect(binPanel.textContent).toContain("二进制文件，不能在这里编辑");
      await act(async () => {
        Array.from(binPanel.querySelectorAll("button"))
          .find((btn) => btn.textContent?.includes("在 Finder 中显示"))
          ?.click();
      });
      expect(hoisted.fileRevealMock).toHaveBeenCalledWith(`${hoisted.projectRoot}/archive.bin`);
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });

  it("SVG 文件默认进入预览模式，支持切到源码编辑后再实时预览", async () => {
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
        findTreeItem(host, "logo.svg")?.click();
      });
      await flushUi();

      const svgPanel = getActiveTabPanel(host);
      expect(svgPanel.querySelector('[aria-label="SVG 显示模式"]')).not.toBeNull();
      expect(svgPanel.querySelector("img")).not.toBeNull();
      expect(
        svgPanel.querySelector('[data-testid="mock-editor-logo.svg"]')?.getAttribute("data-hidden"),
      ).toBe("true");
      expect(createdBlobs.at(-1)?.blob.type).toBe("image/svg+xml");

      // 切回源码修改后再切回预览，Blob URL 重新生成以反映最新 SVG 内容。
      const sourceBtn = Array.from(
        svgPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      ).find((button) => button.textContent?.includes("源码"));
      const previewBtn = Array.from(
        svgPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      ).find((button) => button.textContent?.includes("预览"));

      await act(async () => {
        sourceBtn?.click();
      });
      expect(
        svgPanel.querySelector('[data-testid="mock-editor-logo.svg"]')?.getAttribute("data-hidden"),
      ).toBe("false");

      const blobsBeforeEdit = createdBlobs.length;
      await act(async () => {
        svgPanel.querySelector<HTMLButtonElement>('[data-testid="mock-edit-logo.svg"]')?.click();
      });
      await act(async () => {
        previewBtn?.click();
      });
      expect(createdBlobs.length).toBeGreaterThan(blobsBeforeEdit);
      expect(svgPanel.querySelector("img")).not.toBeNull();
    } finally {
      queryClient.clear();
      await act(async () => root.unmount());
    }
  });
});
