// @vitest-environment jsdom
import type { PageTreeNode } from "@sololab/desktop/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotesLibraryPage } from "../src/pages/notes/notes-library.tsx";

const page = (
  id: string,
  title: string,
  children: PageTreeNode[] = [],
  updatedAt?: string,
): PageTreeNode => ({
  id,
  title,
  updatedAt,
  children,
});

function setupHost() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  return { host, root };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const sampleTree: PageTreeNode[] = [
  page("ai", "AI 说明", [], "2026-12-05T10:00:00.000Z"),
  page(
    "features",
    "功能开发方案",
    [
      page("voice", "语音输入", [], "2026-12-05T11:00:00.000Z"),
      page(
        "design",
        "Design 功能",
        [page("tokens", "颜色变量", [], "2026-12-05T12:00:00.000Z")],
        "2026-12-05T12:00:00.000Z",
      ),
    ],
    "2026-12-05T12:00:00.000Z",
  ),
  page("career", "职场", [], "2025-11-20T09:00:00.000Z"),
];

describe("NotesLibraryPage", () => {
  it("默认展开展示全部页面、子页面及所属父级路径和子页面数量", async () => {
    const { host, root } = setupHost();
    const onSelect = vi.fn();
    try {
      await act(async () =>
        root.render(
          <NotesLibraryPage
            tree={sampleTree}
            onSelect={onSelect}
            onCreate={() => {}}
            onRequestMove={() => {}}
            onRemove={() => {}}
          />,
        ),
      );
      expect(host.textContent).toContain("共 6 页");
      const items = [...host.querySelectorAll('ul[aria-label="全部页面"] > li')];
      expect(items).toHaveLength(6);
      expect(host.textContent).toContain("功能开发方案 / Design 功能");
      expect(host.querySelector('[title="含 3 个子页面"]')?.textContent).toBe("3");

      const targetButton = [...host.querySelectorAll("button")].find((button) =>
        button.textContent?.includes("颜色变量"),
      );
      if (!targetButton) throw new Error("未找到子页面行");
      await act(async () => {
        targetButton.click();
      });
      expect(onSelect).toHaveBeenCalledWith("tokens");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("支持单行收起/展开以及全部折叠/展开", async () => {
    const { host, root } = setupHost();
    try {
      await act(async () =>
        root.render(
          <NotesLibraryPage
            tree={sampleTree}
            onSelect={() => {}}
            onCreate={() => {}}
            onRequestMove={() => {}}
            onRemove={() => {}}
          />,
        ),
      );
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[aria-label="收起「功能开发方案」子页面"]')?.click();
      });
      expect(host.querySelectorAll('ul[aria-label="全部页面"] > li')).toHaveLength(3);
      expect(host.textContent).not.toContain("颜色变量");

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[aria-label="展开「功能开发方案」子页面"]')?.click();
      });
      expect(host.querySelectorAll('ul[aria-label="全部页面"] > li')).toHaveLength(6);

      const toggleAll = [...host.querySelectorAll("button")].find((button) =>
        button.textContent?.includes("全部折叠"),
      );
      if (!toggleAll) throw new Error("缺少全部折叠按钮");
      await act(async () => {
        toggleAll.click();
      });
      expect(host.querySelectorAll('ul[aria-label="全部页面"] > li')).toHaveLength(3);

      const expandAll = [...host.querySelectorAll("button")].find((button) =>
        button.textContent?.includes("全部展开"),
      );
      if (!expandAll) throw new Error("缺少全部展开按钮");
      await act(async () => {
        expandAll.click();
      });
      expect(host.querySelectorAll('ul[aria-label="全部页面"] > li')).toHaveLength(6);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("支持按名称或路径筛选，按 Escape 清空，无命中时给出提示", async () => {
    const { host, root } = setupHost();
    try {
      await act(async () =>
        root.render(
          <NotesLibraryPage
            tree={sampleTree}
            onSelect={() => {}}
            onCreate={() => {}}
            onRequestMove={() => {}}
            onRemove={() => {}}
          />,
        ),
      );
      const input = host.querySelector<HTMLInputElement>('[aria-label="筛选页面"]');
      if (!input) throw new Error("缺少筛选框");

      await act(async () => {
        setInputValue(input, "颜色");
      });
      expect(host.textContent).toContain("找到 1 页");
      expect(host.querySelectorAll('ul[aria-label="全部页面"] > li')).toHaveLength(3);
      expect(host.textContent).toContain("功能开发方案");
      expect(host.textContent).toContain("Design 功能");
      expect(host.textContent).toContain("颜色变量");

      await act(async () => {
        setInputValue(input, "不存在的页面");
      });
      expect(host.textContent).toContain("找到 0 页");
      expect(host.textContent).toContain("没有找到匹配的页面");

      await act(async () => {
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
      expect(input.value).toBe("");
      expect(host.querySelectorAll('ul[aria-label="全部页面"] > li')).toHaveLength(6);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("支持顶部新建顶层页面与行内新建子页面", async () => {
    const { host, root } = setupHost();
    const onCreate = vi.fn();
    try {
      await act(async () =>
        root.render(
          <NotesLibraryPage
            tree={sampleTree}
            onSelect={() => {}}
            onCreate={onCreate}
            onRequestMove={() => {}}
            onRemove={() => {}}
          />,
        ),
      );
      const topNewButton = [...host.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "新页面",
      );
      if (!topNewButton) throw new Error("缺少顶部新页面按钮");
      await act(async () => {
        topNewButton.click();
      });
      expect(onCreate).toHaveBeenNthCalledWith(1);

      await act(async () => {
        host
          .querySelector<HTMLButtonElement>('[aria-label="在「功能开发方案」里新建子页面"]')
          ?.click();
      });
      expect(onCreate).toHaveBeenNthCalledWith(2, "features");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("没有页面时展示空状态与新建入口", async () => {
    const { host, root } = setupHost();
    const onCreate = vi.fn();
    try {
      await act(async () =>
        root.render(
          <NotesLibraryPage
            tree={[]}
            onSelect={() => {}}
            onCreate={onCreate}
            onRequestMove={() => {}}
            onRemove={() => {}}
          />,
        ),
      );
      expect(host.textContent).toContain("共 0 页");
      expect(host.textContent).toContain("还没有页面");
      const buttons = [...host.querySelectorAll("button")].filter(
        (button) => button.textContent?.trim() === "新页面",
      );
      expect(buttons.length).toBeGreaterThan(0);
      await act(async () => {
        buttons.at(-1)?.click();
      });
      expect(onCreate).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
