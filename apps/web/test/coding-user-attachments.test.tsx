import type { AgentPromptInput } from "@sololab/desktop/api";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodingTimeline } from "../src/pages/coding/coding-timeline.tsx";

function render(blocks: AgentPromptInput[]) {
  return renderToStaticMarkup(
    <CodingTimeline items={[{ type: "userMessage", id: "u", blocks }]} />,
  );
}

describe("已发送的附件", () => {
  it("正文保留文字，图片渲染缩略图，不变成占位符", () => {
    const base64 = "aGVsbG8=";
    const html = render([
      { type: "text", text: "检查截图" },
      { type: "image", mimeType: "image/png", data: base64 },
    ]);
    expect(html).toContain("检查截图");
    expect(html).toContain(`src="data:image/png;base64,${base64}"`);
    expect(html).toContain('aria-label="已发送的附件"');
    expect(html).not.toContain('data-slot="attachment-content"');
  });

  it("本地图片不暴露文件名和路径，资源链接保留名称和说明", () => {
    const html = render([
      { type: "localImage", path: "/截图/页面.png" },
      { type: "resource_link", name: "项目文档", uri: "file:///project/CLAUDE.md" },
    ]);
    expect(html).toContain("项目文档");
    expect(html).toContain("引用 ·");
    expect(html).not.toContain("页面.png");
    expect(html).not.toContain("/截图/");
  });
});
