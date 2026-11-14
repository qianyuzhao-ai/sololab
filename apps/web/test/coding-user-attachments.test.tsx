import type { v2 } from "@sololab/codex-protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodingTimeline } from "../src/pages/coding/coding-timeline.tsx";

function render(content: v2.UserInput[]) {
  return renderToStaticMarkup(
    <CodingTimeline items={[{ type: "userMessage", id: "u", clientId: null, content }]} />,
  );
}

describe("已发送的附件", () => {
  it("正文保留文字，图片渲染缩略图，不再变成附件占位符", () => {
    const image = "data:image/png;base64,aGVsbG8=";
    const html = render([
      { type: "text", text: "检查截图", text_elements: [] },
      { type: "image", url: image },
    ]);
    expect(html).toContain("检查截图");
    expect(html).toContain(`src="${image}"`);
    expect(html).toContain('aria-label="已发送的附件"');
    expect(html).not.toContain("［附件］");
    expect(html).not.toContain('data-slot="attachment-content"');
  });

  it("本地图片不显示文件名和路径，其他附件保留类型和名称", () => {
    const html = render([
      { type: "localImage", path: "/截图/页面.png" },
      { type: "skill", name: "修复问题", path: "/skills/fix/SKILL.md" },
      { type: "mention", name: "项目文档", path: "/project/CLAUDE.md" },
      { type: "localAudio", path: "/语音/说明.wav" },
    ]);
    for (const label of ["修复问题", "技能 ·", "项目文档", "引用 ·", "说明.wav"])
      expect(html).toContain(label);
    expect(html).not.toContain("［附件］");
    expect(html).not.toContain("页面.png");
    expect(html).not.toContain("/截图/");
  });
});
