import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FileTreeRow } from "../src/components/file-tree.tsx";
import { ContextMenu, ContextMenuTrigger } from "../src/components/ui/context-menu.tsx";

describe("文件树行", () => {
  it("放进右键菜单后仍保留各层缩进和调用方样式", () => {
    const html = renderToStaticMarkup(
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <FileTreeRow
            name="launch.json"
            path=".claude/launch.json"
            depth={1}
            isDirectory={false}
            style={{ color: "inherit" }}
          />
        </ContextMenuTrigger>
      </ContextMenu>,
    );
    expect(html).toContain("padding-left:calc(var(--spacing) * 5)");
    expect(html).toContain("color:inherit");
  });

  it("文件夹展开和收起时分别显示对应图标", () => {
    for (const expanded of [false, true]) {
      const html = renderToStaticMarkup(
        <FileTreeRow name="apps" path="apps" depth={0} isDirectory expanded={expanded} />,
      );
      expect(html).toContain(expanded ? "lucide-folder-open " : "lucide-folder ");
    }
  });
});
