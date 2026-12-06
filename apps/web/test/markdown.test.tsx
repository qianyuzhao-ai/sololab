import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown, transformMarkdownUrl } from "../src/components/markdown.tsx";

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
      "2. **第二项**：[styles.css](file:///project/styles.css#L10-L20) 与 [README.md](README.md:12)",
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
    expect(html).toContain('href="file:///project/coding-main.tsx"');
    expect(html).toContain('href="file:///project/styles.css#L10-L20"');
    expect(html).toContain('href="README.md:12"');
    expect(html).toContain("list-none");
    expect(html).toContain('type="checkbox"');
  });

  it("拦截危险协议与非链接的 file 图片地址，防止注入执行", () => {
    expect(transformMarkdownUrl("javascript:alert(1)", "href")).toBe("");
    expect(transformMarkdownUrl("javascript:1", "href")).toBe("");
    expect(transformMarkdownUrl("vbscript:foo", "href")).toBe("");
    expect(transformMarkdownUrl("data:text/html,<script>alert(1)</script>", "href")).toBe("");
    expect(transformMarkdownUrl("file:///etc/passwd", "src")).toBe("");
    expect(transformMarkdownUrl("file:///project/a.ts#L12", "href")).toBe(
      "file:///project/a.ts#L12",
    );
    expect(transformMarkdownUrl("README.md:12", "href")).toBe("README.md:12");

    const html = renderToStaticMarkup(
      <Markdown
        text={[
          "[危险链接](javascript:alert(1))",
          "![本地图片](file:///etc/passwd)",
          "普通文字 <b>粗体标签</b> <script>alert(1)</script>",
        ].join("\n")}
      />,
    );

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain('src="file:///etc/passwd"');
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
