import type { ConsoleError, NetworkError } from "@sololab/desktop/api";

/** 一个标签最多留这么多条报错，再多就丢最早的，免得报错刷屏时越攒越多。 */
export const MAX_CONSOLE_ERRORS = 100;
export const MAX_NETWORK_ERRORS = 100;

export type PageDiagnosticItem =
  | { kind: "console"; error: ConsoleError }
  | { kind: "network"; error: NetworkError };

/** 留最近的 MAX_CONSOLE_ERRORS 条。 */
export function appendConsoleError(errors: ConsoleError[], error: ConsoleError): ConsoleError[] {
  const next = [...errors, error];
  return next.length > MAX_CONSOLE_ERRORS ? next.slice(-MAX_CONSOLE_ERRORS) : next;
}

/** 留最近的 MAX_NETWORK_ERRORS 条网络报错。 */
export function appendNetworkError(errors: NetworkError[], error: NetworkError): NetworkError[] {
  const next = [...errors, error];
  return next.length > MAX_NETWORK_ERRORS ? next.slice(-MAX_NETWORK_ERRORS) : next;
}

/** 报错的位置：源文件加行号。 */
export function errorLocation(error: ConsoleError): string | undefined {
  if (!error.source) return undefined;
  return error.line ? `${error.source}:${error.line}` : error.source;
}

export function networkOutcomeBadge(error: NetworkError): string {
  if (error.status !== undefined) return `${error.method} ${error.status}`;
  return `${error.method} ${error.errorText || "ERR"}`;
}

/**
 * 把控制台报错整理成一段发给 AI 的话：页面地址、每条报错的内容和位置。
 * 只是填进输入框，发不发、要不要再补几句，由人决定。
 */
export function formatConsoleErrors(errors: ConsoleError[]): string {
  return formatPageDiagnostics(errors.map((error) => ({ kind: "console", error })));
}

/** 把控制台异常与失败的网络请求合并整理成一段发给 AI 排查的话。 */
export function formatPageDiagnostics(items: PageDiagnosticItem[]): string {
  if (!items.length) return "";
  const pages = [...new Set(items.map((item) => item.error.pageUrl))];
  const lines = [
    items.length === 1
      ? "内置浏览器里的页面报了一个错，帮我看看是什么原因："
      : `内置浏览器里的页面报了 ${items.length} 个错，帮我看看是什么原因：`,
    "",
    ...(pages.length === 1 ? [`页面：${pages[0]}`, ""] : []),
  ];

  items.forEach((item, index) => {
    const prefix = items.length === 1 ? "" : `${index + 1}. `;
    const indent = " ".repeat(prefix.length);
    if (item.kind === "console") {
      const [first = "", ...rest] = item.error.message.trim().split("\n");
      lines.push(`${prefix}${first}`, ...rest.map((line) => `${indent}${line}`));
      const location = errorLocation(item.error);
      if (location) lines.push(`${indent}位置：${location}`);
    } else {
      const outcome = item.error.errorText
        ? item.error.errorText
        : item.error.status !== undefined
          ? `HTTP ${item.error.status}`
          : "请求失败";
      lines.push(
        `${prefix}[网络请求 ${outcome}] ${item.error.method} ${item.error.url} (${item.error.resourceType}, ${item.error.durationMs}ms)`,
      );
    }
    if (pages.length > 1) lines.push(`${indent}页面：${item.error.pageUrl}`);
  });

  return lines.join("\n");
}
