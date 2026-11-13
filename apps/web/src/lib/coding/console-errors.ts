import type { ConsoleError } from "@sololab/desktop/api";

/** 一个标签最多留这么多条报错，再多就丢最早的，免得报错刷屏时越攒越多。 */
export const MAX_CONSOLE_ERRORS = 100;

/** 留最近的 MAX_CONSOLE_ERRORS 条。 */
export function appendConsoleError(errors: ConsoleError[], error: ConsoleError): ConsoleError[] {
  const next = [...errors, error];
  return next.length > MAX_CONSOLE_ERRORS ? next.slice(-MAX_CONSOLE_ERRORS) : next;
}

/** 报错的位置：源文件加行号。 */
export function errorLocation(error: ConsoleError): string | undefined {
  if (!error.source) return undefined;
  return error.line ? `${error.source}:${error.line}` : error.source;
}

/**
 * 把报错整理成一段发给 Codex 的话：页面地址、每条报错的内容和位置。
 * 只是填进输入框，发不发、要不要再补几句，由人决定。
 */
export function formatConsoleErrors(errors: ConsoleError[]): string {
  if (!errors.length) return "";
  const pages = [...new Set(errors.map((error) => error.pageUrl))];
  const lines = [
    errors.length === 1
      ? "内置浏览器里的页面报了一个错，帮我看看是什么原因："
      : `内置浏览器里的页面报了 ${errors.length} 个错，帮我看看是什么原因：`,
    "",
    ...(pages.length === 1 ? [`页面：${pages[0]}`, ""] : []),
  ];
  errors.forEach((error, index) => {
    const prefix = errors.length === 1 ? "" : `${index + 1}. `;
    const indent = " ".repeat(prefix.length);
    const [first = "", ...rest] = error.message.trim().split("\n");
    lines.push(`${prefix}${first}`, ...rest.map((line) => `${indent}${line}`));
    const location = errorLocation(error);
    if (location) lines.push(`${indent}位置：${location}`);
    if (pages.length > 1) lines.push(`${indent}页面：${error.pageUrl}`);
  });
  return lines.join("\n");
}
