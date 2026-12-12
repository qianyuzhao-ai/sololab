/**
 * 从终端单行文本里提取可点击的 http/https 网址，供 xterm registerLinkProvider 高亮与点击跳转。
 * 自动剥掉行尾常见的括号、引号、句号、逗号等包裹标点，同时保留平衡的括号（比如带括号路径的链接）。
 */

export type TerminalHttpLink = {
  url: string;
  /** 0-based 起始字符下标（含）。 */
  startIndex: number;
  /** 0-based 结束字符下标（不含）。 */
  endIndex: number;
};

const HTTP_URL_RE = /https?:\/\/[^\s"'<>`]+/gi;
const TRAILING_PUNCT_RE = /[.,;:!?'"`\]]$/;

function stripAtControlChar(raw: string): string {
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return raw.slice(0, i);
  }
  return raw;
}

function countChar(text: string, target: string): number {
  let count = 0;
  for (const ch of text) {
    if (ch === target) count += 1;
  }
  return count;
}

function trimTrailingPunctuation(raw: string): string {
  let value = raw;
  while (value.length > 0) {
    if (TRAILING_PUNCT_RE.test(value)) {
      value = value.slice(0, -1);
      continue;
    }
    if (value.endsWith(")") && countChar(value, ")") > countChar(value, "(")) {
      value = value.slice(0, -1);
      continue;
    }
    if (value.endsWith("}") && countChar(value, "}") > countChar(value, "{")) {
      value = value.slice(0, -1);
      continue;
    }
    break;
  }
  return value;
}

export type TerminalBufferCellLike = {
  getChars(): string;
  getWidth(): number;
};

export type TerminalBufferLineLike = {
  readonly length: number;
  getCell(x: number): TerminalBufferCellLike | undefined;
};

export type TerminalCellLinkRange = {
  url: string;
  /** 1-based 起始列（含）。 */
  startCol: number;
  /** 1-based 结束列（含）。 */
  endCol: number;
};

export function extractTerminalHttpLinks(lineText: string): TerminalHttpLink[] {
  if (!lineText?.includes("http")) return [];
  const links: TerminalHttpLink[] = [];
  HTTP_URL_RE.lastIndex = 0;
  for (let match = HTTP_URL_RE.exec(lineText); match !== null; match = HTTP_URL_RE.exec(lineText)) {
    const cleaned = trimTrailingPunctuation(stripAtControlChar(match[0]));
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      if (!parsed.hostname) continue;
    } catch {
      continue;
    }
    links.push({
      url: cleaned,
      startIndex: match.index,
      endIndex: match.index + cleaned.length,
    });
  }
  return links;
}

/**
 * 直接从 xterm 的单行 buffer 里提取网址与 1-based 单元格列区间，兼容中文双宽字符，避免下划线错位。
 */
export function extractBufferLineHttpLinks(line: TerminalBufferLineLike): TerminalCellLinkRange[] {
  let text = "";
  const startCols: number[] = [];
  const endCols: number[] = [];

  for (let col = 0; col < line.length; col++) {
    const cell = line.getCell(col);
    if (!cell) continue;
    const width = cell.getWidth();
    if (width === 0) continue;
    const chars = cell.getChars() || " ";
    const cellStart = col + 1;
    const cellEnd = col + Math.max(1, width);
    for (let i = 0; i < chars.length; i++) {
      startCols.push(cellStart);
      endCols.push(cellEnd);
    }
    text += chars;
  }

  const trimmedText = text.replace(/\s+$/, "");
  if (!trimmedText.includes("http")) return [];

  return extractTerminalHttpLinks(trimmedText).flatMap((item) => {
    const startCol = startCols[item.startIndex];
    const endCol = endCols[item.endIndex - 1];
    if (startCol === undefined || endCol === undefined) return [];
    return [{ url: item.url, startCol, endCol }];
  });
}
