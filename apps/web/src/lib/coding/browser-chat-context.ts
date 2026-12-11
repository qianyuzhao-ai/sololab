import type { BrowserChatCaptureResult, BrowserPickedElement } from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";

/**
 * 把内置浏览器点选的单个 DOM 元素上下文整理成清晰精简的说明文字，填进聊天输入框，方便用户补一句需求直接让 AI 改功能或调样式。
 */
export function formatPickedElementForChat(element: BrowserPickedElement): string {
  const lines: string[] = [t("coding.browser.chat.pickedHeader"), ""];
  lines.push(t("coding.browser.chat.pickedPage", { url: element.pageUrl }));
  if (element.componentName) {
    lines.push(t("coding.browser.chat.pickedComponent", { name: element.componentName }));
  }
  if (element.sourceFile) {
    const location = element.sourceLine
      ? `${element.sourceFile}:${element.sourceLine}`
      : element.sourceFile;
    lines.push(t("coding.browser.chat.pickedSource", { location }));
  }
  lines.push(
    t("coding.browser.chat.pickedSelector", { selector: element.selector || element.tag }),
  );
  lines.push(t("coding.browser.chat.pickedNode", { html: element.htmlPreview }));
  lines.push(
    t("coding.browser.chat.pickedRect", {
      width: element.rect.width,
      height: element.rect.height,
      x: element.rect.x,
      y: element.rect.y,
    }),
  );
  if (element.text) {
    lines.push(t("coding.browser.chat.pickedText", { text: element.text }));
  }
  const styleEntries = Object.entries(element.styles);
  if (styleEntries.length > 0) {
    const styles = styleEntries.map(([k, v]) => `${k}: ${v}`).join("; ");
    lines.push(t("coding.browser.chat.pickedStyles", { styles }));
  }
  lines.push("", "");
  return lines.join("\n");
}

/** 把内置浏览器一键截取的当前页面画面说明整理成聊天输入框文本（截图本身作为图片附件一并挂上）。 */
export function formatScreenshotForChat(capture: BrowserChatCaptureResult): string {
  if (capture.viewportWidth && capture.viewportHeight) {
    return `${t("coding.browser.chat.screenshotWithViewport", {
      width: capture.viewportWidth,
      height: capture.viewportHeight,
      url: capture.pageUrl,
    })}\n`;
  }
  return `${t("coding.browser.chat.screenshot", { url: capture.pageUrl })}\n`;
}
