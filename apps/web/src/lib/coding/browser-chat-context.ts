import type { BrowserChatCaptureResult, BrowserPickedElement } from "@sololab/desktop/api";

/**
 * 把内置浏览器点选的单个 DOM 元素上下文整理成清晰精简的说明文字，填进聊天输入框，方便用户补一句需求直接让 AI 改功能或调样式。
 */
export function formatPickedElementForChat(element: BrowserPickedElement): string {
  const lines: string[] = ["我在内置浏览器里选中了这个页面元素：", ""];
  lines.push(`- 页面：${element.pageUrl}`);
  if (element.componentName) {
    lines.push(`- 组件：\`<${element.componentName}>\``);
  }
  if (element.sourceFile) {
    const loc = element.sourceLine
      ? `${element.sourceFile}:${element.sourceLine}`
      : element.sourceFile;
    lines.push(`- 源码位置：\`${loc}\``);
  }
  lines.push(`- 选择器：\`${element.selector || element.tag}\``);
  lines.push(`- 节点：\`${element.htmlPreview}\``);
  lines.push(
    `- 尺寸与位置：${element.rect.width} × ${element.rect.height} px (x=${element.rect.x}, y=${element.rect.y})`,
  );
  if (element.text) {
    lines.push(`- 文本：「${element.text}」`);
  }
  const styleEntries = Object.entries(element.styles);
  if (styleEntries.length > 0) {
    const formatted = styleEntries.map(([k, v]) => `${k}: ${v}`).join("; ");
    lines.push(`- 当前样式：\`${formatted}\``);
  }
  lines.push("", "");
  return lines.join("\n");
}

/** 把内置浏览器一键截取的当前页面画面说明整理成聊天输入框文本（截图本身作为图片附件一并挂上）。 */
export function formatScreenshotForChat(capture: BrowserChatCaptureResult): string {
  const viewport =
    capture.viewportWidth && capture.viewportHeight
      ? `（视口 ${capture.viewportWidth} × ${capture.viewportHeight}）`
      : "";
  return `这是内置浏览器当前页面的截图${viewport}：${capture.pageUrl}\n`;
}
