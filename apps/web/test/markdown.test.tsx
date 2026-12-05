import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "../src/components/markdown.tsx";

describe("Markdown 排版与元素渲染", () => {
  it("挂载阅读排版槽位并区分多级标题、嵌套列表、行内代码与链接标记", () => {
    const md = [
      "# 一级标题",
      "",
      "## 二级标题",
      "",
      "### 三级标题",
      "",
      "1. **第一项**：[coding-main.tsx](file:///project/coding-main.tsx)",
      "   - 子说明含 `turns` 行内代码",
      "2. **第二项**",
      "",
      "- [ ] 待办项",
      "- [x] 已完成项",
    ].join("\n");

    const html = renderToStaticMarkup(<Markdown text={md} />);

    expect(html).toContain('data-slot="markdown"');
    expect(html).toContain("text-xl");
    expect(html).toContain("text-lg");
    expect(html).toContain('data-slot="inline-code"');
    expect(html).toContain('data-slot="markdown-link"');
    expect(html).toContain("list-none");
    expect(html).toContain('type="checkbox"');
  });

  it("忽略原始 HTML，避免注入标签被执行", () => {
    const html = renderToStaticMarkup(
      <Markdown text="普通文字 <b>粗体标签</b> <script>alert(1)</script>" />,
    );

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
